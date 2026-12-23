import { useMemo, useState } from 'react';
import { addsUp, AGGREGATES, chartData, chartTitle, valueLabel, type Aggregate, type ChartKind, type ChartSpec } from '../lib/chart';
import { download, fileSlug, svgToPng } from '../lib/download';
import { buildScene, defaultHeight, sceneToSvg } from '../lib/scene';
import type { ChartTheme } from '../lib/theme';
import { BUCKETS, type Bucket } from '../lib/time';
import type { Column, Table } from '../lib/types';
import { Icon, Popover, Select } from './bits';
import { Chart, useWidth } from './Chart';
import { toCsv } from '../lib/csv';

const KIND_LABELS: Record<ChartKind, string> = { bar: 'Bars', line: 'Line over time', histogram: 'Distribution', scatter: 'Scatter', correlation: 'Correlation' };
const AGG_LABELS: Record<Aggregate, string> = { count: 'Number of rows', sum: 'Total', mean: 'Average', median: 'Median', min: 'Lowest', max: 'Highest' };
const TABLE_ROWS = 200;

const NONE = '';
const toSource = (value: string) => (value === NONE ? null : Number(value));
const columnOptions = (columns: Column[], none?: string) => [
  ...(none === undefined ? [] : [{ value: NONE, label: none }]),
  ...columns.map((c) => ({ value: String(c.source), label: c.name })),
];

/** Switches a chart to another kind and keeps every choice that still makes sense. */
export function changeKind(spec: ChartSpec, kind: ChartKind, table: Table): ChartSpec {
  const of = (source: number | null) => table.columns.find((c) => c.source === source);
  const numbers = table.columns.filter((c) => c.type === 'number');
  const number = numbers.find((c) => c.role === 'measure') ?? numbers[0];
  let { x, y } = spec;
  if (kind === 'line' && of(x)?.type !== 'date') x = table.columns.find((c) => c.type === 'date')?.source ?? null;
  if (kind === 'histogram' && of(x)?.type !== 'number') x = y ?? number?.source ?? null;
  if (kind === 'scatter') {
    if (of(y)?.type !== 'number') y = number?.source ?? null;
    if (of(x)?.type !== 'number' || x === y) x = numbers.find((c) => c.source !== y)?.source ?? null;
  }
  if (kind === 'bar' && (x === null || of(x)?.type === 'date' || of(x)?.role === 'measure')) {
    x = table.columns.find((c) => c.role === 'dimension')?.source ?? table.columns[0]?.source ?? null;
  }
  return { ...spec, kind, x, y };
}

function Editor({ spec, table, onChange }: { spec: ChartSpec; table: Table; onChange: (spec: ChartSpec) => void }) {
  const set = (patch: Partial<ChartSpec>) => onChange({ ...spec, ...patch });
  const numbers = table.columns.filter((c) => c.type === 'number');
  const dates = table.columns.filter((c) => c.type === 'date');
  const groups = table.columns.filter((c) => c.role !== 'measure' && c.type !== 'date' && c.role !== 'id');
  const grouped = spec.kind === 'bar' || spec.kind === 'line';
  const x = String(spec.x ?? NONE);
  const pick = 'Pick a column';
  return (
    <div className="editor">
      <Select label="Chart" value={spec.kind} options={(Object.keys(KIND_LABELS) as ChartKind[]).map((k) => ({ value: k, label: KIND_LABELS[k] }))} onChange={(kind) => onChange(changeKind(spec, kind, table))} />
      {grouped && (
        <>
          <Select label="Show" value={spec.agg} options={AGGREGATES.map((a) => ({ value: a, label: AGG_LABELS[a] }))} onChange={(agg) => set({ agg, y: agg === 'count' ? spec.y : (spec.y ?? numbers[0]?.source ?? null) })} />
          {spec.agg !== 'count' && <Select label="Of" value={String(spec.y ?? NONE)} options={columnOptions(numbers, pick)} onChange={(v) => set({ y: toSource(v) })} />}
        </>
      )}
      {spec.kind === 'bar' && <Select label="For each" value={x} options={columnOptions(table.columns.filter((c) => c.type !== 'date'), pick)} onChange={(v) => set({ x: toSource(v) })} />}
      {spec.kind === 'line' && (
        <>
          <Select label="Over" value={x} options={columnOptions(dates, pick)} onChange={(v) => set({ x: toSource(v) })} />
          <Select<Bucket | 'auto'> label="Grouped by" value={spec.bucket} options={[{ value: 'auto', label: 'Automatic' }, ...BUCKETS.map((b) => ({ value: b, label: b[0]!.toUpperCase() + b.slice(1) }))]} onChange={(bucket) => set({ bucket })} />
        </>
      )}
      {spec.kind === 'histogram' && <Select label="Of" value={x} options={columnOptions(numbers, pick)} onChange={(v) => set({ x: toSource(v) })} />}
      {spec.kind === 'scatter' && (
        <>
          <Select label="Across" value={x} options={columnOptions(numbers, pick)} onChange={(v) => set({ x: toSource(v) })} />
          <Select label="Up" value={String(spec.y ?? NONE)} options={columnOptions(numbers, pick)} onChange={(v) => set({ y: toSource(v) })} />
        </>
      )}
      {(spec.kind === 'line' || spec.kind === 'scatter' || (spec.kind === 'bar' && addsUp(spec.agg))) && (
        <Select label="Split by" value={String(spec.split ?? NONE)} options={columnOptions(groups.filter((c) => c.source !== spec.x || spec.kind === 'scatter'), 'Nothing')} onChange={(v) => set({ split: toSource(v) })} />
      )}
    </div>
  );
}

interface Props {
  spec: ChartSpec;
  table: Table;
  whole: Table;
  theme: ChartTheme;
  wide: boolean;
  startEditing: boolean;
  onChange: (spec: ChartSpec) => void;
  onRemove: () => void;
}

export function ChartCard({ spec, table, whole, theme, wide, startEditing, onChange, onRemove }: Props) {
  const [editing, setEditing] = useState(startEditing);
  const [asTable, setAsTable] = useState(false);
  const [problem, setProblem] = useState('');
  const [ref, width] = useWidth(560);
  const data = useMemo(() => chartData(spec, table, whole), [spec, table, whole]);
  const title = chartTitle(spec, whole, data.kind === 'line' ? data.bucket : undefined);
  const scene = useMemo(() => (data.kind === 'error' ? null : buildScene(data, valueLabel(spec, whole), width, defaultHeight(data), theme)), [data, spec, whole, width, theme]);
  const note = data.kind === 'error' ? '' : data.note;

  const save = async (kind: 'svg' | 'png' | 'csv') => {
    if (!scene) return;
    setProblem('');
    const name = fileSlug(title);
    try {
      if (kind === 'csv') download(`${name}.csv`, toCsv(scene.table.headers, scene.table.rows), 'text/csv');
      else {
        const svg = sceneToSvg(scene, theme, title, note);
        download(`${name}.${kind}`, kind === 'svg' ? svg : await svgToPng(svg), 'image/svg+xml');
      }
    } catch {
      setProblem('The picture could not be made. Try SVG instead.');
    }
  };

  return (
    <article className={`card chart-card${wide ? ' wide' : ''}`} aria-label={title}>
      <header className="card-head">
        <div>
          <h3>{title}</h3>
          {note && <p className="muted small">{note}</p>}
        </div>
        <div className="row tight">
          <button type="button" className="icon-button" aria-label="Edit chart" title="Edit chart" aria-pressed={editing} onClick={() => setEditing(!editing)}>
            <Icon name="edit" />
          </button>
          <button type="button" className="icon-button" aria-label="Show as table" title="Show as table" aria-pressed={asTable} onClick={() => setAsTable(!asTable)}>
            <Icon name="table" />
          </button>
          <Popover label={<Icon name="download" />} name="Save chart" className="icon-button" align="end">
            {(close) => (
              <div className="menu">
                {([['png', 'PNG picture'], ['svg', 'SVG picture'], ['csv', 'Numbers as CSV']] as const).map(([kind, text]) => (
                  <button key={kind} type="button" disabled={!scene} onClick={() => { void save(kind); close(); }}>
                    {text}
                  </button>
                ))}
              </div>
            )}
          </Popover>
          <button type="button" className="icon-button" aria-label="Remove chart" title="Remove chart" onClick={onRemove}>
            <Icon name="close" />
          </button>
        </div>
      </header>
      {editing && <Editor spec={spec} table={whole} onChange={onChange} />}
      {scene && scene.legend.length > 0 && !asTable && (
        <ul className="legend">
          {scene.legend.map((item) => (
            <li key={item.name}>
              <span className={item.line ? 'key line' : 'key'} style={{ background: item.color }} /> {item.name}
            </li>
          ))}
        </ul>
      )}
      <div ref={ref} className="plot-box">
        {data.kind === 'error' && <p className="empty">{data.message}</p>}
        {scene && !asTable && <Chart scene={scene} />}
        {scene && asTable && (
          <div className="scroll-box" tabIndex={0} role="region" aria-label={`${title}, as a table`}>
            <table className="small-table">
              <thead>
                <tr>{scene.table.headers.map((h, i) => <th key={i} scope="col">{h}</th>)}</tr>
              </thead>
              <tbody>
                {scene.table.rows.slice(0, TABLE_ROWS).map((r, i) => (
                  <tr key={i}>{r.map((cell, c) => <td key={c}>{cell}</td>)}</tr>
                ))}
              </tbody>
            </table>
            {scene.table.rows.length > TABLE_ROWS && <p className="muted small">First {TABLE_ROWS} rows. Save the numbers as CSV to get all of them.</p>}
          </div>
        )}
      </div>
      {problem && <p className="error" role="alert">{problem}</p>}
    </article>
  );
}
