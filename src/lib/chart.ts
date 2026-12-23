import { countValues, categoryLabel, correlation, histogram, quantile } from './stats';
import { autoBucket, bucketStart, nextBucket, type Bucket } from './time';
import type { Cell, Column, Table } from './types';

export const KINDS = ['bar', 'line', 'histogram', 'scatter', 'correlation'] as const;
export type ChartKind = (typeof KINDS)[number];
export const AGGREGATES = ['count', 'sum', 'mean', 'median', 'min', 'max'] as const;
export type Aggregate = (typeof AGGREGATES)[number];

/** What to draw. Columns are named by their position in the original file, so renaming keeps charts intact. */
export interface ChartSpec {
  id: string;
  kind: ChartKind;
  x: number | null;
  y: number | null;
  agg: Aggregate;
  split: number | null;
  bucket: Bucket | 'auto';
}

/** Colours are given out from the whole table, so a filter never repaints what stays. */
export interface SeriesKey {
  name: string;
  /** 0 to 7 is a palette slot. -1 is the neutral grey of "Other". */
  slot: number;
}

export interface ChartError {
  kind: 'error';
  message: string;
}
export interface BarData {
  kind: 'bar';
  categories: string[];
  series: { key: SeriesKey; values: (number | null)[] }[];
  value: Column | null;
  note: string;
}
export interface LineData {
  kind: 'line';
  bucket: Bucket;
  times: number[];
  series: { key: SeriesKey; values: (number | null)[] }[];
  value: Column | null;
  note: string;
}
export interface HistogramData {
  kind: 'histogram';
  bins: { from: number; to: number; count: number }[];
  value: Column;
  median: number;
  note: string;
}
export interface ScatterData {
  kind: 'scatter';
  x: Column;
  y: Column;
  groups: { key: SeriesKey; points: { x: number; y: number }[] }[];
  note: string;
}
export interface CorrelationData {
  kind: 'correlation';
  columns: Column[];
  cells: ({ r: number; n: number } | null)[][];
  note: string;
}
export type ChartData = BarData | LineData | HistogramData | ScatterData | CorrelationData | ChartError;

export const MAX_BARS = 12;
export const MAX_SERIES = 8;
/** More than three colours in one cloud of dots cannot be told apart by everyone. */
export const MAX_SCATTER_SERIES = 3;
const MAX_POINTS = 1500;
const MAX_CORRELATED = 8;

export function aggregate(values: number[], agg: Aggregate): number | null {
  if (agg === 'count') return values.length;
  if (values.length === 0) return null;
  switch (agg) {
    case 'sum':
      return Number(values.reduce((a, b) => a + b, 0).toPrecision(14));
    case 'mean':
      return values.reduce((a, b) => a + b, 0) / values.length;
    case 'median':
      return quantile(Float64Array.from(values).sort(), 0.5);
    case 'min':
      return values.reduce((a, b) => Math.min(a, b));
    case 'max':
      return values.reduce((a, b) => Math.max(a, b));
  }
}

/** Only counts and sums add up to a whole, so only they can be stacked or gathered into "Other". */
export const addsUp = (agg: Aggregate) => agg === 'count' || agg === 'sum';

const indexOf = (table: Table, source: number | null) => table.columns.findIndex((c) => c.source === source);
const fail = (message: string): ChartError => ({ kind: 'error', message });
export const BLANK = '(blank)';
const OTHER = 'Other';
const label = (cell: Cell) => (cell === null ? BLANK : categoryLabel(cell));

/** The series of a split column, biggest first, with the tail gathered into "Other". */
export function seriesKeys(whole: Table, split: number, most: number): SeriesKey[] {
  const at = indexOf(whole, split);
  if (at < 0) return [];
  const names = countValues(whole.rows.map((row) => label(row[at]!))).map((v) => v.value);
  if (names.length <= most) return names.map((name, slot) => ({ name, slot }));
  const keep = most === MAX_SCATTER_SERIES ? most : most - 1;
  return [...names.slice(0, keep).map((name, slot) => ({ name, slot })), { name: OTHER, slot: -1 }];
}

function seriesFinder(keys: SeriesKey[]) {
  const at = new Map(keys.map((k, i) => [k.name, i]));
  const rest = keys.findIndex((k) => k.slot === -1);
  return (name: string) => at.get(name) ?? rest;
}

const SINGLE: SeriesKey[] = [{ name: '', slot: 0 }];

/** Works out the numbers behind a chart. `whole` is the table before filters, `table` after. */
export function chartData(spec: ChartSpec, table: Table, whole: Table): ChartData {
  if (table.rows.length === 0) return fail('No rows match the filters.');
  const xi = indexOf(table, spec.x);
  const yi = indexOf(table, spec.y);
  const x = table.columns[xi];
  const y = table.columns[yi];

  if (spec.kind === 'correlation') {
    const all = table.columns.map((c, i) => ({ c, i })).filter(({ c }) => c.type === 'number' && c.role === 'measure');
    if (all.length < 2) return fail('This chart needs at least two number columns.');
    const used = all.slice(0, MAX_CORRELATED);
    return {
      kind: 'correlation',
      columns: used.map(({ c }) => c),
      cells: used.map((a) => used.map((b) => correlation(table, a.i, b.i))),
      note: all.length > used.length ? `First ${used.length} of ${all.length} number columns` : '',
    };
  }

  if (!x) return fail('Pick a column to start this chart.');

  if (spec.kind === 'histogram') {
    if (x.type !== 'number') return fail(`“${x.name}” is not a number column, so it has no distribution.`);
    const values = Float64Array.from(table.rows.map((r) => r[xi]).filter((v): v is number => typeof v === 'number')).sort();
    if (values.length === 0) return fail(`“${x.name}” has no values here.`);
    return { kind: 'histogram', bins: histogram(values, 16), value: x, median: quantile(values, 0.5), note: '' };
  }

  if (spec.kind === 'scatter') {
    if (x.type !== 'number' || !y || y.type !== 'number') return fail('A scatter plot needs two number columns.');
    const keys = spec.split === null ? SINGLE : seriesKeys(whole, spec.split, MAX_SCATTER_SERIES);
    const si = indexOf(table, spec.split);
    const find = seriesFinder(keys);
    const rows = table.rows.filter((r) => r[xi] !== null && r[yi] !== null);
    if (rows.length === 0) return fail('No row has both values.');
    const step = Math.max(1, rows.length / MAX_POINTS);
    const groups = keys.map((key) => ({ key, points: [] as { x: number; y: number }[] }));
    for (let i = 0; i < rows.length; i += step) {
      const row = rows[Math.floor(i)]!;
      groups[si < 0 ? 0 : find(label(row[si]!))]?.points.push({ x: row[xi] as number, y: row[yi] as number });
    }
    const note = step > 1 ? `An even sample of ${MAX_POINTS.toLocaleString('en-US')} from ${rows.length.toLocaleString('en-US')} rows` : '';
    return { kind: 'scatter', x, y, groups: groups.filter((g) => g.points.length), note };
  }

  // Bars and lines share one job: group the rows, then aggregate each group.
  const agg = y && y.type === 'number' ? spec.agg : 'count';
  const value = agg === 'count' ? null : y!;
  const canSplit = spec.split !== null && spec.split !== spec.x && (spec.kind === 'line' || addsUp(agg));
  const keys = canSplit ? seriesKeys(whole, spec.split!, MAX_SERIES) : SINGLE;
  const si = canSplit ? indexOf(table, spec.split) : -1;
  const find = seriesFinder(keys);

  const groups = new Map<string | number, number[][]>();
  let bucket: Bucket = 'month';
  if (spec.kind === 'line') {
    if (x.type !== 'date') return fail(`A line needs a date column, and “${x.name}” is not one.`);
    let min = Infinity;
    let max = -Infinity;
    for (const row of table.rows) {
      const t = row[xi];
      if (typeof t !== 'number') continue;
      min = Math.min(min, t);
      max = Math.max(max, t);
    }
    if (min > max) return fail(`“${x.name}” has no dates here.`);
    bucket = spec.bucket === 'auto' ? autoBucket(min, max) : spec.bucket;
  }
  for (const row of table.rows) {
    const cell = row[xi]!;
    if (spec.kind === 'line' && cell === null) continue;
    const group = spec.kind === 'line' ? bucketStart(cell as number, bucket) : x.type === 'date' ? new Date(cell as number).toISOString().slice(0, 10) : label(cell);
    const v = value ? row[yi] : 1;
    if (typeof v !== 'number') continue;
    let lists = groups.get(group);
    if (!lists) groups.set(group, (lists = keys.map(() => [])));
    lists[si < 0 ? 0 : find(label(row[si]!))]?.push(v);
  }
  if (groups.size === 0) return fail('Nothing to add up here: the value column is empty.');

  if (spec.kind === 'line') {
    const found = [...groups.keys()] as number[];
    const first = found.reduce((a, b) => Math.min(a, b));
    const last = found.reduce((a, b) => Math.max(a, b));
    const times: number[] = [];
    for (let t = first; t <= last; t = nextBucket(t, bucket)) {
      times.push(t);
      if (times.length > 5000) return fail(`Too many ${bucket}s to draw. Pick a longer period.`);
    }
    // A month with no rows sold nothing, so sums fall to zero. An average of nothing is a gap.
    const series = keys.map((key, k) => ({
      key,
      values: times.map((t) => aggregate(groups.get(t)?.[k] ?? [], agg) ?? (agg === 'sum' ? 0 : null)),
    }));
    return { kind: 'line', bucket, times, series: series.filter((s) => s.values.some((v) => v !== null && v !== 0) || keys.length === 1), value, note: '' };
  }

  const total = (lists: number[][]) => aggregate(lists.flat(), agg) ?? 0;
  const ordered = [...groups].map(([name, lists]) => ({ name: String(name), lists, total: total(lists) }));
  const natural = x.role === 'time' || x.type === 'number';
  ordered.sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'en', { numeric: true }));
  let shown = ordered.slice(0, MAX_BARS);
  let note = '';
  if (ordered.length > MAX_BARS) {
    if (addsUp(agg)) {
      const rest = ordered.slice(MAX_BARS - 1);
      shown = ordered.slice(0, MAX_BARS - 1);
      shown.push({ name: `${rest.length} others`, lists: keys.map((_, k) => rest.flatMap((g) => g.lists[k]!)), total: 0 });
    } else note = `Top ${MAX_BARS} of ${ordered.length}`;
  }
  if (natural && ordered.length <= MAX_BARS) shown.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
  const series = keys.map((key, k) => ({ key, values: shown.map((g) => aggregate(g.lists[k]!, agg)) }));
  return { kind: 'bar', categories: shown.map((g) => g.name), series: series.filter((s) => s.values.some(Boolean) || keys.length === 1), value, note };
}

const AGG_WORDS: Record<Aggregate, string> = { count: 'Rows', sum: 'Total', mean: 'Average', median: 'Median', min: 'Lowest', max: 'Highest' };

export function valueLabel(spec: ChartSpec, table: Table): string {
  const y = table.columns[indexOf(table, spec.y)];
  return y && y.type === 'number' && spec.agg !== 'count' ? measureLabel(y, spec.agg) : 'Rows';
}

/** "Total Sales", but plain "Order total" where the word is already in the name. */
export const measureLabel = (column: Column, agg: Aggregate) =>
  agg === 'sum' && /(^|[\s_-])total([\s_-]|$)/i.test(column.name) ? column.name : `${AGG_WORDS[agg]} ${column.name}`;

export function chartTitle(spec: ChartSpec, table: Table, bucket?: Bucket): string {
  const name = (source: number | null) => table.columns[indexOf(table, source)]?.name ?? '…';
  switch (spec.kind) {
    case 'correlation':
      return 'How the numbers move together';
    case 'histogram':
      return `Spread of ${name(spec.x)}`;
    case 'scatter':
      return `${name(spec.y)} against ${name(spec.x)}${spec.split === null ? '' : ` by ${name(spec.split)}`}`;
    default: {
      const over = spec.kind === 'line' && bucket ? `by ${bucket}` : `by ${name(spec.x)}`;
      const usable = spec.split !== null && spec.split !== spec.x && (spec.kind === 'line' || addsUp(spec.agg));
      return `${valueLabel(spec, table)} ${over}${usable ? ` and ${name(spec.split)}` : ''}`;
    }
  }
}

/** Numbers that describe one thing, like a price or a score, mean something averaged but not summed. */
const AVERAGED = /(^|[\s_-])(price|rate|rating|score|avg|average|mean|age|pct|percent|percentage|ratio|margin|temp|temperature|height|weight|duration|gpa|discount|index)([\s_-]|$)/i;
const HEADLINE = /revenue|sales|amount|total|income|profit|spend|cost|value|turnover/i;

export const defaultAggregate = (column: Column): Aggregate => (column.suffix === '%' || AVERAGED.test(column.name) ? 'mean' : 'sum');

/** Number columns, the one most likely to be the headline first. */
export function rankMeasures(table: Table): Column[] {
  const weight = (c: Column) => (HEADLINE.test(c.name) ? 4 : 0) + (defaultAggregate(c) === 'sum' ? 2 : 0) + (c.prefix ? 1 : 0);
  return table.columns.filter((c) => c.type === 'number' && c.role === 'measure').sort((a, b) => weight(b) - weight(a));
}

let nextId = 0;
export const newChart = (spec: Partial<ChartSpec> & { kind: ChartKind }): ChartSpec => ({
  id: `chart-${++nextId}`,
  x: null,
  y: null,
  agg: 'count',
  split: null,
  bucket: 'auto',
  ...spec,
});

/** A first board for a table nobody has looked at yet. */
export function suggestCharts(table: Table): ChartSpec[] {
  const measures = rankMeasures(table);
  const [main, second] = measures;
  const time = table.columns.find((c) => c.role === 'time');
  const dimensions = table.columns
    .filter((c) => c.role === 'dimension')
    .map((c) => ({ c, n: new Set(table.rows.map((r) => r[table.columns.indexOf(c)])).size }))
    .filter(({ n }) => n >= 2 && n <= 40)
    // Four to eight groups make the best bars, so columns near that size go first.
    .sort((a, b) => Math.abs(a.n - 6) - Math.abs(b.n - 6))
    .map(({ c, n }) => ({ c, n }));
  const [d1, d2] = dimensions;
  const small = dimensions.find(({ n, c }) => n >= 2 && n <= 4 && c !== d1?.c);
  const y = main ? { y: main.source, agg: defaultAggregate(main) } : {};
  const charts: ChartSpec[] = [];

  if (time) charts.push(newChart({ kind: 'line', x: time.source, ...y }));
  if (d1) charts.push(newChart({ kind: 'bar', x: d1.c.source, ...y }));
  if (d2) charts.push(newChart({ kind: 'bar', x: d2.c.source, ...y, split: small && small.c !== d2.c && (!main || addsUp(defaultAggregate(main))) ? small.c.source : null }));
  if (time && small) charts.push(newChart({ kind: 'line', x: time.source, split: small.c.source }));
  if (main) charts.push(newChart({ kind: 'histogram', x: main.source }));
  if (measures.length >= 3) charts.push(newChart({ kind: 'correlation' }));
  else if (main && second) charts.push(newChart({ kind: 'scatter', x: second.source, y: main.source }));
  return charts;
}
