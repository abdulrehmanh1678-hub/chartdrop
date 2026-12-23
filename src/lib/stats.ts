import type { Cell, Column, Table } from './types';

export interface NumberStats {
  kind: 'number';
  sum: number;
  mean: number;
  median: number;
  sd: number;
  min: number;
  max: number;
  q1: number;
  q3: number;
  outliers: number;
  bins: Bin[];
}
export interface CategoryStats {
  kind: 'category';
  top: { value: string; count: number }[];
}
export interface DateStats {
  kind: 'date';
  min: number;
  max: number;
  bins: Bin[];
}
export interface Bin {
  from: number;
  to: number;
  count: number;
}
export interface Profile {
  count: number;
  missing: number;
  distinct: number;
  detail: NumberStats | CategoryStats | DateStats | null;
}

/** Linear interpolation between closest ranks, the method Excel's QUARTILE.INC and NumPy use. */
export function quantile(sorted: ArrayLike<number>, q: number): number {
  if (sorted.length === 0) return NaN;
  const at = (sorted.length - 1) * q;
  const low = Math.floor(at);
  const a = sorted[low]!;
  const b = sorted[Math.min(low + 1, sorted.length - 1)]!;
  return a + (b - a) * (at - low);
}

/** A step of 1, 2, 2.5 or 5 times a power of ten that cuts the span into about `count` parts. */
export function niceStep(span: number, count: number): number {
  if (!(span > 0)) return 1;
  const raw = span / Math.max(1, count);
  const power = 10 ** Math.floor(Math.log10(raw));
  const unit = raw / power;
  return (unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 2.5 ? 2.5 : unit <= 5 ? 5 : 10) * power;
}

/** Equal-width bins on round edges. The last bin includes its upper edge. */
export function histogram(sorted: ArrayLike<number>, target = 12): Bin[] {
  if (sorted.length === 0) return [];
  const min = sorted[0]!;
  const max = sorted[sorted.length - 1]!;
  if (min === max) return [{ from: min, to: max, count: sorted.length }];
  const step = niceStep(max - min, target);
  const start = Math.floor(min / step + 1e-9);
  const count = Math.max(1, Math.ceil(max / step - 1e-9) - start);
  const tidy = (n: number) => Number((n * step).toPrecision(12));
  const bins = Array.from({ length: count }, (_, i) => ({ from: tidy(start + i), to: tidy(start + i + 1), count: 0 }));
  for (let i = 0; i < sorted.length; i++) {
    const at = Math.min(count - 1, Math.max(0, Math.floor(sorted[i]! / step - start + 1e-9)));
    bins[at]!.count++;
  }
  return bins;
}

export function numberStats(values: number[]): NumberStats | null {
  if (values.length === 0) return null;
  const sorted = Float64Array.from(values).sort();
  let sum = 0;
  let mean = 0;
  let m2 = 0;
  // Welford's method stays accurate when values are large and close together.
  values.forEach((v, i) => {
    sum += v;
    const d = v - mean;
    mean += d / (i + 1);
    m2 += d * (v - mean);
  });
  const q1 = quantile(sorted, 0.25);
  const q3 = quantile(sorted, 0.75);
  const reach = 1.5 * (q3 - q1);
  return {
    kind: 'number',
    sum,
    mean,
    median: quantile(sorted, 0.5),
    sd: values.length > 1 ? Math.sqrt(m2 / (values.length - 1)) : 0,
    min: sorted[0]!,
    max: sorted[sorted.length - 1]!,
    q1,
    q3,
    outliers: reach > 0 ? values.filter((v) => v < q1 - reach || v > q3 + reach).length : 0,
    bins: histogram(sorted),
  };
}

export function countValues(cells: Iterable<Cell>): { value: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const cell of cells) {
    if (cell === null) continue;
    const key = categoryLabel(cell);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, 'en', { numeric: true }));
}

export const categoryLabel = (cell: Exclude<Cell, null>): string => (cell === true ? 'Yes' : cell === false ? 'No' : String(cell));

export function profileColumn(column: Column, cells: Cell[]): Profile {
  const present = cells.filter((c) => c !== null);
  const base = { count: cells.length, missing: cells.length - present.length, distinct: new Set(present).size };
  if (present.length === 0) return { ...base, detail: null };
  if (column.type === 'number') return { ...base, detail: numberStats(present as number[]) };
  if (column.type === 'date') {
    const sorted = Float64Array.from(present as number[]).sort();
    const min = sorted[0]!;
    const max = sorted[sorted.length - 1]!;
    const parts = 12;
    const width = (max - min) / parts;
    const bins: Bin[] =
      min === max
        ? [{ from: min, to: max, count: sorted.length }]
        : Array.from({ length: parts }, (_, i) => ({ from: min + i * width, to: min + (i + 1) * width, count: 0 }));
    if (min !== max) for (const v of sorted) bins[Math.min(parts - 1, Math.floor((v - min) / width))]!.count++;
    return { ...base, detail: { kind: 'date', min, max, bins } };
  }
  return { ...base, detail: { kind: 'category', top: countValues(present).slice(0, 5) } };
}

export function profileTable(table: Table): Profile[] {
  return table.columns.map((column, c) => profileColumn(column, table.rows.map((row) => row[c]!)));
}

/** Pearson's r over the rows where both values are present. Null when it is not defined. */
export function correlation(table: Table, a: number, b: number): { r: number; n: number } | null {
  let n = 0, ma = 0, mb = 0, saa = 0, sbb = 0, sab = 0;
  for (const row of table.rows) {
    const x = row[a];
    const y = row[b];
    if (typeof x !== 'number' || typeof y !== 'number') continue;
    n++;
    const dx = x - ma;
    const dy = y - mb;
    ma += dx / n;
    mb += dy / n;
    saa += dx * (x - ma);
    sbb += dy * (y - mb);
    sab += dx * (y - mb);
  }
  if (n < 3 || saa === 0 || sbb === 0) return null;
  return { r: Math.max(-1, Math.min(1, sab / Math.sqrt(saa * sbb))), n };
}
