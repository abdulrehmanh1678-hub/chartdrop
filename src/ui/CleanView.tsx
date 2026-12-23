import { rulesFor, type CleanResult, type ColumnRecipe, type FixId, type MissingRule, type Recipe } from '../lib/clean';
import { countOf, formatPercent } from '../lib/format';
import { profileTable } from '../lib/stats';
import type { ColumnType, DateOrder, DecimalMark, RawTable } from '../lib/types';
import { Icon, Select } from './bits';
import { useMemo } from 'react';

const RULE_LABELS: Record<MissingRule, string> = {
  keep: 'Leave blank', drop: 'Remove the row', mean: 'Fill with the average', median: 'Fill with the median',
  mode: 'Fill with the most common', previous: 'Copy the value above', value: 'Fill with…',
};
export const TYPE_LABELS: Record<ColumnType, string> = { number: 'Number', date: 'Date', boolean: 'Yes / no', text: 'Text' };
const FIX_ACTIONS: Record<FixId, string> = {
  trim: 'Trim them', mergeVariants: 'Use the most common spelling', dropDuplicates: 'Keep the first of each', dropEmptyRows: 'Remove them',
  dropEmptyColumns: 'Remove them', tidyHeaders: 'Rename every header',
};

interface Props {
  raw: RawTable;
  result: CleanResult;
  recipe: Recipe;
  onRecipe: (recipe: Recipe) => void;
}

export function CleanView({ raw, result, recipe, onRecipe }: Props) {
  const fixes = result.findings.filter((f) => f.fix);
  const notes = result.findings.filter((f) => !f.fix && f.count > 0);
  const active = fixes.filter((f) => f.count > 0);
  const quiet = fixes.filter((f) => f.count === 0);
  const profiles = useMemo(() => profileTable(result.table), [result.table]);

  const setColumn = (source: number, patch: ColumnRecipe) => {
    const next = { ...recipe.columns[source], ...patch };
    for (const key of Object.keys(next) as (keyof ColumnRecipe)[]) if (next[key] === undefined || next[key] === false) delete next[key];
    onRecipe({ ...recipe, columns: { ...recipe.columns, [source]: next } });
  };

  return (
    <>
      <section aria-labelledby="fixes">
        <h2 id="fixes">Fixes</h2>
        <p className="muted">Turn one off and the table goes back to how the file had it.</p>
        <ul className="fixes">
          {active.map((f) => (
            <li key={f.key} className="card fix">
              <label className="switch">
                <input type="checkbox" role="switch" checked={f.applied} onChange={(e) => onRecipe({ ...recipe, options: { ...recipe.options, [f.fix!]: e.target.checked } })} />
                <span>
                  <strong>{f.title}</strong>
                  <span className="muted"> {countOf(f.count, f.unit)}</span>
                  <br />
                  <span className="small">{FIX_ACTIONS[f.fix!]}</span>
                </span>
              </label>
              {f.examples.length > 0 && <p className="muted small examples">{f.examples.join(', ')}</p>}
            </li>
          ))}
        </ul>
        {quiet.length > 0 && <p className="muted small">Also looked for and not found: {quiet.map((f) => f.title.toLowerCase()).join(', ')}.</p>}
      </section>

      {(notes.length > 0 || raw.warnings.length > 0) && (
        <section aria-labelledby="notes">
          <h2 id="notes">Worth a look</h2>
          <ul className="notes">
            {raw.warnings.map((w) => (
              <li key={w}>
                <Icon name="alert" /> <span>{w}</span>
              </li>
            ))}
            {notes.map((f) => (
              <li key={f.key}>
                <Icon name={f.key.startsWith('missing-') ? 'check' : 'alert'} />
                <span>
                  {f.title} {!/^(order|currency)-/.test(f.key) && <strong>({countOf(f.count, f.unit)})</strong>} {f.examples.length > 0 && <span className="muted small">{f.examples.join(', ')}</span>}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="columns-setup">
        <h2 id="columns-setup">Columns</h2>
        <div className="card scroll-box" tabIndex={0} role="region" aria-labelledby="columns-setup">
          <table className="setup-table">
            <thead>
              <tr>
                <th scope="col">Keep</th>
                <th scope="col">Name</th>
                <th scope="col">Type</th>
                <th scope="col">Missing</th>
                <th scope="col">When a value is missing</th>
              </tr>
            </thead>
            <tbody>
              {raw.headers.map((header, source) => {
                const at = result.table.columns.findIndex((c) => c.source === source);
                const column = result.table.columns[at];
                const own = recipe.columns[source] ?? {};
                const profile = profiles[at];
                if (!column || !profile) {
                  return (
                    <tr key={source} className="off">
                      <td>
                        <input type="checkbox" aria-label={`Keep ${header}`} checked={false} disabled={!own.drop} onChange={() => setColumn(source, { drop: undefined })} />
                      </td>
                      <td>{header}</td>
                      <td colSpan={3} className="muted">{own.drop ? 'Left out' : 'Empty, so it is left out'}</td>
                    </tr>
                  );
                }
                return (
                  <tr key={source}>
                    <td>
                      <input type="checkbox" aria-label={`Keep ${header}`} checked disabled={result.table.columns.length === 1} onChange={() => setColumn(source, { drop: true })} />
                    </td>
                    <td>
                      <input aria-label={`Name of ${header}`} value={own.name ?? column.name} onChange={(e) => setColumn(source, { name: e.target.value })} onBlur={(e) => !e.target.value.trim() && setColumn(source, { name: undefined })} />
                    </td>
                    <td>
                      <div className="row tight">
                        <Select hideLabel label={`Type of ${header}`} value={column.type} options={(Object.keys(TYPE_LABELS) as ColumnType[]).map((t) => ({ value: t, label: TYPE_LABELS[t] }))} onChange={(type) => setColumn(source, { type, missing: undefined, dateOrder: undefined, decimalMark: undefined })} />
                        {column.type === 'date' && (
                          <Select<DateOrder> hideLabel label={`Date order of ${header}`} value={column.dateOrder} options={[{ value: 'dmy', label: 'Day first' }, { value: 'mdy', label: 'Month first' }]} onChange={(dateOrder) => setColumn(source, { dateOrder })} />
                        )}
                        {column.type === 'number' && (
                          <Select<DecimalMark> hideLabel label={`Decimal mark of ${header}`} value={column.decimalMark} options={[{ value: '.', label: '1,234.5' }, { value: ',', label: '1.234,5' }]} onChange={(decimalMark) => setColumn(source, { decimalMark })} />
                        )}
                      </div>
                    </td>
                    <td className="number">{profile.missing ? `${profile.missing} (${formatPercent(profile.missing / profile.count)})` : '0'}</td>
                    <td>
                      <div className="row tight">
                        <Select hideLabel label={`Missing values in ${header}`} value={own.missing ?? 'keep'} options={rulesFor(column.type).map((r) => ({ value: r, label: RULE_LABELS[r] }))} onChange={(missing) => setColumn(source, { missing: missing === 'keep' ? undefined : missing })} />
                        {own.missing === 'value' && <input className="short" aria-label={`Fill ${header} with`} placeholder={column.type === 'date' ? '2025-01-31' : 'value'} value={own.fill ?? ''} onChange={(e) => setColumn(source, { fill: e.target.value })} />}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
