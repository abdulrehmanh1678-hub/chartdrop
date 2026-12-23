import { useMemo, useState } from 'react';
import type { Filter } from '../lib/filter';
import { countOf, formatCell, formatCount } from '../lib/format';
import { countValues } from '../lib/stats';
import type { Column, Table } from '../lib/types';
import { isoDate, parseDate } from '../lib/values';
import { Icon, Popover } from './bits';

const LISTED = 200;

export function startFilter(column: Column, table: Table): Filter {
  if (column.type === 'number' && column.role === 'measure') return { column: column.source, kind: 'range', min: null, max: null };
  if (column.type === 'date') return { column: column.source, kind: 'range', min: null, max: null };
  const at = table.columns.indexOf(column);
  const names = countValues(table.rows.map((r) => r[at]!)).map((v) => v.value);
  return names.length > LISTED ? { column: column.source, kind: 'contains', text: '' } : { column: column.source, kind: 'in', values: names, blanks: true };
}

export function describeFilter(filter: Filter, table: Table): string {
  const column = table.columns.find((c) => c.source === filter.column);
  if (!column) return '';
  if (filter.kind === 'contains') return filter.text.trim() ? `${column.name} contains “${filter.text.trim()}”` : `${column.name}: any`;
  if (filter.kind === 'range') {
    const show = (n: number) => formatCell(n, column).split(',').slice(0, column.type === 'date' ? 1 : undefined).join(',');
    if (filter.min !== null && filter.max !== null) return `${column.name}: ${show(filter.min)} to ${show(filter.max)}`;
    if (filter.min !== null) return `${column.name} from ${show(filter.min)}`;
    if (filter.max !== null) return `${column.name} up to ${show(filter.max)}`;
    return `${column.name}: any`;
  }
  const at = table.columns.indexOf(column);
  const all = countValues(table.rows.map((r) => r[at]!)).length;
  if (filter.values.length >= all) return filter.blanks ? `${column.name}: any` : `${column.name}: not blank`;
  const names = [...filter.values, ...(filter.blanks && filter.values.length === 0 ? ['blank'] : [])];
  return `${column.name}: ${names.length === 0 ? 'none' : names.length <= 2 ? names.join(' or ') : countOf(names.length, 'value')}`;
}

const DAY = 86_400_000;

function RangeEditor({ filter, column, table, onChange }: { filter: Extract<Filter, { kind: 'range' }>; column: Column; table: Table; onChange: (f: Filter) => void }) {
  const at = table.columns.indexOf(column);
  const [low, high] = useMemo(() => {
    let min = Infinity;
    let max = -Infinity;
    for (const row of table.rows) {
      const v = row[at];
      if (typeof v !== 'number') continue;
      min = Math.min(min, v);
      max = Math.max(max, v);
    }
    return [min, max];
  }, [table, at]);
  const isDate = column.type === 'date';
  if (low > high) return <p>This column is empty.</p>;
  const show = (n: number | null) => (n === null ? '' : isDate ? isoDate(n).slice(0, 10) : String(n));
  const read = (text: string, end: boolean) => {
    if (text === '') return null;
    if (!isDate) return Number.isFinite(Number(text)) ? Number(text) : null;
    const day = parseDate(text);
    return day === null ? null : end ? day + DAY - 1 : day;
  };
  const input = (name: 'min' | 'max', label: string) => (
    <label className="field">
      <span className="field-label">{label}</span>
      <input
        type={isDate ? 'date' : 'number'}
        step="any"
        value={show(filter[name])}
        placeholder={isDate ? undefined : String(name === 'min' ? low : high)}
        onChange={(e) => onChange({ ...filter, [name]: read(e.target.value, name === 'max') })}
      />
    </label>
  );
  const lastDay = Math.floor(high / DAY) * DAY;
  const presets = [30, 90, 365].filter((days) => high - low > days * DAY);
  return (
    <>
      {isDate && presets.length > 0 && (
        <div className="menu">
          {presets.map((days) => {
            const min = lastDay - (days - 1) * DAY;
            return (
              <button key={days} type="button" aria-pressed={filter.min === min && filter.max === null} onClick={() => onChange({ ...filter, min, max: null })}>
                Last {days} days in the file
              </button>
            );
          })}
        </div>
      )}
      <div className="row">
        {input('min', 'From')}
        {input('max', 'To')}
      </div>
    </>
  );
}

function ValuesEditor({ filter, column, table, onChange }: { filter: Extract<Filter, { kind: 'in' }>; column: Column; table: Table; onChange: (f: Filter) => void }) {
  const at = table.columns.indexOf(column);
  const { values, blanks } = useMemo(() => {
    const cells = table.rows.map((r) => r[at]!);
    return { values: countValues(cells), blanks: cells.filter((c) => c === null).length };
  }, [table, at]);
  const chosen = new Set(filter.values);
  const toggle = (value: string) => {
    if (chosen.has(value)) chosen.delete(value);
    else chosen.add(value);
    onChange({ ...filter, values: [...chosen] });
  };
  return (
    <>
      <div className="row tight">
        <button type="button" className="link" onClick={() => onChange({ ...filter, values: values.map((v) => v.value), blanks: true })}>
          All
        </button>
        <button type="button" className="link" onClick={() => onChange({ ...filter, values: [], blanks: false })}>
          None
        </button>
      </div>
      <ul className="check-list">
        {values.map((v) => (
          <li key={v.value}>
            <label>
              <input type="checkbox" checked={chosen.has(v.value)} onChange={() => toggle(v.value)} /> <span>{v.value}</span> <small>{formatCount(v.count)}</small>
            </label>
          </li>
        ))}
        {blanks > 0 && (
          <li>
            <label>
              <input type="checkbox" checked={filter.blanks} onChange={() => onChange({ ...filter, blanks: !filter.blanks })} /> <span className="muted">Blank</span> <small>{formatCount(blanks)}</small>
            </label>
          </li>
        )}
      </ul>
    </>
  );
}

interface Props {
  table: Table;
  filters: Filter[];
  shown: number;
  onFilters: (filters: Filter[]) => void;
}

export function FilterBar({ table, filters, shown, onFilters }: Props) {
  const [added, setAdded] = useState<number | null>(null);
  const live = filters.filter((f) => table.columns.some((c) => c.source === f.column));
  const free = table.columns.filter((c) => !filters.some((f) => f.column === c.source));
  // Dates come first: it is the filter most people reach for.
  const choices = [...free.filter((c) => c.type === 'date'), ...free.filter((c) => c.type !== 'date')];
  const replace = (next: Filter) => onFilters(filters.map((f) => (f.column === next.column ? next : f)));
  return (
    <div className="filter-bar" role="group" aria-label="Filters">
      {live.map((filter) => {
        const column = table.columns.find((c) => c.source === filter.column)!;
        const text = describeFilter(filter, table);
        return (
          <span className="chip" key={filter.column}>
            <Popover label={text} className="chip-label" startOpen={filter.column === added} onClose={() => setAdded(null)}>
              {() => (
                <div className="filter-editor">
                  <p className="popover-title">{column.name}</p>
                  {filter.kind === 'range' && <RangeEditor filter={filter} column={column} table={table} onChange={replace} />}
                  {filter.kind === 'in' && <ValuesEditor filter={filter} column={column} table={table} onChange={replace} />}
                  {filter.kind === 'contains' && (
                    <label className="field">
                      <span className="field-label">Contains</span>
                      <input value={filter.text} onChange={(e) => replace({ ...filter, text: e.target.value })} />
                    </label>
                  )}
                </div>
              )}
            </Popover>
            <button type="button" className="chip-close" aria-label={`Remove filter on ${column.name}`} onClick={() => onFilters(filters.filter((f) => f !== filter))}>
              <Icon name="close" />
            </button>
          </span>
        );
      })}
      {choices.length > 0 && (
        <Popover label={<><Icon name="filter" /> Filter</>} className="button small">
          {(close) => (
            <div className="menu tall">
              {choices.map((c) => (
                <button key={c.source} type="button" onClick={() => { close(); setAdded(c.source); onFilters([...filters, startFilter(c, table)]); }}>
                  {c.name}
                </button>
              ))}
            </div>
          )}
        </Popover>
      )}
      {live.length > 0 && (
        <>
          <button type="button" className="link" onClick={() => onFilters([])}>
            Clear all
          </button>
          <span className="muted small" role="status">
            {formatCount(shown)} of {countOf(table.rows.length, 'row')}
          </span>
        </>
      )}
    </div>
  );
}
