import { useMemo } from 'react';
import { formatCell, formatCount, formatNumber, formatPercent } from '../lib/format';
import { describeColumn } from '../lib/report';
import { profileTable, type Bin, type Profile } from '../lib/stats';
import type { Column, Table } from '../lib/types';
import { TYPE_LABELS } from './CleanView';

function MiniBars({ bins }: { bins: Bin[] }) {
  const top = Math.max(...bins.map((b) => b.count));
  const slot = 100 / bins.length;
  return (
    <svg className="mini" viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true">
      {bins.map((b, i) => (
        <rect key={i} x={i * slot + 0.4} width={Math.max(0.4, slot - 0.8)} y={32 - (b.count / top) * 32} height={(b.count / top) * 32} />
      ))}
    </svg>
  );
}

function Detail({ column, profile }: { column: Column; profile: Profile }) {
  const { detail } = profile;
  if (!detail) return <p className="muted">No values</p>;
  if (detail.kind === 'number' && column.role === 'measure') {
    const facts: [string, string][] = [
      ['Average', formatNumber(detail.mean, column)],
      ['Median', formatNumber(detail.median, column)],
      ['Lowest', formatNumber(detail.min, column)],
      ['Highest', formatNumber(detail.max, column)],
      ['Middle half', `${formatNumber(detail.q1, column)} to ${formatNumber(detail.q3, column)}`],
      ['Std. deviation', formatNumber(detail.sd, column)],
      ['Total', formatNumber(detail.sum, column)],
      ['Far from the rest', formatCount(detail.outliers)],
    ];
    return (
      <>
        <MiniBars bins={detail.bins} />
        <dl className="facts">
          {facts.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      </>
    );
  }
  if (detail.kind === 'category' && profile.distinct < profile.count - profile.missing) {
    const top = detail.top[0]!.count;
    return (
      <ol className="top-values">
        {detail.top.map((t) => (
          <li key={t.value}>
            <span className="bar" style={{ width: `${(t.count / top) * 100}%` }} />
            <span className="name">{t.value}</span>
            <span className="number">{formatCount(t.count)}</span>
          </li>
        ))}
        {profile.distinct > detail.top.length && <li className="muted small">and {formatCount(profile.distinct - detail.top.length)} more</li>}
      </ol>
    );
  }
  return (
    <>
      {detail.kind !== 'category' && <MiniBars bins={detail.bins} />}
      <p>{describeColumn(column, profile)}</p>
      {detail.kind === 'category' && <p className="muted small">For example {formatCell(detail.top[0]!.value, column)}</p>}
    </>
  );
}

export function ColumnsView({ table }: { table: Table }) {
  const profiles = useMemo(() => profileTable(table), [table]);
  return (
    <div className="profile-grid">
      {table.columns.map((column, i) => {
        const p = profiles[i]!;
        const share = p.count ? p.missing / p.count : 0;
        return (
          <article className="card profile" key={column.source} aria-label={column.name}>
            <header>
              <h3>{column.name}</h3>
              <span className="tag">{TYPE_LABELS[column.type]}</span>
            </header>
            <p className="muted small">
              {formatCount(p.distinct)} different, {p.missing ? `${formatCount(p.missing)} missing (${formatPercent(share)})` : 'none missing'}
            </p>
            <Detail column={column} profile={p} />
          </article>
        );
      })}
    </div>
  );
}
