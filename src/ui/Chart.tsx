import { createElement, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { pickTarget, type Scene, type Shape } from '../lib/scene';

/** The width of an element, kept up to date as the page is resized. */
export function useWidth(fallback: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const node = ref.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      const next = Math.floor(entry!.contentRect.width);
      if (next > 0) setWidth(next);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

const CAMEL: Record<string, string> = {
  'font-size': 'fontSize', 'font-weight': 'fontWeight', 'text-anchor': 'textAnchor', 'fill-opacity': 'fillOpacity', 'stroke-width': 'strokeWidth',
  'stroke-dasharray': 'strokeDasharray', 'stroke-linejoin': 'strokeLinejoin', 'stroke-linecap': 'strokeLinecap',
};
const draw = ({ tag, attrs, text }: Shape, key: number) =>
  createElement(tag, { key, ...Object.fromEntries(Object.entries(attrs).map(([k, v]) => [CAMEL[k] ?? k, v])) }, text);

export function Chart({ scene }: { scene: Scene }) {
  const [active, setActive] = useState(-1);
  const [byKeyboard, setByKeyboard] = useState(false);
  const shapes = useMemo(() => scene.shapes.map(draw), [scene]);
  const target = scene.targets[active];

  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const scale = box.width ? scene.width / box.width : 1;
    setByKeyboard(false);
    setActive(pickTarget(scene, (e.clientX - box.left) * scale, (e.clientY - box.top) * scale));
  };
  const onKey = (e: KeyboardEvent) => {
    const last = scene.targets.length - 1;
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1, Home: -Infinity, End: Infinity }[e.key];
    if (e.key === 'Escape') setActive(-1);
    if (step === undefined) return;
    e.preventDefault();
    setByKeyboard(true);
    // From the newest value, so that two quick presses are two steps.
    setActive((now) => Math.max(0, Math.min(last, now + step)));
  };

  const right = target && target.x > scene.width * 0.55;
  const low = target && target.y > scene.height * 0.5;
  return (
    <div className="plot">
      <svg
        width={scene.width}
        height={scene.height}
        viewBox={`0 0 ${scene.width} ${scene.height}`}
        role="group"
        aria-roledescription="chart"
        aria-label={`${scene.summary} Use the arrow keys to read values.`}
        tabIndex={0}
        onPointerMove={onMove}
        onPointerDown={onMove}
        onPointerLeave={() => setActive(-1)}
        onBlur={() => setActive(-1)}
        onKeyDown={onKey}
      >
        {shapes}
        {target && <g pointerEvents="none">{target.highlight.map(draw)}</g>}
      </svg>
      {target && (
        <div
          className="tooltip"
          style={{
            ...(right ? { right: scene.width - target.x + 14 } : { left: target.x + 14 }),
            ...(low ? { bottom: scene.height - target.y + 6 } : { top: target.y + 6 }),
          }}
        >
          {target.title && <p className="tooltip-title">{target.title}</p>}
          {target.rows.length === 0 && <p>No values</p>}
          {target.rows.map((r) => (
            <p key={r.name} className="tooltip-row">
              <span className="tooltip-key" style={{ background: r.color || 'transparent' }} />
              <strong>{r.value}</strong> <span>{r.name}</span>
            </p>
          ))}
        </div>
      )}
      <p className="sr-only" aria-live="polite">
        {byKeyboard && target ? `${target.title}: ${target.rows.map((r) => `${r.name} ${r.value}`).join(', ')}` : ''}
      </p>
    </div>
  );
}
