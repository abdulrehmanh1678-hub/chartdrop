import type { BarData, ChartData, CorrelationData, HistogramData, LineData, ScatterData, SeriesKey } from './chart';
import { axisFormatter, formatCount, formatNumber, labelFormatter } from './format';
import { niceStep } from './stats';
import { inkOn, seriesColor, type ChartTheme } from './theme';
import { bucketLabel, timeTicks } from './time';

/**
 * A chart as plain data: shapes, hover targets, a legend and a table. The page renders it with
 * React, exports write it out as SVG, and tests read it, so all three always show the same thing.
 */
export interface Shape {
  tag: 'rect' | 'path' | 'line' | 'circle' | 'text';
  attrs: Record<string, string | number>;
  text?: string;
}
export interface Target {
  x: number;
  y: number;
  title: string;
  rows: { name: string; value: string; color: string }[];
  /** Drawn over the chart while the target is active. */
  highlight: Shape[];
}
export interface Scene {
  width: number;
  height: number;
  shapes: Shape[];
  targets: Target[];
  /** Which distance picks a target: along x for lines, along y for bars, both for dots and cells. */
  pick: 'x' | 'y' | 'xy';
  legend: { name: string; color: string; line: boolean }[];
  table: { headers: string[]; rows: string[][] };
  summary: string;
}

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const SIZE = 12;
/** Close enough for layout without a browser: the average glyph of a system sans is about half an em. */
export const textWidth = (text: string, size = SIZE) => text.length * size * 0.56;
export const clip = (text: string, width: number, size = SIZE) => {
  const most = Math.max(3, Math.floor(width / (size * 0.56)));
  return text.length <= most ? text : `${text.slice(0, most - 1).trimEnd()}…`;
};
const px = (n: number) => Math.round(n * 100) / 100;

const text = (x: number, y: number, value: string, fill: string, more: Shape['attrs'] = {}): Shape => ({
  tag: 'text',
  attrs: { x: px(x), y: px(y), fill, 'font-size': SIZE, ...more },
  text: value,
});
const line = (x1: number, y1: number, x2: number, y2: number, stroke: string, more: Shape['attrs'] = {}): Shape => ({
  tag: 'line',
  attrs: { x1: px(x1), y1: px(y1), x2: px(x2), y2: px(y2), stroke, 'stroke-width': 1, ...more },
});

export function niceTicks(min: number, max: number, count: number): number[] {
  if (min === max) max = min === 0 ? 1 : min + Math.abs(min);
  const step = niceStep(max - min, count);
  const ticks: number[] = [];
  for (let i = Math.floor(min / step + 1e-9); i <= Math.ceil(max / step - 1e-9); i++) ticks.push(Number((i * step).toPrecision(12)));
  return ticks;
}

/** A bar with a rounded data end and a square base. */
function barPath(x0: number, x1: number, y: number, h: number, rounded: boolean): string {
  const w = Math.abs(x1 - x0);
  const r = rounded ? Math.min(4, w, h / 2) : 0;
  const s = x1 >= x0 ? 1 : -1;
  const sweep = s === 1 ? 1 : 0;
  return `M${px(x0)} ${px(y)}H${px(x1 - s * r)}A${r} ${r} 0 0 ${sweep} ${px(x1)} ${px(y + r)}V${px(y + h - r)}A${r} ${r} 0 0 ${sweep} ${px(x1 - s * r)} ${px(y + h)}H${px(x0)}Z`;
}
function columnPath(x: number, w: number, base: number, top: number): string {
  const r = Math.min(4, w / 2, base - top);
  return `M${px(x)} ${px(base)}V${px(top + r)}A${r} ${r} 0 0 1 ${px(x + r)} ${px(top)}H${px(x + w - r)}A${r} ${r} 0 0 1 ${px(x + w)} ${px(top + r)}V${px(base)}Z`;
}

const nameOf = (key: SeriesKey, fallback: string) => key.name || fallback;

function legendFor(series: { key: SeriesKey }[], theme: ChartTheme, isLine: boolean): Scene['legend'] {
  return series.length < 2 ? [] : series.map(({ key }) => ({ name: key.name, color: seriesColor(theme, key.slot), line: isLine }));
}

export function barHeight(data: BarData): number {
  return data.categories.length * 30 + 34;
}

function barScene(data: BarData, label: string, width: number, height: number, theme: ChartTheme): Scene {
  const affixes = data.value ?? undefined;
  const n = data.categories.length;
  const sums = data.categories.map((_, i) => {
    let up = 0;
    let down = 0;
    for (const s of data.series) {
      const v = s.values[i] ?? 0;
      if (v >= 0) up += v;
      else down += v;
    }
    return { up, down };
  });
  const min = Math.min(0, ...sums.map((s) => s.down));
  const max = Math.max(0, ...sums.map((s) => s.up));
  const gutter = Math.min(width * 0.34, Math.max(...data.categories.map((c) => textWidth(c))) + 12);
  const ticks = niceTicks(min, max, Math.max(2, Math.floor((width - gutter - 50) / 80)));
  const lo = Math.min(ticks[0]!, 0);
  const hi = ticks[ticks.length - 1]!;
  const left = gutter;
  const show = labelFormatter(sums.map((s) => s.up + s.down), affixes);
  const right = width - 10 - Math.max(...sums.map((s) => textWidth(show(s.up + s.down))));
  const top = 6;
  const bottom = height - 26;
  const at = (v: number) => left + ((v - lo) / (hi - lo)) * (right - left);
  const band = (bottom - top) / n;
  const thick = Math.min(20, band * 0.66);
  const tick = axisFormatter(ticks, affixes);
  const shapes: Shape[] = [];
  for (const t of ticks) {
    shapes.push(line(at(t), top, at(t), bottom, t === 0 ? theme.axis : theme.grid));
    shapes.push(text(at(t), height - 8, tick(t), theme.muted, { 'text-anchor': 'middle' }));
  }
  const targets: Target[] = [];
  const stacked = data.series.length > 1;
  data.categories.forEach((category, i) => {
    const y = top + band * i + (band - thick) / 2;
    shapes.push(text(left - 8, y + thick / 2 + 4, clip(category, gutter - 12), theme.ink, { 'text-anchor': 'end' }));
    let up = 0;
    let down = 0;
    const drawn = data.series.filter((s) => s.values[i]);
    const lastUp = drawn.filter((s) => s.values[i]! > 0).at(-1);
    const lastDown = drawn.filter((s) => s.values[i]! < 0).at(-1);
    for (const s of drawn) {
      const v = s.values[i]!;
      const from = v > 0 ? up : down;
      const to = from + v;
      if (v > 0) up = to;
      else down = to;
      const x0 = at(from);
      const x1 = at(to);
      // A gap of two pixels parts the segments. It is left out where it would hide a thin one.
      const gap = from !== 0 && Math.abs(x1 - x0) > 3 ? (v > 0 ? 2 : -2) : 0;
      shapes.push({ tag: 'path', attrs: { d: barPath(x0 + gap, x1, y, thick, s === lastUp || s === lastDown), fill: seriesColor(theme, s.key.slot) } });
    }
    const total = up + down;
    const hasValue = data.series.some((s) => s.values[i] !== null);
    if (hasValue) {
      const end = total < 0 ? at(down) : at(up);
      const fitsLeft = total < 0 && end - left > 60;
      shapes.push(text(fitsLeft ? end - 6 : at(up) + 6, y + thick / 2 + 4, show(total), theme.muted, fitsLeft ? { 'text-anchor': 'end' } : {}));
    }
    const rows = data.series
      .filter((s) => s.values[i] !== null && (!stacked || s.values[i] !== 0))
      .map((s) => ({ name: nameOf(s.key, label), value: formatNumber(s.values[i]!, affixes), color: seriesColor(theme, s.key.slot) }));
    if (stacked && rows.length > 1) rows.push({ name: 'All', value: formatNumber(total, affixes), color: '' });
    targets.push({
      x: Math.max(at(up), left + 20),
      y: y + thick / 2,
      title: category,
      rows,
      highlight: [{ tag: 'rect', attrs: { x: px(left), y: px(top + band * i), width: px(right - left), height: px(band), fill: theme.ink, 'fill-opacity': 0.06 } }],
    });
  });
  const top1 = sums.reduce((best, s, i) => (s.up > sums[best]!.up ? i : best), 0);
  return {
    width, height, shapes, targets, pick: 'y',
    legend: legendFor(data.series, theme, false),
    table: {
      headers: ['', ...data.series.map((s) => nameOf(s.key, label))],
      rows: data.categories.map((c, i) => [c, ...data.series.map((s) => (s.values[i] === null ? '' : formatNumber(s.values[i]!, affixes)))]),
    },
    summary: `Bar chart with ${n} bars. The longest is ${data.categories[top1]}, ${formatNumber(sums[top1]!.up, affixes)}.`,
  };
}

function valueAxis(ticks: number[], left: number, right: number, at: (v: number) => number, tick: (v: number) => string, theme: ChartTheme): Shape[] {
  return ticks.flatMap((t) => [
    line(left, at(t), right, at(t), t === 0 ? theme.axis : theme.grid),
    text(left - 8, at(t) + 4, tick(t), theme.muted, { 'text-anchor': 'end' }),
  ]);
}

function lineScene(data: LineData, label: string, width: number, height: number, theme: ChartTheme): Scene {
  const affixes = data.value ?? undefined;
  const values = data.series.flatMap((s) => s.values.filter((v) => v !== null));
  const min = Math.min(...values);
  const max = Math.max(...values);
  // Start at zero unless the values sit far from it, where zero would flatten the line.
  const floor = min >= 0 && min < max * 0.6 ? 0 : min;
  const ticks = niceTicks(Math.min(floor, max), Math.max(max, floor === 0 ? 0 : max), 4);
  const tick = axisFormatter(ticks, affixes);
  const left = Math.max(...ticks.map((t) => textWidth(tick(t)))) + 14;
  const right = width - 14;
  const top = 10;
  const bottom = height - 26;
  const lo = ticks[0]!;
  const hi = ticks[ticks.length - 1]!;
  const t0 = data.times[0]!;
  const t1 = data.times[data.times.length - 1]!;
  const atX = (t: number) => (t0 === t1 ? (left + right) / 2 : left + 6 + ((t - t0) / (t1 - t0)) * (right - left - 12));
  const atY = (v: number) => bottom - ((v - lo) / (hi - lo)) * (bottom - top);
  const shapes = valueAxis(ticks, left, right, atY, tick, theme);
  const marks = t0 === t1 ? [{ at: t0, label: bucketLabel(t0, data.bucket) }] : timeTicks(t0, t1, Math.max(2, Math.floor((right - left) / 74)));
  for (const m of marks) {
    const x = atX(m.at);
    const w = textWidth(m.label) / 2;
    const anchor = x - w < left - 10 ? 'start' : x + w > width ? 'end' : 'middle';
    shapes.push(text(x, height - 8, m.label, theme.muted, { 'text-anchor': anchor }));
  }
  data.series.forEach((s) => {
    const color = seriesColor(theme, s.key.slot);
    let d = '';
    let run: [number, number][] = [];
    const lonely: [number, number][] = [];
    const flush = () => {
      if (run.length === 1) lonely.push(run[0]!);
      if (run.length > 1) {
        d += run.map(([x, y], i) => `${i ? 'L' : 'M'}${px(x)} ${px(y)}`).join('');
        if (data.series.length === 1 && lo <= 0) {
          shapes.push({ tag: 'path', attrs: { d: `M${px(run[0]![0])} ${px(atY(0))}${run.map(([x, y]) => `L${px(x)} ${px(y)}`).join('')}L${px(run.at(-1)![0])} ${px(atY(0))}Z`, fill: color, 'fill-opacity': 0.1 } });
        }
      }
      run = [];
    };
    s.values.forEach((v, i) => (v === null ? flush() : run.push([atX(data.times[i]!), atY(v)])));
    flush();
    if (d) shapes.push({ tag: 'path', attrs: { d, fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' } });
    for (const [x, y] of lonely) shapes.push({ tag: 'circle', attrs: { cx: px(x), cy: px(y), r: 4, fill: color } });
  });
  const targets = data.times.map((t, i): Target => {
    const here = data.series.filter((s) => s.values[i] !== null);
    const x = atX(t);
    return {
      x,
      y: here.length ? Math.min(...here.map((s) => atY(s.values[i]!))) : bottom,
      title: bucketLabel(t, data.bucket),
      rows: here
        .map((s) => ({ v: s.values[i]!, name: nameOf(s.key, label), value: formatNumber(s.values[i]!, affixes), color: seriesColor(theme, s.key.slot) }))
        .sort((a, b) => b.v - a.v)
        .map(({ name, value, color }) => ({ name, value, color })),
      highlight: [
        line(x, top, x, bottom, theme.muted),
        ...here.map((s): Shape => ({ tag: 'circle', attrs: { cx: px(x), cy: px(atY(s.values[i]!)), r: 5, fill: seriesColor(theme, s.key.slot), stroke: theme.surface, 'stroke-width': 2 } })),
      ],
    };
  });
  return {
    width, height, shapes, targets, pick: 'x',
    legend: legendFor(data.series, theme, true),
    table: {
      headers: ['', ...data.series.map((s) => nameOf(s.key, label))],
      rows: data.times.map((t, i) => [bucketLabel(t, data.bucket), ...data.series.map((s) => (s.values[i] === null ? '' : formatNumber(s.values[i]!, affixes)))]),
    },
    summary: `Line chart by ${data.bucket}, from ${bucketLabel(t0, data.bucket)} to ${bucketLabel(t1, data.bucket)}. Values run from ${formatNumber(min, affixes)} to ${formatNumber(max, affixes)}.`,
  };
}

function histogramScene(data: HistogramData, width: number, height: number, theme: ChartTheme): Scene {
  const { bins, value } = data;
  const ticks = niceTicks(0, Math.max(...bins.map((b) => b.count)), 4).filter(Number.isInteger);
  const tick = axisFormatter(ticks);
  const left = Math.max(...ticks.map((t) => textWidth(tick(t)))) + 14;
  const single = bins.length === 1;
  const edges = [...bins.map((b) => b.from), ...(single ? [] : [bins.at(-1)!.to])];
  const edge = axisFormatter(edges, value);
  // The last label is centred on the last edge, so it needs half its width to the right of it.
  const right = width - 8 - Math.max(...edges.map((e) => textWidth(edge(e)))) * 0.6;
  const top = 22;
  const bottom = height - 26;
  const hi = ticks[ticks.length - 1]!;
  const atY = (v: number) => bottom - (v / hi) * (bottom - top);
  const shapes = valueAxis(ticks, left, right, atY, tick, theme);
  const slot = (right - left) / bins.length;
  const wide = single ? 24 : Math.max(1, slot - 2);
  const every = Math.ceil((Math.max(...edges.map((e) => textWidth(edge(e)))) + 14) / slot);
  const targets: Target[] = [];
  const range = (b: (typeof bins)[number]) => (single ? edge(b.from) : `${edge(b.from)} to ${edge(b.to)}`);
  bins.forEach((b, i) => {
    const x = left + slot * i + (slot - wide) / 2;
    if (b.count) shapes.push({ tag: 'path', attrs: { d: columnPath(x, wide, bottom, atY(b.count)), fill: theme.series[0]! } });
    targets.push({
      x: x + wide / 2,
      y: atY(b.count),
      title: range(b),
      rows: [{ name: 'Rows', value: formatCount(b.count), color: theme.series[0]! }],
      highlight: [{ tag: 'rect', attrs: { x: px(left + slot * i), y: top, width: px(slot), height: px(bottom - top), fill: theme.ink, 'fill-opacity': 0.06 } }],
    });
  });
  edges.forEach((e, i) => {
    if (i % every === 0) shapes.push(text(single ? (left + right) / 2 : left + slot * i, height - 8, edge(e), theme.muted, { 'text-anchor': 'middle' }));
  });
  if (!single) {
    const lo = bins[0]!.from;
    const x = left + ((data.median - lo) / (bins.at(-1)!.to - lo)) * (right - left);
    const name = `Median ${formatNumber(data.median, value)}`;
    const flip = x + textWidth(name) + 8 > right;
    shapes.push(line(x, 8, x, bottom, theme.muted, { 'stroke-width': 1.5, 'stroke-dasharray': '6 4' }));
    shapes.push(text(flip ? x - 6 : x + 6, 16, name, theme.muted, { 'text-anchor': flip ? 'end' : 'start' }));
  }
  return {
    width, height, shapes, targets, pick: 'x', legend: [],
    table: { headers: [value.name, 'Rows'], rows: [...bins.map((b) => [range(b), formatCount(b.count)]), ['Median', formatNumber(data.median, value)]] },
    summary: `Histogram of ${value.name} in ${bins.length} bins. The median is ${formatNumber(data.median, value)}.`,
  };
}

function scatterScene(data: ScatterData, width: number, height: number, theme: ChartTheme): Scene {
  const points = data.groups.flatMap((g) => g.points.map((p) => ({ ...p, key: g.key })));
  const extent = (get: (p: { x: number; y: number }) => number) => {
    let min = Infinity;
    let max = -Infinity;
    for (const p of points) {
      min = Math.min(min, get(p));
      max = Math.max(max, get(p));
    }
    return [min > 0 && min < max * 0.4 ? 0 : min, max] as const;
  };
  const yTicks = niceTicks(...extent((p) => p.y), 4);
  const yTick = axisFormatter(yTicks, data.y);
  const left = Math.max(...yTicks.map((t) => textWidth(yTick(t)))) + 14;
  const right = width - 20;
  const top = 24;
  const bottom = height - 44;
  const xTicks = niceTicks(...extent((p) => p.x), Math.max(2, Math.floor((right - left) / 90)));
  const xTick = axisFormatter(xTicks, data.x);
  const atX = (v: number) => left + ((v - xTicks[0]!) / (xTicks.at(-1)! - xTicks[0]!)) * (right - left);
  const atY = (v: number) => bottom - ((v - yTicks[0]!) / (yTicks.at(-1)! - yTicks[0]!)) * (bottom - top);
  const shapes = valueAxis(yTicks, left, right, atY, yTick, theme);
  shapes.push(line(left, bottom, right, bottom, theme.axis));
  for (const t of xTicks) shapes.push(text(atX(t), bottom + 18, xTick(t), theme.muted, { 'text-anchor': 'middle' }));
  shapes.push(text(right, height - 6, `${data.x.name} →`, theme.muted, { 'text-anchor': 'end' }));
  shapes.push(text(2, 12, `↑ ${data.y.name}`, theme.muted));
  const dense = points.length > 150;
  for (const p of points) {
    shapes.push({ tag: 'circle', attrs: { cx: px(atX(p.x)), cy: px(atY(p.y)), r: 4, fill: seriesColor(theme, p.key.slot), ...(dense ? { 'fill-opacity': 0.45 } : { stroke: theme.surface, 'stroke-width': 1.5 }) } });
  }
  const rows = (p: { x: number; y: number }, color: string) => [
    { name: data.y.name, value: formatNumber(p.y, data.y), color },
    { name: data.x.name, value: formatNumber(p.x, data.x), color: '' },
  ];
  const named = data.groups.length > 1 || data.groups[0]!.key.name !== '';
  return {
    width, height, shapes, pick: 'xy',
    targets: points.map((p) => {
      const color = seriesColor(theme, p.key.slot);
      return {
        x: atX(p.x), y: atY(p.y), title: p.key.name, rows: rows(p, color),
        highlight: [{ tag: 'circle', attrs: { cx: px(atX(p.x)), cy: px(atY(p.y)), r: 6, fill: color, stroke: theme.surface, 'stroke-width': 2 } }],
      };
    }),
    legend: legendFor(data.groups, theme, false),
    table: {
      headers: [data.x.name, data.y.name, ...(named ? ['Group'] : [])],
      rows: points.map((p) => [formatNumber(p.x, data.x), formatNumber(p.y, data.y), ...(named ? [p.key.name] : [])]),
    },
    summary: `Scatter plot of ${formatCount(points.length)} points, ${data.y.name} against ${data.x.name}.`,
  };
}

function correlationScene(data: CorrelationData, width: number, height: number, theme: ChartTheme): Scene {
  const n = data.columns.length;
  const gutter = Math.min(width * 0.32, Math.max(...data.columns.map((c) => textWidth(c.name))) + 12);
  const cellW = Math.min(110, (width - gutter - 8) / n);
  const top = 4;
  const cellH = Math.min(48, (height - top - 24) / n);
  const shapes: Shape[] = [];
  const targets: Target[] = [];
  const fill = (r: number) => {
    const size = Math.abs(r);
    if (size < 0.1) return theme.neutral;
    const arm = r > 0 ? theme.positive : theme.negative;
    return arm[size < 0.3 ? 0 : size < 0.5 ? 1 : size < 0.75 ? 2 : 3]!;
  };
  data.columns.forEach((a, row) => {
    const y = top + cellH * row;
    shapes.push(text(gutter - 8, y + cellH / 2 + 4, clip(a.name, gutter - 12), theme.ink, { 'text-anchor': 'end' }));
    shapes.push(text(gutter + cellW * (row + 0.5), top + cellH * n + 16, clip(a.name, cellW - 6), theme.muted, { 'text-anchor': 'middle' }));
    data.columns.forEach((b, col) => {
      const c = data.cells[row]![col]!;
      const x = gutter + cellW * col;
      const box = { x: px(x + 1), y: px(y + 1), width: px(cellW - 2), height: px(cellH - 2), rx: 4 };
      const same = row === col;
      const color = same || !c ? theme.neutral : fill(c.r);
      const value = same ? '1' : c ? c.r.toFixed(2).replace('-0.00', '0.00') : '–';
      shapes.push({ tag: 'rect', attrs: { ...box, fill: color } });
      shapes.push(text(x + cellW / 2, y + cellH / 2 + 4, value, color === theme.neutral ? theme.muted : inkOn(color), { 'text-anchor': 'middle' }));
      if (same) return;
      targets.push({
        x: x + cellW / 2, y: y + cellH / 2, title: `${a.name} and ${b.name}`,
        rows: [{ name: c ? `correlation, ${formatCount(c.n)} rows` : 'not enough values', value, color: c ? color : '' }],
        highlight: [{ tag: 'rect', attrs: { ...box, fill: 'none', stroke: theme.ink, 'stroke-width': 2 } }],
      });
    });
  });
  return {
    width, height, shapes, targets, pick: 'xy', legend: [],
    table: {
      headers: ['', ...data.columns.map((c) => c.name)],
      rows: data.columns.map((c, i) => [c.name, ...data.cells[i]!.map((v) => (v ? v.r.toFixed(2) : ''))]),
    },
    summary: `Correlation table of ${n} number columns, from -1 (move apart) to 1 (move together).`,
  };
}

export const defaultHeight = (data: ChartData) => (data.kind === 'bar' ? Math.max(150, barHeight(data)) : data.kind === 'correlation' ? Math.max(200, data.columns.length * 44 + 28) : 260);

export function buildScene(data: Exclude<ChartData, { kind: 'error' }>, label: string, width: number, height: number, theme: ChartTheme): Scene {
  switch (data.kind) {
    case 'bar':
      return barScene(data, label, width, height, theme);
    case 'line':
      return lineScene(data, label, width, height, theme);
    case 'histogram':
      return histogramScene(data, width, height, theme);
    case 'scatter':
      return scatterScene(data, width, height, theme);
    case 'correlation':
      return correlationScene(data, width, height, theme);
  }
}

export const escapeXml = (value: string) =>
  value
    // XML 1.0 has no way to write most control characters, escaped or not.
     
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const shapeToSvg = ({ tag, attrs, text: content }: Shape) => {
  const list = Object.entries(attrs).map(([k, v]) => ` ${k}="${escapeXml(String(v))}"`).join('');
  return content === undefined ? `<${tag}${list}/>` : `<${tag}${list}>${escapeXml(content)}</${tag}>`;
};

/** A chart as a standalone SVG file, with its title, note and legend drawn in. */
export function sceneToSvg(scene: Scene, theme: ChartTheme, title: string, note = ''): string {
  const pad = 20;
  const head: Shape[] = [text(pad, pad + 14, clip(title, scene.width, 16), theme.ink, { 'font-size': 16, 'font-weight': 600 })];
  let y = pad + 14;
  if (note) head.push(text(pad, (y += 20), clip(note, scene.width), theme.muted));
  if (scene.legend.length) {
    y += 24;
    let x = pad;
    for (const item of scene.legend) {
      const name = clip(item.name, 200);
      const w = 18 + textWidth(name) + 16;
      if (x > pad && x + w > scene.width + pad) {
        x = pad;
        y += 20;
      }
      head.push({ tag: 'rect', attrs: { x, y: item.line ? y - 5 : y - 9, width: 12, height: item.line ? 2 : 10, rx: item.line ? 1 : 2, fill: item.color } });
      head.push(text(x + 18, y, name, theme.muted));
      x += w;
    }
  }
  y += 16;
  const width = scene.width + pad * 2;
  const height = Math.ceil(y + scene.height + pad);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${escapeXml(FONT)}" role="img" aria-label="${escapeXml(`${title}. ${scene.summary}`)}">` +
    `<rect width="100%" height="100%" fill="${theme.surface}"/>` +
    head.map(shapeToSvg).join('') +
    `<g transform="translate(${pad} ${px(y)})">${scene.shapes.map(shapeToSvg).join('')}</g></svg>`
  );
}

/** The target nearest to a point, or -1 when the pointer is too far from every dot. */
export function pickTarget(scene: Scene, x: number, y: number): number {
  let best = -1;
  let bestDistance = Infinity;
  scene.targets.forEach((t, i) => {
    const dx = t.x - x;
    const dy = t.y - y;
    const distance = scene.pick === 'x' ? Math.abs(dx) : scene.pick === 'y' ? Math.abs(dy) : Math.hypot(dx, dy);
    if (distance < bestDistance) {
      best = i;
      bestDistance = distance;
    }
  });
  return scene.pick === 'xy' && bestDistance > 48 ? -1 : best;
}

