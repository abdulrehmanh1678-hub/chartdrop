import { useState } from 'react';
import { aggregate, defaultAggregate, measureLabel, newChart, rankMeasures, suggestCharts, type ChartSpec } from '../lib/chart';
import { formatCount, formatDate, formatShort } from '../lib/format';
import type { ChartTheme } from '../lib/theme';
import type { Table } from '../lib/types';
import { Icon } from './bits';
import { ChartCard } from './ChartCard';

export function Tiles({ table, whole }: { table: Table; whole: Table }) {
  const tiles = [{ label: 'Rows', value: formatCount(table.rows.length), hint: table === whole ? '' : `of ${formatCount(whole.rows.length)}` }];
  for (const column of rankMeasures(whole).slice(0, 3)) {
    const at = whole.columns.indexOf(column);
    const agg = defaultAggregate(column);
    const value = aggregate(table.rows.map((r) => r[at]).filter((v): v is number => typeof v === 'number'), agg);
    tiles.push({ label: measureLabel(column, agg), value: value === null ? '–' : formatShort(value, column), hint: '' });
  }
  const time = whole.columns.findIndex((c) => c.role === 'time');
  if (time >= 0) {
    let min = Infinity;
    let max = -Infinity;
    for (const row of table.rows) {
      const t = row[time];
      if (typeof t !== 'number') continue;
      min = Math.min(min, t);
      max = Math.max(max, t);
    }
    if (min <= max) tiles.push({ label: 'Latest date', value: formatDate(max).split(',')[0]!, hint: `from ${formatDate(min).split(',')[0]}` });
  }
  return (
    <dl className="tiles">
      {tiles.map((t) => (
        <div key={t.label} className="tile">
          <dt>{t.label}</dt>
          <dd>
            {t.value} {t.hint && <small>{t.hint}</small>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

interface Props {
  table: Table;
  whole: Table;
  charts: ChartSpec[];
  theme: ChartTheme;
  onCharts: (charts: ChartSpec[]) => void;
}

export function ChartsView({ table, whole, charts, theme, onCharts }: Props) {
  const [added, setAdded] = useState<string | null>(null);
  const add = () => {
    const x = whole.columns.find((c) => c.role === 'dimension') ?? whole.columns[0];
    const chart = newChart({ kind: 'bar', x: x?.source ?? null });
    setAdded(chart.id);
    onCharts([...charts, chart]);
  };
  return (
    <>
      <Tiles table={table} whole={whole} />
      <div className="board">
        {charts.map((spec, i) => (
          <ChartCard
            key={spec.id}
            spec={spec}
            table={table}
            whole={whole}
            theme={theme}
            wide={i === 0 && spec.kind === 'line'}
            startEditing={spec.id === added}
            onChange={(next) => onCharts(charts.map((c) => (c.id === next.id ? next : c)))}
            onRemove={() => onCharts(charts.filter((c) => c.id !== spec.id))}
          />
        ))}
      </div>
      <div className="row">
        <button type="button" className="button" onClick={add}>
          <Icon name="plus" /> Add a chart
        </button>
        {charts.length === 0 && (
          <button type="button" className="button" onClick={() => onCharts(suggestCharts(whole))}>
            Suggest charts
          </button>
        )}
      </div>
    </>
  );
}
