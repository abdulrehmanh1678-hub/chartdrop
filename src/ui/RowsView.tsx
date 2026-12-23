import { useMemo, useState } from 'react';
import { countOf, formatCell } from '../lib/format';
import type { Cell, RawTable, Table } from '../lib/types';
import { isMissing } from '../lib/values';

const ROW = 36;
const VIEW = 560;
const EXTRA = 8;

export function compareCells(a: Cell, b: Cell): number {
  if (typeof a === 'string' && typeof b === 'string') return a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });
  return Number(a) - Number(b);
}

/** What the file said, when cleaning changed more than the way a value is written. */
export function originalOf(raw: string, cell: Cell): string | null {
  if (cell === null) return isMissing(raw) ? null : raw;
  if (isMissing(raw)) return '(blank)';
  return typeof cell === 'string' && cell !== raw ? raw : null;
}

export function RowsView({ table, raw }: { table: Table; raw: RawTable }) {
  const [sort, setSort] = useState<{ source: number; down: boolean } | null>(null);
  const [top, setTop] = useState(0);
  const order = useMemo(() => {
    const index = table.rows.map((_, i) => i);
    const at = table.columns.findIndex((c) => c.source === sort?.source);
    if (!sort || at < 0) return index;
    return index.sort((a, b) => {
      const x = table.rows[a]![at]!;
      const y = table.rows[b]![at]!;
      // Blanks stay at the end whichever way the column is sorted.
      if (x === null || y === null) return x === y ? a - b : x === null ? 1 : -1;
      return compareCells(x, y) * (sort.down ? -1 : 1) || a - b;
    });
  }, [table, sort]);

  if (table.rows.length === 0) return <p className="card empty">No rows match the filters.</p>;
  const first = Math.max(0, Math.min(Math.floor(top / ROW) - EXTRA, order.length - 1));
  const last = Math.min(order.length, first + Math.ceil(VIEW / ROW) + EXTRA * 2);
  const span = table.columns.length + 1;
  const click = (source: number) => setSort((s) => (s?.source !== source ? { source, down: false } : s.down ? null : { source, down: true }));

  return (
    <>
      <p className="muted small">
        {countOf(table.rows.length, 'row')}. <span className="changed-key">Marked cells</span> were changed by a fix; point at one to see what the file said.
      </p>
      <div className="card rows-box" style={{ maxHeight: VIEW }} tabIndex={0} role="region" aria-label="Cleaned rows" onScroll={(e) => setTop(e.currentTarget.scrollTop)}>
        <table className="rows-table" aria-rowcount={order.length + 1}>
          <thead>
            <tr>
              <th scope="col" className="number">Line</th>
              {table.columns.map((c) => {
                const mine = sort?.source === c.source;
                return (
                  <th key={c.source} scope="col" className={c.type === 'number' ? 'number' : undefined} aria-sort={mine ? (sort.down ? 'descending' : 'ascending') : 'none'}>
                    <button type="button" onClick={() => click(c.source)}>
                      {c.name} <span aria-hidden="true">{mine ? (sort.down ? '↓' : '↑') : ''}</span>
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {first > 0 && <tr aria-hidden="true"><td colSpan={span} style={{ height: first * ROW, padding: 0 }} /></tr>}
            {order.slice(first, last).map((r, i) => {
              const source = table.sourceRows[r]!;
              return (
                <tr key={source} aria-rowindex={first + i + 2}>
                  <td className="number muted">{source + 2}</td>
                  {table.columns.map((c, at) => {
                    const cell = table.rows[r]![at]!;
                    const was = originalOf(raw.rows[source]![c.source]!, cell);
                    return (
                      <td key={c.source} className={`${c.type === 'number' ? 'number' : ''}${was === null ? '' : ' changed'}`} title={was === null ? undefined : `In the file: ${was}`}>
                        {cell === null ? <span className="muted">–</span> : formatCell(cell, c)}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
            {last < order.length && <tr aria-hidden="true"><td colSpan={span} style={{ height: (order.length - last) * ROW, padding: 0 }} /></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
