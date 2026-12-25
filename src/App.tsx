import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import sample from './samples/roastery-orders.csv?raw';
import { chartData, chartTitle, suggestCharts, valueLabel, type ChartSpec } from './lib/chart';
import { clean, defaultRecipe, recipeFromJson, recipeToJson, type CleanResult, type Recipe } from './lib/clean';
import { parseCsv } from './lib/csv';
import { download, fileSlug } from './lib/download';
import { applyFilters, type Filter } from './lib/filter';
import { countOf } from './lib/format';
import { loadFile } from './lib/load';
import { buildReport, tableToCsv, tableToJson } from './lib/report';
import { buildScene, defaultHeight, sceneToSvg } from './lib/scene';
import { DARK, LIGHT } from './lib/theme';
import type { RawTable } from './lib/types';
import { Icon, Popover } from './ui/bits';
import { ChartsView } from './ui/ChartsView';
import { CleanView } from './ui/CleanView';
import { ColumnsView } from './ui/ColumnsView';
import { describeFilter, FilterBar } from './ui/FilterBar';
import { Landing } from './ui/Landing';
import { RowsView } from './ui/RowsView';

const TABS = [
  ['charts', 'Charts'],
  ['clean', 'Clean'],
  ['columns', 'Columns'],
  ['rows', 'Rows'],
] as const;
type Tab = (typeof TABS)[number][0];

const THEME_KEY = 'chartdrop-theme';

function useTheme() {
  const [dark, setDark] = useState(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(THEME_KEY);
    } catch {
      // Storage can be blocked. The system setting still works.
    }
    return saved ? saved === 'dark' : (globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false);
  });
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  }, [dark]);
  const toggle = () => {
    setDark(!dark);
    try {
      localStorage.setItem(THEME_KEY, dark ? 'light' : 'dark');
    } catch {
      // The choice then lasts until the tab is closed.
    }
  };
  return [dark, toggle] as const;
}

/** A sentence on what cleaning did, for the strip above the charts. */
export function fixSummary({ findings }: CleanResult): string {
  const phrases: Record<string, (n: number) => string> = {
    dropDuplicates: (n) => `removed ${countOf(n, 'duplicate row')}`,
    mergeVariants: (n) => `matched ${countOf(n, 'spelling')}`,
    trim: (n) => `trimmed ${countOf(n, 'cell')}`,
    dropEmptyRows: (n) => `dropped ${countOf(n, 'empty row')}`,
    dropEmptyColumns: (n) => `dropped ${countOf(n, 'empty column')}`,
  };
  const parts = findings.filter((f) => f.applied && f.count > 0 && phrases[f.key]).map((f) => phrases[f.key]!(f.count));
  const invalid = findings.filter((f) => f.key.startsWith('invalid-')).reduce((n, f) => n + f.count, 0);
  if (invalid) parts.push(`blanked ${countOf(invalid, 'value')} that did not fit ${invalid === 1 ? 'its' : 'their'} column`);
  if (parts.length === 0) return 'Nothing in this file needed fixing.';
  const text = parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
  return `Cleaning ${text}.`;
}

interface Workspace {
  name: string;
  raw: RawTable;
  recipe: Recipe;
  filters: Filter[];
  charts: ChartSpec[];
}

export function App() {
  const [dark, toggleTheme] = useTheme();
  const [work, setWork] = useState<Workspace | null>(null);
  const [tab, setTab] = useState<Tab>('charts');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const recipeInput = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const theme = dark ? DARK : LIGHT;

  const raw = work?.raw;
  const recipe = useDeferredValue(work?.recipe);
  const result = useMemo(() => (raw && recipe ? clean(raw, recipe) : null), [raw, recipe]);
  const filters = work?.filters;
  const shown = useMemo(() => (result && filters ? applyFilters(result.table, filters) : null), [result, filters]);

  // A newly opened file takes the focus to its name, so that a screen reader says it. The heading appears a render or
  // two after the file has been read, because the clean-up is worked out in between.
  const ready = Boolean(result && shown);
  useEffect(() => {
    if (ready) heading.current?.focus();
  }, [raw, ready]);

  const open = async (name: string, read: () => RawTable | Promise<RawTable>) => {
    setBusy(true);
    setError(null);
    try {
      const table = await read();
      const start = defaultRecipe();
      setWork({ name, raw: table, recipe: start, filters: [], charts: suggestCharts(clean(table, start).table) });
      setTab('charts');
      setMessage(null);
    } catch (e) {
      setWork(null);
      setError(e instanceof Error ? e.message : 'This file could not be read.');
    } finally {
      setBusy(false);
    }
  };
  const openFile = (file: File) => void open(file.name, () => loadFile(file));
  const patch = (next: Partial<Workspace>) => setWork((w) => w && { ...w, ...next });

  // A file dropped anywhere opens, and a near miss never makes the browser leave the page.
  const latestOpen = useRef(openFile);
  useEffect(() => {
    latestOpen.current = openFile;
  });
  useEffect(() => {
    const over = (e: DragEvent) => e.preventDefault();
    const drop = (e: DragEvent) => {
      if (e.defaultPrevented) return;
      e.preventDefault();
      const file = e.dataTransfer?.files[0];
      if (file) latestOpen.current(file);
    };
    addEventListener('dragover', over);
    addEventListener('drop', drop);
    return () => {
      removeEventListener('dragover', over);
      removeEventListener('drop', drop);
    };
  }, []);

  const topbar = (actions?: React.ReactNode) => (
    <header className="topbar">
      <button type="button" className="logo" onClick={() => { setWork(null); setError(null); }} aria-label="ChartDrop, start over">
        <svg viewBox="0 0 32 32" width="26" height="26" aria-hidden="true">
          <path d="M16 2.5C20.5 8.5 27 14 27 20a11 11 0 0 1-22 0C5 14 11.5 8.5 16 2.5Z" fill="var(--accent)" />
          <path d="M11.5 24v-4M16 24v-9M20.5 24v-6.5" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
        </svg>
        ChartDrop
      </button>
      {actions}
      <button type="button" className="icon-button" onClick={toggleTheme} aria-label={dark ? 'Use light colours' : 'Use dark colours'} title={dark ? 'Use light colours' : 'Use dark colours'}>
        <Icon name={dark ? 'sun' : 'moon'} />
      </button>
    </header>
  );

  if (!work || !result || !shown) {
    return (
      <>
        {topbar(<span className="spacer" />)}
        <Landing busy={busy} error={error} onFile={openFile} onText={(text) => void open('pasted-data.csv', () => parseCsv(text))} onSample={() => void open('roastery-orders.csv', () => parseCsv(sample))} />
      </>
    );
  }

  const { table } = result;
  const base = fileSlug(work.name.replace(/\.[^.]+$/, ''));
  const filtered = shown !== table;
  const report = () => {
    const charts = work.charts.flatMap((spec) => {
      const data = chartData(spec, shown, table);
      if (data.kind === 'error') return [];
      const scene = buildScene(data, valueLabel(spec, table), 820, defaultHeight(data), LIGHT);
      return [{ title: chartTitle(spec, table), svg: sceneToSvg(scene, LIGHT, chartTitle(spec, table, data.kind === 'line' ? data.bucket : undefined), data.note) }];
    });
    const notes = filtered ? work.filters.map((f) => describeFilter(f, table)).filter((t) => t && !t.endsWith(': any')) : [];
    download(`${base}-report.html`, buildReport({ fileName: work.name, result, filterNotes: notes, shownRows: shown.rows.length, charts }), 'text/html');
  };
  const loadRecipe = async (file: File) => {
    try {
      const { recipe: next, unmatched } = recipeFromJson(await file.text(), work.raw.headers);
      patch({ recipe: next });
      setMessage(unmatched.length ? `Recipe loaded. This file has no column called ${unmatched.map((u) => `“${u}”`).join(', ')}, so that part was skipped.` : 'Recipe loaded.');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'This recipe could not be read.');
    }
  };

  return (
    <>
      {topbar(
        <>
          <div className="file-name">
            <h1 ref={heading} tabIndex={-1}>{work.name}</h1>
            <span className="muted small">{countOf(table.rows.length, 'row')}, {countOf(table.columns.length, 'column')}</span>
          </div>
          <button type="button" className="button quiet" onClick={() => setWork(null)}>New file</button>
          <Popover label={<><Icon name="download" /> Export</>} className="button primary" align="end">
            {(close) => (
              <div className="menu">
                {filtered && <button type="button" onClick={() => { download(`${base}-filtered.csv`, tableToCsv(shown), 'text/csv'); close(); }}>Filtered rows, CSV</button>}
                <button type="button" onClick={() => { download(`${base}-clean.csv`, tableToCsv(table), 'text/csv'); close(); }}>All clean rows, CSV</button>
                <button type="button" onClick={() => { download(`${base}-clean.json`, tableToJson(table), 'application/json'); close(); }}>All clean rows, JSON</button>
                <button type="button" onClick={() => { report(); close(); }}>Report with charts, HTML</button>
                <hr />
                <button type="button" onClick={() => { download(`${base}-recipe.json`, recipeToJson(work.recipe, work.raw.headers), 'application/json'); close(); }}>Save cleaning recipe</button>
                <button type="button" onClick={() => { recipeInput.current?.click(); close(); }}>Load cleaning recipe</button>
              </div>
            )}
          </Popover>
        </>,
      )}
      <input ref={recipeInput} type="file" className="sr-only" tabIndex={-1} aria-label="Recipe file" accept=".json,application/json" onChange={(e) => { const file = e.target.files?.[0]; if (file) void loadRecipe(file); e.target.value = ''; }} />

      <main className="workspace">
        <div
          className="tabs"
          role="tablist"
          aria-label="Views"
          onKeyDown={(e) => {
            const at = TABS.findIndex(([id]) => id === tab);
            const next = e.key === 'ArrowRight' ? at + 1 : e.key === 'ArrowLeft' ? at - 1 : null;
            if (next === null) return;
            const [id] = TABS[(next + TABS.length) % TABS.length]!;
            setTab(id);
            document.getElementById(`tab-${id}`)?.focus();
          }}
        >
          {TABS.map(([id, label]) => (
            <button key={id} id={`tab-${id}`} type="button" role="tab" aria-selected={tab === id} aria-controls="panel" tabIndex={tab === id ? 0 : -1} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </div>
        {message && (
          <p className="banner" role="status">
            {message} <button type="button" className="link" onClick={() => setMessage(null)}>Dismiss</button>
          </p>
        )}
        <div id="panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className="panel">
          {tab === 'charts' && (
            <p className="banner">
              {fixSummary(result)} <button type="button" className="link" onClick={() => setTab('clean')}>Review</button>
            </p>
          )}
          {(tab === 'charts' || tab === 'rows') && <FilterBar table={table} filters={work.filters} shown={shown.rows.length} onFilters={(next) => patch({ filters: next })} />}
          {tab === 'charts' && <ChartsView table={shown} whole={table} charts={work.charts} theme={theme} onCharts={(charts) => patch({ charts })} />}
          {tab === 'clean' && <CleanView raw={work.raw} result={result} recipe={work.recipe} onRecipe={(next) => patch({ recipe: next })} />}
          {tab === 'columns' && <ColumnsView table={table} />}
          {tab === 'rows' && <RowsView table={shown} raw={work.raw} />}
        </div>
      </main>
    </>
  );
}
