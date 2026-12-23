import type { Cell, Column, ColumnFormat, DateOrder, DecimalMark } from './types';

const MISSING = new Set(['', 'na', 'n/a', '#n/a', 'nan', 'null', 'none', 'nil', '-', '--', '—', '?', '#null!', '#value!', '#ref!', '#div/0!', 'missing', 'undefined']);

export const isMissing = (text: string) => text.length <= 10 && MISSING.has(text.trim().toLowerCase());

const CURRENCY = '[$€£¥₹₨₩₺₽₫฿]|US\\$|Rs\\.?|PKR|USD|EUR|GBP|INR|AED|CAD|AUD';
const NUMBER = new RegExp(
  `^(\\()?\\s*([+-])?\\s*(${CURRENCY})?\\s*([+-])?\\s*(\\d[\\d.,' \\u00a0\\u202f]*|[.,]\\d+)(e[+-]?\\d+)?\\s*(%|${CURRENCY})?\\s*(\\))?$`,
  'i',
);

/** Most numbers in most files look like this, and skipping the full pattern for them is much faster. */
const PLAIN = /^-?\d+(?:\.\d+)?$/;

export interface NumberParts {
  value: number;
  prefix: string;
  suffix: string;
}

function digitsToNumber(digits: string, mark: DecimalMark): number {
  const group = mark === '.' ? ',' : '.';
  const plain = digits.replace(/[' \u00a0\u202f]/g, '');
  const [whole = '', fraction, ...more] = plain.split(mark);
  if (more.length || fraction?.includes(group)) return NaN;
  if (whole.includes(group)) {
    const groups = whole.split(group);
    // 1,234,567 and the South Asian 12,34,567 are both fine; 1,2 is not a grouped number.
    const ok = groups[0]!.length >= 1 && groups[0]!.length <= 3 && groups.at(-1)!.length === 3 && groups.slice(1, -1).every((g) => g.length === 2 || g.length === 3);
    if (!ok) return NaN;
  }
  return Number(`${whole.replaceAll(group, '') || '0'}.${fraction || '0'}`);
}

export function parseNumber(text: string, mark: DecimalMark = '.'): NumberParts | null {
  if (mark === '.' && PLAIN.test(text)) return { value: Number(text) || 0, prefix: '', suffix: '' };
  const m = NUMBER.exec(text.trim());
  if (!m) return null;
  const [, open, sign1, before, sign2, digits, exponent, after, close] = m;
  if (Boolean(open) !== Boolean(close) || (sign1 && sign2)) return null;
  const size = digitsToNumber(digits!, mark);
  if (Number.isNaN(size)) return null;
  const negative = Boolean(open) || sign1 === '-' || sign2 === '-';
  const value = Number(`${size}${exponent ?? ''}`) * (negative ? -1 : 1);
  if (!Number.isFinite(value)) return null;
  return { value: value === 0 ? 0 : value, prefix: before ?? '', suffix: after ?? '' };
}

/** Which mark a number proves is its decimal one, if it proves anything: "1,234" could be either. */
export function decimalEvidence(text: string): DecimalMark | null {
  const digits = NUMBER.exec(text.trim())?.[5];
  if (!digits) return null;
  const dot = digits.lastIndexOf('.');
  const comma = digits.lastIndexOf(',');
  if (dot >= 0 && comma >= 0) return dot > comma ? '.' : ',';
  const at = Math.max(dot, comma);
  if (at < 0) return null;
  const mark = dot >= 0 ? '.' : ',';
  if (digits.indexOf(mark) !== at) return mark === '.' ? ',' : '.';
  return digits.length - at - 1 === 3 && at <= 3 && at > 0 && digits[0] !== '0' ? null : mark;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const TIME = String.raw`(?:[T\s,]+(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*([ap]m)?\s*(Z|[+-]\d{2}:?\d{2})?)?`;
const ISO = new RegExp(String.raw`^(\d{4})[-/.](\d{1,2})(?:[-/.](\d{1,2})${TIME})?$`, 'i');
const NUMERIC = new RegExp(String.raw`^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})${TIME}$`, 'i');
const DAY_MONTH = new RegExp(String.raw`^(?:[a-z]{3,9},?\s+)?(\d{1,2})(?:st|nd|rd|th)?[\s-]+([a-z]{3,9})\.?,?[\s-]+(\d{4}|\d{2})${TIME}$`, 'i');
const MONTH_DAY = new RegExp(String.raw`^(?:[a-z]{3,9},?\s+)?([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})${TIME}$`, 'i');
const MONTH_YEAR = /^([a-z]{3,9})\.?[\s-]+(\d{4})$/i;

const fullYear = (y: string) => (y.length === 2 ? Number(y) + (Number(y) < 70 ? 2000 : 1900) : Number(y));

function monthNumber(name: string): number {
  const at = MONTHS.indexOf(name.slice(0, 3).toLowerCase());
  const full = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  return at >= 0 && (full[at]!.startsWith(name.toLowerCase()) || name.toLowerCase() === 'sept') ? at + 1 : 0;
}

function utc(y: number, m: number, d: number, time: (string | undefined)[]): number | null {
  if (m < 1 || m > 12 || d < 1 || y < 1000) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  // Date rolls 31 February over to March. A file that says so holds a mistake, not a date in March.
  if (date.getUTCMonth() !== m - 1) return null;
  const [hh, mm, ss, meridiem, zone] = time;
  let hours = Number(hh ?? 0);
  const minutes = Number(mm ?? 0);
  const seconds = Number(ss ?? 0);
  if (meridiem) {
    if (hours < 1 || hours > 12) return null;
    hours = (hours % 12) + (meridiem.toLowerCase() === 'pm' ? 12 : 0);
  }
  if (hours > 23 || minutes > 59 || seconds > 59) return null;
  let offset = 0;
  if (zone && zone.toUpperCase() !== 'Z') {
    offset = (Number(zone.slice(1, 3)) * 60 + Number(zone.slice(-2))) * (zone[0] === '-' ? -1 : 1);
  }
  return date.getTime() + ((hours * 60 + minutes - offset) * 60 + seconds) * 1000;
}

/** Reads a date as UTC milliseconds. Returns null for anything that is not a real calendar date. */
export function parseDate(text: string, order: DateOrder = 'dmy'): number | null {
  const t = text.trim();
  if (t.length < 6 || t.length > 40) return null;
  let m = ISO.exec(t);
  // "1999.12" is a number; a year and month need a dash or a slash.
  if (m) return m[3] === undefined && t[4] === '.' ? null : utc(Number(m[1]), Number(m[2]), Number(m[3] ?? 1), m.slice(4));
  m = NUMERIC.exec(t);
  if (m) {
    const [day, month] = order === 'dmy' ? [m[1], m[2]] : [m[2], m[1]];
    return utc(fullYear(m[3]!), Number(month), Number(day), m.slice(4));
  }
  m = DAY_MONTH.exec(t);
  if (m) return utc(fullYear(m[3]!), monthNumber(m[2]!), Number(m[1]), m.slice(4));
  m = MONTH_DAY.exec(t);
  if (m) return utc(Number(m[3]), monthNumber(m[1]!), Number(m[2]), m.slice(4));
  m = MONTH_YEAR.exec(t);
  if (m) return utc(Number(m[2]), monthNumber(m[1]!), 1, []);
  return null;
}

/** Which order a date like 03/25/2024 proves, or null when it could be read both ways. */
export function dateOrderEvidence(text: string): DateOrder | null {
  const m = NUMERIC.exec(text.trim());
  if (!m) return null;
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (a > 12 && b <= 12) return 'dmy';
  if (b > 12 && a <= 12) return 'mdy';
  return null;
}

export const isNumericDate = (text: string) => NUMERIC.test(text.trim());

const TRUE = new Set(['true', 'yes', 'y', 't']);
const FALSE = new Set(['false', 'no', 'n', 'f']);

export function parseBoolean(text: string): boolean | null {
  const t = text.trim().toLowerCase();
  return TRUE.has(t) ? true : FALSE.has(t) ? false : null;
}

/** Reads text as the column's type. Null means the text does not fit the type. */
export function parseCell(text: string, format: ColumnFormat): Cell {
  switch (format.type) {
    case 'number':
      return parseNumber(text, format.decimalMark)?.value ?? null;
    case 'date':
      return parseDate(text, format.dateOrder);
    case 'boolean':
      return parseBoolean(text);
    case 'text':
      return text;
  }
}

export function isoDate(ms: number): string {
  const iso = new Date(ms).toISOString();
  return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso.slice(0, 19).replace('T', ' ');
}

/** The exact value, as written to exports. */
export function cellText(cell: Cell, column: Pick<Column, 'type'>): string {
  if (cell === null) return '';
  if (column.type === 'date' && typeof cell === 'number') return isoDate(cell);
  if (typeof cell === 'number') return String(Number(cell.toPrecision(15)));
  return String(cell);
}
