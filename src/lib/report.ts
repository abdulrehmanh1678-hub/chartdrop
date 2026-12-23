import type { CleanResult } from './clean';
import { countOf, formatCell, formatDate, formatNumber, formatPercent } from './format';
import { escapeXml as esc } from './scene';
import { profileTable, type Profile } from './stats';
import type { Column, Table } from './types';
import { cellText, isoDate } from './values';
import { toCsv } from './csv';

export const tableToCsv = (table: Table, delimiter = ',') =>
  toCsv(table.columns.map((c) => c.name), table.rows.map((row) => row.map((cell, c) => cellText(cell, table.columns[c]!))), delimiter);

export function tableToJson(table: Table): string {
  const rows = table.rows.map((row) => Object.fromEntries(row.map((cell, c) => [table.columns[c]!.name, typeof cell === 'number' && table.columns[c]!.type === 'date' ? isoDate(cell) : cell])));
  return JSON.stringify(rows, null, 2) + '\n';
}

/** One line on what a column holds, used on the profile cards and in the report. */
export function describeColumn(column: Column, profile: Profile): string {
  const { detail } = profile;
  if (!detail) return 'No values';
  if (detail.kind === 'date') return detail.min === detail.max ? formatDate(detail.min) : `${formatDate(detail.min)} to ${formatDate(detail.max)}`;
  if (detail.kind === 'number') {
    if (column.role !== 'measure') return `${formatCell(detail.min, column)} to ${formatCell(detail.max, column)}`;
    return `${formatNumber(detail.min, column)} to ${formatNumber(detail.max, column)}, median ${formatNumber(detail.median, column)}`;
  }
  if (profile.distinct === profile.count - profile.missing && profile.distinct > 5) return 'Every value is different';
  return detail.top.slice(0, 3).map((t) => `${t.value} (${t.count.toLocaleString('en-US')})`).join(', ');
}

export interface ReportInput {
  fileName: string;
  result: CleanResult;
  filterNotes: string[];
  shownRows: number;
  charts: { title: string; svg: string }[];
}

/** A single HTML file for a client: what was wrong, what was done, what each column holds, and the charts. */
export function buildReport({ fileName, result, filterNotes, shownRows, charts }: ReportInput): string {
  const { table, findings, rawRows } = result;
  const profiles = profileTable(table);
  const done = findings.filter((f) => f.applied && f.count > 0);
  const open = findings.filter((f) => !f.applied && f.count > 0 && f.key !== 'tidyHeaders');
  const list = (items: typeof findings) =>
    `<ul>${items.map((f) => `<li><strong>${esc(f.title)}</strong>: ${countOf(f.count, f.key.startsWith('currency') ? 'currency' : f.unit, f.key.startsWith('currency') ? 'currencies' : undefined)}${f.examples.length ? `<br><small>${esc(f.examples.join(', '))}</small>` : ''}</li>`).join('')}</ul>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>Data report: ${esc(fileName)}</title>
<style>
body{font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;color:#191919;max-width:900px;margin:0 auto;padding:40px 20px}
h1{font-size:28px;margin:0 0 4px}h2{font-size:20px;margin:40px 0 12px}small,.muted{color:#666}
table{border-collapse:collapse;width:100%;font-size:14px}th,td{text-align:left;padding:8px 12px 8px 0;border-bottom:1px solid #e7e7e7;vertical-align:top}
td.n{font-variant-numeric:tabular-nums;white-space:nowrap}li{margin:6px 0}figure{margin:0 0 24px;break-inside:avoid}figure svg{max-width:100%;height:auto;border:1px solid #e7e7e7;border-radius:8px}
</style>
</head>
<body>
<h1>Data report</h1>
<p class="muted">${esc(fileName)}</p>
<p>The file had ${countOf(rawRows, 'row')}. After cleaning, ${countOf(table.rows.length, 'row')} and ${countOf(table.columns.length, 'column')} are left.</p>
<h2>What was fixed</h2>
${done.length ? list(done) : '<p>Nothing needed fixing.</p>'}
${open.length ? `<h2>Worth checking</h2>${list(open)}` : ''}
<h2>Columns</h2>
<table><thead><tr><th>Column</th><th>Type</th><th>Missing</th><th>Different values</th><th>What it holds</th></tr></thead><tbody>
${table.columns.map((c, i) => { const p = profiles[i]!; return `<tr><td>${esc(c.name)}</td><td>${c.type}</td><td class="n">${p.missing ? `${p.missing.toLocaleString('en-US')} (${esc(formatPercent(p.missing / p.count))})` : '0'}</td><td class="n">${p.distinct.toLocaleString('en-US')}</td><td>${esc(describeColumn(c, p))}</td></tr>`; }).join('\n')}
</tbody></table>
${charts.length ? `<h2>Charts</h2>${filterNotes.length ? `<p class="muted">Charts cover ${countOf(shownRows, 'row')} where ${esc(filterNotes.join(' and '))}.</p>` : ''}${charts.map((c) => `<figure>${c.svg}</figure>`).join('\n')}` : ''}
</body>
</html>
`;
}
