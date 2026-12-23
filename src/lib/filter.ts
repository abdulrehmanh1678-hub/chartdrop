import { categoryLabel } from './stats';
import type { Table } from './types';

export type Filter =
  | { column: number; kind: 'in'; values: string[]; blanks: boolean }
  | { column: number; kind: 'range'; min: number | null; max: number | null }
  | { column: number; kind: 'contains'; text: string };

/** Rows that pass every filter. Filters on columns that are no longer in the table are ignored. */
export function applyFilters(table: Table, filters: Filter[]): Table {
  const tests: ((row: Table['rows'][number]) => boolean)[] = [];
  for (const filter of filters) {
    const at = table.columns.findIndex((c) => c.source === filter.column);
    if (at < 0) continue;
    if (filter.kind === 'in') {
      const allowed = new Set(filter.values);
      tests.push((row) => {
        const cell = row[at]!;
        return cell === null ? filter.blanks : allowed.has(categoryLabel(cell));
      });
    } else if (filter.kind === 'range') {
      const { min, max } = filter;
      if (min === null && max === null) continue;
      tests.push((row) => {
        const cell = row[at];
        return typeof cell === 'number' && (min === null || cell >= min) && (max === null || cell <= max);
      });
    } else {
      const needle = filter.text.trim().toLowerCase();
      if (!needle) continue;
      tests.push((row) => row[at] !== null && String(row[at]).toLowerCase().includes(needle));
    }
  }
  if (tests.length === 0) return table;
  const rows: Table['rows'] = [];
  const sourceRows: number[] = [];
  table.rows.forEach((row, i) => {
    if (tests.every((test) => test(row))) {
      rows.push(row);
      sourceRows.push(table.sourceRows[i]!);
    }
  });
  return { columns: table.columns, rows, sourceRows };
}
