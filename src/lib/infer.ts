import type { Column, ColumnFormat, ColumnRole, ColumnType, DateOrder, DecimalMark } from './types';
import { dateOrderEvidence, decimalEvidence, isMissing, isNumericDate, parseBoolean, parseDate, parseNumber } from './values';

/** Share of the values that must fit a type. The rest are reported as values to check. */
const FIT = 0.85;

/** Codes made of digits: "00742" and "+923001234567" lose meaning as numbers, and 17 digits lose precision. */
const DIGIT_CODE = /^0\d+$|^\+\d{9,}$|^\d{16,}$/;

const PLAIN_TEXT: ColumnFormat = {
  type: 'text',
  dateOrder: 'dmy',
  dateOrderAmbiguous: false,
  decimalMark: '.',
  prefix: '',
  suffix: '',
  cents: false,
};

/** Each different value with how often it occurs. Columns repeat themselves, so this saves most of the work. */
type Counts = Map<string, number>;

export function tally(values: Iterable<string>): Counts {
  const counts: Counts = new Map();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return counts;
}

function majority<T>(counts: Counts, vote: (value: string) => T | null, fallback: T): { winner: T; found: boolean; share: number } {
  const votes = new Map<T, number>();
  let all = 0;
  for (const [value, n] of counts) {
    all += n;
    const v = vote(value);
    if (v !== null) votes.set(v, (votes.get(v) ?? 0) + n);
  }
  let winner = fallback;
  let top = 0;
  for (const [v, n] of votes) {
    if (n > top) {
      winner = v;
      top = n;
    }
  }
  return { winner, found: top > 0, share: top / all };
}

export interface FormatOverrides {
  type?: ColumnType;
  dateOrder?: DateOrder;
  decimalMark?: DecimalMark;
}

/** Works out a column's type and format from its text, unless the user has said what it is. */
export function inferFormat(values: string[], set: FormatOverrides = {}): ColumnFormat {
  const present = tally(values);
  for (const v of present.keys()) if (isMissing(v)) present.delete(v);
  let total = 0;
  for (const n of present.values()) total += n;
  const base = { ...PLAIN_TEXT, dateOrder: set.dateOrder ?? 'dmy', decimalMark: set.decimalMark ?? '.' } as ColumnFormat;
  if (total === 0) return { ...base, type: set.type ?? 'text' };
  const fits = (test: (v: string) => boolean) => {
    // Give up as soon as too many values miss, which keeps wide files quick.
    let allowed = Math.floor(total * (1 - FIT));
    for (const [v, n] of present) if (!test(v) && (allowed -= n) < 0) return false;
    return true;
  };

  if (set.type === 'boolean' || (!set.type && fits((v) => parseBoolean(v) !== null))) {
    return { ...base, type: 'boolean' };
  }

  if (!set.type || set.type === 'date') {
    const evidence = majority<DateOrder>(present, dateOrderEvidence, 'dmy');
    const dateOrder = set.dateOrder ?? evidence.winner;
    if (set.type || fits((v) => parseDate(v, dateOrder) !== null)) {
      const dateOrderAmbiguous = !set.dateOrder && !evidence.found && [...present.keys()].some(isNumericDate);
      return { ...base, type: 'date', dateOrder, dateOrderAmbiguous };
    }
  }

  if (!set.type || set.type === 'number') {
    const decimalMark = set.decimalMark ?? majority<DecimalMark>(present, decimalEvidence, '.').winner;
    const isCode = !set.type && [...present.keys()].some((v) => DIGIT_CODE.test(v.trim()));
    if (set.type || (!isCode && fits((v) => parseNumber(v, decimalMark) !== null))) {
      // The symbol many numbers carry, so "$4.50" and "4.50" in one column are shown alike.
      const affix = (side: 'prefix' | 'suffix') => {
        const { winner, share } = majority<string>(present, (v) => parseNumber(v, decimalMark)?.[side] || null, '');
        return share >= 0.2 ? winner : '';
      };
      const prefix = affix('prefix');
      const suffix = affix('suffix');
      const isMoney = prefix !== '' || (suffix !== '' && suffix !== '%');
      const cents = isMoney && [...present.keys()].some((v) => !Number.isInteger(parseNumber(v, decimalMark)?.value ?? 0));
      return { ...base, type: 'number', decimalMark, prefix, suffix, cents };
    }
  }
  return base;
}

/** The different currency symbols in a number column. More than one means the sums would be wrong. */
export function currenciesIn(values: string[], mark: DecimalMark): string[] {
  const found = new Set<string>();
  for (const v of new Set(values)) {
    const p = parseNumber(v, mark);
    if (!p) continue;
    for (const affix of [p.prefix, p.suffix]) if (affix && affix !== '%') found.add(affix.toUpperCase());
  }
  return [...found];
}

const ID_NAME = /(^|[\s_-])(id|uuid|guid|key|code|sku|zip|postcode|phone|mobile|ref|reference|no|number|#)$/i;
const YEAR_NAME = /(^|[\s_-])(year|yr|month|week|day|quarter)$/i;

export function inferRole(column: Pick<Column, 'name' | 'type'>, present: number, distinct: number): ColumnRole {
  if (column.type === 'date') return 'time';
  // "orderId" and "order_id" are both ids, "Paid" is not.
  const spaced = column.name.replace(/([a-z])([A-Z])/g, '$1 $2');
  if (ID_NAME.test(spaced)) return 'id';
  if (column.type === 'number') return YEAR_NAME.test(spaced) ? 'dimension' : 'measure';
  if (column.type === 'text' && present > 20 && distinct > present * 0.9) return 'id';
  return 'dimension';
}
