import { currenciesIn, inferFormat, inferRole, type FormatOverrides } from './infer';
import type { Cell, Column, ColumnType, DateOrder, DecimalMark, RawTable, Table } from './types';
import { cellText, isMissing, parseCell } from './values';
import { countValues, quantile } from './stats';

export const MISSING_RULES = ['keep', 'drop', 'mean', 'median', 'mode', 'previous', 'value'] as const;
export type MissingRule = (typeof MISSING_RULES)[number];

export interface ColumnRecipe extends FormatOverrides {
  name?: string;
  drop?: boolean;
  missing?: MissingRule;
  fill?: string;
}

export interface CleanOptions {
  trim: boolean;
  mergeVariants: boolean;
  dropDuplicates: boolean;
  dropEmptyRows: boolean;
  dropEmptyColumns: boolean;
  tidyHeaders: boolean;
}

export type FixId = keyof CleanOptions;

export interface Recipe {
  options: CleanOptions;
  /** Keyed by the column's position in the original file. */
  columns: Record<number, ColumnRecipe>;
}

export const defaultRecipe = (): Recipe => ({
  options: {
    trim: true,
    mergeVariants: true,
    dropDuplicates: true,
    dropEmptyRows: true,
    dropEmptyColumns: true,
    tidyHeaders: false,
  },
  columns: {},
});

/** One thing found in the file. Fixes carry an id and can be switched off; the rest are for a person to check. */
export interface Finding {
  key: string;
  fix?: FixId;
  column?: number;
  title: string;
  count: number;
  unit: 'cell' | 'row' | 'column';
  applied: boolean;
  examples: string[];
}

export interface CleanResult {
  table: Table;
  findings: Finding[];
  rawRows: number;
}

/** Anything but single plain spaces between words. Checking first avoids rebuilding every clean value. */
const UNTIDY = /^\s|\s$|\s\s|[^\S ]|\u200b/;
const tidy = (text: string) => (UNTIDY.test(text) ? text.replace(/[\s\u200b]+/g, ' ').trim() : text);

export function snakeCase(name: string): string {
  const s = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/%/g, ' pct ')
    .replace(/([a-z\d])([A-Z])/g, '$1_$2')
    .replace(/[^\p{L}\p{N}]+/gu, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();
  return s || 'column';
}

const quoted = (text: string) => `“${text.length > 40 ? `${text.slice(0, 39)}…` : text}”`;

class Examples {
  readonly list: string[] = [];
  private readonly seen = new Set<string>();
  add(text: string) {
    if (this.list.length < 4 && !this.seen.has(text)) {
      this.seen.add(text);
      this.list.push(text);
    }
  }
}

/** Two spellings are one value when they differ only in case, spacing, hyphens or a closing full stop. */
const variantKey = (text: string) => text.toLowerCase().replace(/[\s_-]+/g, ' ').replace(/\.$/, '').trim();

function mergeMap(values: string[]): Map<string, string> {
  const groups = new Map<string, Map<string, number>>();
  for (const v of values) {
    const key = variantKey(v);
    const spellings = groups.get(key) ?? new Map<string, number>();
    spellings.set(v, (spellings.get(v) ?? 0) + 1);
    groups.set(key, spellings);
  }
  const out = new Map<string, string>();
  for (const spellings of groups.values()) {
    if (spellings.size < 2) continue;
    // The most used spelling wins. On a tie, a capitalised one looks better in a report.
    const [best] = [...spellings].sort((a, b) => b[1] - a[1] || Number(/^\p{Lu}\p{Ll}/u.test(b[0])) - Number(/^\p{Lu}\p{Ll}/u.test(a[0])) || a[0].localeCompare(b[0]));
    for (const s of spellings.keys()) if (s !== best![0]) out.set(s, best![0]);
  }
  return out;
}

function fillValue(rule: MissingRule, column: Column, cells: Cell[], fill: string | undefined): Cell {
  if (rule === 'value') return fill === undefined || isMissing(fill) ? null : parseCell(tidy(fill), column);
  const present = cells.filter((c) => c !== null);
  if (present.length === 0) return null;
  if (rule === 'mode') {
    const label = countValues(present)[0]!.value;
    return parseCell(label, { ...column, decimalMark: '.' }) ?? present.find((c) => String(c) === label) ?? null;
  }
  if (column.type !== 'number') return null;
  const numbers = present as number[];
  if (rule === 'mean') return Number((numbers.reduce((a, b) => a + b, 0) / numbers.length).toPrecision(6));
  return quantile(Float64Array.from(numbers).sort(), 0.5);
}

/** Which ways of filling gaps make sense for a type. */
export const rulesFor = (type: ColumnType): MissingRule[] =>
  type === 'number' ? [...MISSING_RULES] : type === 'date' ? ['keep', 'drop', 'previous', 'value'] : ['keep', 'drop', 'mode', 'previous', 'value'];

/**
 * Turns raw text into a typed table by following a recipe. It never changes its input, so
 * switching a fix off simply runs it again. Every fix is counted even when it is off, which
 * is what lets the interface say what a switch would do.
 */
export function clean(raw: RawTable, recipe: Recipe): CleanResult {
  const { options } = recipe;
  const findings: Finding[] = [];
  const width = raw.headers.length;

  // Spaces first: every later comparison depends on it.
  let spaced = 0;
  const spacedExamples = new Examples();
  const text: string[][] = raw.rows.map((row) =>
    row.map((value) => {
      const next = tidy(value);
      if (next === value) return value;
      if (next !== '') {
        spaced++;
        spacedExamples.add(`“${value.slice(0, 40).replaceAll('\n', '↵')}”`);
      }
      return options.trim || next === '' ? next : value;
    }),
  );
  findings.push({ key: 'trim', fix: 'trim', title: 'Extra spaces', count: spaced, unit: 'cell', applied: options.trim, examples: spacedExamples.list });

  // Empty rows and columns.
  let sourceRows = text.map((_, i) => i);
  const emptyRows = sourceRows.filter((r) => text[r]!.every(isMissing));
  if (options.dropEmptyRows && emptyRows.length) {
    const gone = new Set(emptyRows);
    sourceRows = sourceRows.filter((r) => !gone.has(r));
  }
  findings.push({ key: 'dropEmptyRows', fix: 'dropEmptyRows', title: 'Empty rows', count: emptyRows.length, unit: 'row', applied: options.dropEmptyRows, examples: emptyRows.slice(0, 4).map((r) => `row ${r + 2}`) });

  const all = Array.from({ length: width }, (_, c) => c);
  const emptyColumns = all.filter((c) => text.every((row) => isMissing(row[c]!)));
  findings.push({ key: 'dropEmptyColumns', fix: 'dropEmptyColumns', title: 'Empty columns', count: emptyColumns.length, unit: 'column', applied: options.dropEmptyColumns, examples: emptyColumns.slice(0, 4).map((c) => raw.headers[c]!) });
  const kept = all.filter((c) => !recipe.columns[c]?.drop && !(options.dropEmptyColumns && emptyColumns.includes(c)));

  // Types, column by column.
  const columns: Column[] = [];
  const cellsByColumn: Cell[][] = [];
  const usedNames = new Set<string>();
  const later: Finding[] = [];
  let merged = 0;
  const mergedExamples = new Examples();
  let renamed = 0;
  const renamedExamples = new Examples();

  for (const c of kept) {
    const own = recipe.columns[c] ?? {};
    const values = sourceRows.map((r) => text[r]![c]!);
    const format = inferFormat(values, own);

    const header = raw.headers[c]!;
    const snake = snakeCase(header);
    if (snake !== header) {
      renamed++;
      renamedExamples.add(`${header} → ${snake}`);
    }
    const wanted = own.name?.trim() || (options.tidyHeaders ? snake : header);
    let name = wanted;
    for (let k = 2; usedNames.has(name.toLowerCase()); k++) name = `${wanted}_${k}`;
    usedNames.add(name.toLowerCase());

    let invalid = 0;
    const invalidExamples = new Examples();
    const known = new Map<string, Cell>();
    let cells: Cell[] = values.map((value) => {
      let cell = known.get(value);
      if (cell === undefined) known.set(value, (cell = isMissing(value) ? null : parseCell(value, format)));
      if (cell === null && !isMissing(value)) {
        invalid++;
        invalidExamples.add(quoted(value));
      }
      return cell;
    });
    if (invalid) {
      const noun = { number: 'a number', date: 'a real date', boolean: 'yes or no', text: 'text' }[format.type];
      later.push({ key: `invalid-${c}`, column: c, title: `${name}: not ${noun}, left blank`, count: invalid, unit: 'cell', applied: true, examples: invalidExamples.list });
    }
    if (format.dateOrderAmbiguous) {
      later.push({ key: `order-${c}`, column: c, title: `${name}: dates could be day first or month first`, count: cells.length, unit: 'cell', applied: false, examples: values.filter((v) => !isMissing(v)).slice(0, 2).map(quoted) });
    }
    if (format.type === 'number') {
      const currencies = currenciesIn(values, format.decimalMark);
      if (currencies.length > 1) {
        later.push({ key: `currency-${c}`, column: c, title: `${name}: more than one currency, so sums are not reliable`, count: currencies.length, unit: 'cell', applied: false, examples: currencies.slice(0, 4) });
      }
    }

    const distinct = new Set(cells.filter((v) => v !== null)).size;
    const present = cells.reduce<number>((n, v) => n + (v === null ? 0 : 1), 0);
    const role = inferRole({ name, type: format.type }, present, distinct);

    if (format.type === 'text' && role !== 'id') {
      const map = mergeMap(cells.filter((v): v is string => typeof v === 'string'));
      if (map.size) {
        for (const v of cells) if (typeof v === 'string' && map.has(v)) merged++;
        for (const [from, to] of map) mergedExamples.add(`${from} → ${to}`);
        if (options.mergeVariants) cells = cells.map((v) => (typeof v === 'string' ? (map.get(v) ?? v) : v));
      }
    }
    columns.push({ ...format, source: c, name, role });
    cellsByColumn.push(cells);
  }
  findings.push({ key: 'mergeVariants', fix: 'mergeVariants', title: 'Different spellings of one value', count: merged, unit: 'cell', applied: options.mergeVariants, examples: mergedExamples.list });

  let rows: Cell[][] = sourceRows.map((_, i) => cellsByColumn.map((cells) => cells[i]!));

  // Duplicates are looked for after the fixes above, so "north " and "North" count as the same.
  const seen = new Map<string, number>();
  const repeats: number[] = [];
  const repeatExamples = new Examples();
  rows.forEach((row, i) => {
    const key = JSON.stringify(row);
    const first = seen.get(key);
    if (first === undefined) seen.set(key, i);
    else {
      repeats.push(i);
      repeatExamples.add(`row ${sourceRows[i]! + 2} repeats row ${sourceRows[first]! + 2}`);
    }
  });
  if (options.dropDuplicates && repeats.length) {
    const gone = new Set(repeats);
    rows = rows.filter((_, i) => !gone.has(i));
    sourceRows = sourceRows.filter((_, i) => !gone.has(i));
  }
  findings.push({ key: 'dropDuplicates', fix: 'dropDuplicates', title: 'Duplicate rows', count: repeats.length, unit: 'row', applied: options.dropDuplicates, examples: repeatExamples.list });
  findings.push({ key: 'tidyHeaders', fix: 'tidyHeaders', title: 'Headers to snake_case', count: renamed, unit: 'column', applied: options.tidyHeaders, examples: renamedExamples.list });
  findings.push(...later);

  // Gaps last. Rows are dropped before averages are taken, so a fill describes the rows that stay.
  const ruleOf = (column: Column): MissingRule => {
    const rule = recipe.columns[column.source]?.missing ?? 'keep';
    return rulesFor(column.type).includes(rule) ? rule : 'keep';
  };
  columns.forEach((column, c) => {
    if (ruleOf(column) !== 'drop') return;
    const before = rows.length;
    const stay = rows.map((row) => row[c] !== null);
    rows = rows.filter((_, i) => stay[i]);
    sourceRows = sourceRows.filter((_, i) => stay[i]);
    if (before > rows.length) findings.push({ key: `missing-${column.source}`, column: column.source, title: `${column.name}: rows without a value removed`, count: before - rows.length, unit: 'row', applied: true, examples: [] });
  });
  columns.forEach((column, c) => {
    const rule = ruleOf(column);
    if (rule === 'keep' || rule === 'drop') return;
    let filled = 0;
    let used = '';
    if (rule === 'previous') {
      let last: Cell = null;
      for (const row of rows) {
        if (row[c] !== null) last = row[c]!;
        else if (last !== null) {
          row[c] = last;
          filled++;
        }
      }
      used = 'the value above';
    } else {
      const value = fillValue(rule, column, rows.map((row) => row[c]!), recipe.columns[column.source]?.fill);
      if (value === null) return;
      for (const row of rows) {
        if (row[c] === null) {
          row[c] = value;
          filled++;
        }
      }
      used = `${{ mean: 'the mean, ', median: 'the median, ', mode: 'the most common value, ', value: '' }[rule]}${cellText(value, column)}`;
    }
    if (filled) findings.push({ key: `missing-${column.source}`, column: column.source, title: `${column.name}: gaps filled with ${used}`, count: filled, unit: 'cell', applied: true, examples: [] });
  });

  return { table: { columns, rows, sourceRows }, findings, rawRows: raw.rows.length };
}

/** A recipe as a file. Columns go by header name, so it can be used on next month's export. */
export function recipeToJson(recipe: Recipe, headers: string[]): string {
  const columns: Record<string, ColumnRecipe> = {};
  for (const [source, own] of Object.entries(recipe.columns)) {
    const header = headers[Number(source)];
    if (header !== undefined && Object.keys(own).length) columns[header] = own;
  }
  return JSON.stringify({ chartdrop: 1, options: recipe.options, columns }, null, 2) + '\n';
}

const oneOf = <T extends string>(value: unknown, allowed: readonly T[]): T | undefined => allowed.find((a) => a === value);

export function recipeFromJson(json: string, headers: string[]): { recipe: Recipe; unmatched: string[] } {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error('This recipe is not valid JSON.');
  }
  if (typeof data !== 'object' || data === null || (data as { chartdrop?: unknown }).chartdrop !== 1) {
    throw new Error('This is not a ChartDrop recipe.');
  }
  const input = data as { options?: Record<string, unknown>; columns?: Record<string, Record<string, unknown>> };
  const recipe = defaultRecipe();
  for (const key of Object.keys(recipe.options) as FixId[]) {
    const value = input.options?.[key];
    if (typeof value === 'boolean') recipe.options[key] = value;
  }
  const unmatched: string[] = [];
  for (const [header, own] of Object.entries(input.columns ?? {})) {
    const at = headers.findIndex((h) => h.toLowerCase() === header.toLowerCase());
    if (at < 0 || typeof own !== 'object' || own === null) {
      unmatched.push(header);
      continue;
    }
    const next: ColumnRecipe = {};
    const type = oneOf<ColumnType>(own.type, ['number', 'date', 'boolean', 'text']);
    const dateOrder = oneOf<DateOrder>(own.dateOrder, ['dmy', 'mdy']);
    const decimalMark = oneOf<DecimalMark>(own.decimalMark, ['.', ',']);
    const missing = oneOf<MissingRule>(own.missing, MISSING_RULES);
    if (type) next.type = type;
    if (dateOrder) next.dateOrder = dateOrder;
    if (decimalMark) next.decimalMark = decimalMark;
    if (missing) next.missing = missing;
    if (typeof own.name === 'string') next.name = own.name;
    if (typeof own.fill === 'string') next.fill = own.fill;
    if (own.drop === true) next.drop = true;
    recipe.columns[at] = next;
  }
  return { recipe, unmatched };
}
