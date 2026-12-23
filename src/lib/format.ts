import type { Cell, Column } from './types';
import { isoDate } from './values';

const full = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const fine = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 3 });
const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const compactFine = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });

type Affixes = Pick<Column, 'prefix' | 'suffix'> & Partial<Pick<Column, 'cents'>>;
const NONE: Affixes = { prefix: '', suffix: '' };

const wrap = (n: number, text: string, { prefix, suffix }: Affixes) =>
  `${n < 0 ? '-' : ''}${prefix}${/[a-z.]$/i.test(prefix) ? ' ' : ''}${text}${/^[a-z]/i.test(suffix) ? ' ' : ''}${suffix}`;

/** A readable number: two decimals, or three significant digits when it is very small. */
export function formatNumber(n: number, affixes: Affixes = NONE): string {
  const size = Math.abs(n);
  const money = affixes.cents || (affixes.prefix !== '' && size < 1e6 && !Number.isInteger(Number(size.toFixed(2))));
  const text = size !== 0 && size < 0.005 ? fine.format(size) : money ? size.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : full.format(size);
  return wrap(n, text, affixes);
}

/** For tiles and tight labels: full under 10,000 and short above it. */
export function formatShort(n: number, affixes: Affixes = NONE): string {
  const size = Math.abs(n);
  if (size < 10_000) return formatNumber(n, affixes);
  return wrap(n, compact.format(size), affixes);
}

/** One style for all the labels of a chart, so $12.1K never sits next to $7,426.45. */
export function labelFormatter(values: number[], affixes: Affixes = NONE): (n: number) => string {
  const short = values.some((v) => Math.abs(v) >= 10_000);
  return (n) => {
    const size = Math.abs(n);
    return size < 100 ? formatNumber(n, affixes) : wrap(n, short && size >= 1000 ? compact.format(size) : whole.format(size), affixes);
  };
}

/** One style for a whole axis: 0, 2,000, 4,000 or 0, 10K, 20K. */
export function axisFormatter(ticks: number[], affixes: Affixes = NONE): (n: number) => string {
  const top = Math.max(...ticks.map(Math.abs));
  if (top >= 10_000) return (n) => wrap(n, n === 0 ? '0' : compactFine.format(Math.abs(n)), affixes);
  const step = ticks.length > 1 ? Math.abs(ticks[1]! - ticks[0]!) : top;
  const decimals = step > 0 ? Math.min(6, Math.max(0, -Math.floor(Math.log10(step) + 1e-9))) : 0;
  const needs = ticks.some((t) => Math.abs(t * 10 ** decimals - Math.round(t * 10 ** decimals)) > 1e-6) ? decimals + 1 : decimals;
  const f = new Intl.NumberFormat('en-US', { minimumFractionDigits: needs, maximumFractionDigits: needs });
  return (n) => wrap(n, f.format(Math.abs(n)), affixes);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthName = (ms: number) => MONTHS[new Date(ms).getUTCMonth()]!;

export function formatDate(ms: number): string {
  const d = new Date(ms);
  const day = `${d.getUTCDate()} ${monthName(ms)} ${d.getUTCFullYear()}`;
  const iso = isoDate(ms);
  return iso.length > 10 ? `${day}, ${iso.slice(11, 16)}` : day;
}

/** A value as people read it, on screen and in reports. */
export function formatCell(cell: Cell, column: Column): string {
  if (cell === null) return '';
  if (typeof cell === 'boolean') return cell ? 'Yes' : 'No';
  if (typeof cell === 'string') return cell;
  if (column.type === 'date') return formatDate(cell);
  // Years and ids are names that happen to be digits, so they get no thousands separators.
  return column.role === 'measure' ? formatNumber(cell, column) : String(cell);
}

export const formatCount = (n: number) => whole.format(n);
export const formatPercent = (share: number) => (share > 0 && share < 0.001 ? '<0.1%' : `${Number((share * 100).toFixed(1))}%`);
export const countOf = (n: number, one: string, many = `${one}s`) => `${whole.format(n)} ${n === 1 ? one : many}`;
