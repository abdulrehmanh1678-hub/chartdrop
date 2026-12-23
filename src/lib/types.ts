export type ColumnType = 'number' | 'date' | 'boolean' | 'text';

/** What a column is for, which decides how charts are suggested for it. */
export type ColumnRole = 'measure' | 'dimension' | 'time' | 'id';

/** A parsed value. Dates are UTC milliseconds, so tables stay plain and fast to sort. */
export type Cell = number | string | boolean | null;

export interface RawTable {
  headers: string[];
  rows: string[][];
  delimiter: string;
  warnings: string[];
}

export type DateOrder = 'dmy' | 'mdy';
export type DecimalMark = '.' | ',';

export interface ColumnFormat {
  type: ColumnType;
  dateOrder: DateOrder;
  /** True when no value in the column proves which of day and month comes first. */
  dateOrderAmbiguous: boolean;
  decimalMark: DecimalMark;
  /** Shown again on charts and statistics, e.g. "$" or "%". */
  prefix: string;
  suffix: string;
  /** True when the column is money with cents, so $13 is written $13.00 next to $9.50. */
  cents: boolean;
}

export interface Column extends ColumnFormat {
  /** Position in the original file. It is the stable id of a column. */
  source: number;
  name: string;
  role: ColumnRole;
}

export interface Table {
  columns: Column[];
  rows: Cell[][];
  /** For every row, its index in the original file, so any value can be traced back. */
  sourceRows: number[];
}
