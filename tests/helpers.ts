import type { Cell, Column, ColumnType, Table } from '../src/lib/types';
import { inferRole } from '../src/lib/infer';

/** A table from columns of values. Date columns are the ones named "date". */
export function table(columns: Record<string, Cell[]>, more: Record<string, Partial<Column>> = {}): Table {
  const names = Object.keys(columns);
  const length = columns[names[0]!]!.length;
  return {
    columns: names.map((name, source) => {
      const present = columns[name]!.filter((v) => v !== null);
      const first = present[0];
      const type: ColumnType = name === 'date' ? 'date' : typeof first === 'number' ? 'number' : typeof first === 'boolean' ? 'boolean' : 'text';
      return {
        source, name, type, role: inferRole({ name, type }, present.length, new Set(present).size),
        prefix: '', suffix: '', cents: false, decimalMark: '.', dateOrder: 'dmy', dateOrderAmbiguous: false, ...more[name],
      };
    }),
    rows: Array.from({ length }, (_, i) => names.map((n) => columns[n]![i]!)),
    sourceRows: Array.from({ length }, (_, i) => i),
  };
}
