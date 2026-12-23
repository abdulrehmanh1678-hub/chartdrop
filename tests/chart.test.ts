import { describe, expect, test } from 'vitest';
import { chartData, chartTitle, MAX_BARS, newChart, seriesKeys, suggestCharts, valueLabel, type BarData, type LineData, type ScatterData } from '../src/lib/chart';
import { clean, defaultRecipe } from '../src/lib/clean';
import { parseCsv } from '../src/lib/csv';
import { buildReport } from '../src/lib/report';
import { buildScene, clip, defaultHeight, niceTicks, pickTarget, sceneToSvg, type Scene } from '../src/lib/scene';
import { DARK, inkOn, LIGHT } from '../src/lib/theme';
import { applyFilters } from '../src/lib/filter';
import { table } from './helpers';

const utc = (m: number, d = 1) => Date.UTC(2025, m - 1, d);
const sales = table({
  date: [utc(1, 3), utc(1, 20), utc(2, 2), utc(4, 9), utc(4, 10), null],
  city: ['Oslo', 'Rome', 'Rome', 'Oslo', null, 'Rome'],
  kind: ['a', 'b', 'a', 'a', 'b', 'b'],
  amount: [10, 5, 7, 20, 1, null],
  weight: [1, 2, 3, 4, 5, 6],
});

describe('bars', () => {
  test('group, total and rank', () => {
    const d = chartData(newChart({ kind: 'bar', x: 1, y: 3, agg: 'sum' }), sales, sales) as BarData;
    expect(d.categories).toEqual(['Oslo', 'Rome', '(blank)']);
    expect(d.series[0]!.values).toEqual([30, 12, 1]);
  });
  test('averages skip gaps', () => {
    const d = chartData(newChart({ kind: 'bar', x: 1, y: 3, agg: 'mean' }), sales, sales) as BarData;
    expect(d.categories.map((c, i) => [c, d.series[0]!.values[i]])).toEqual([['Oslo', 15], ['Rome', 6], ['(blank)', 1]]);
  });
  test('gather the tail into others without losing any of the total', () => {
    const many = table({ city: Array.from({ length: 50 }, (_, i) => `c${i % 20}`), n: Array.from({ length: 50 }, (_, i) => i) });
    const d = chartData(newChart({ kind: 'bar', x: 0, y: 1, agg: 'sum' }), many, many) as BarData;
    expect(d.categories).toHaveLength(MAX_BARS);
    expect(d.categories.at(-1)).toBe('9 others');
    expect(d.series[0]!.values.reduce((a, b) => a! + b!, 0)).toBe(1225);
    // Averages of averages would be wrong, so those are cut and the cut is named.
    expect(chartData(newChart({ kind: 'bar', x: 0, y: 1, agg: 'mean' }), many, many)).toMatchObject({ note: 'Top 12 of 20' });
  });
  test('a split adds up to the whole', () => {
    const d = chartData(newChart({ kind: 'bar', x: 1, y: 3, agg: 'sum', split: 2 }), sales, sales) as BarData;
    expect(d.series.map((s) => [s.key.name, s.values])).toEqual([['a', [30, 7, null]], ['b', [null, 5, 1]]]);
  });
});

describe('lines', () => {
  test('a month without rows is zero for a total and a gap for an average', () => {
    const line = (agg: 'sum' | 'mean' | 'count') => (chartData(newChart({ kind: 'line', x: 0, y: 3, agg, bucket: 'month' }), sales, sales) as LineData).series[0]!.values;
    expect(line('sum')).toEqual([15, 7, 0, 21]);
    expect(line('mean')).toEqual([7.5, 7, null, 10.5]);
    expect(line('count')).toEqual([2, 1, 0, 2]);
  });
});

test('filters never repaint a series', () => {
  const only = applyFilters(sales, [{ column: 2, kind: 'in', values: ['a'], blanks: false }]);
  const d = chartData(newChart({ kind: 'line', x: 0, split: 2 }), only, sales) as LineData;
  expect(seriesKeys(sales, 2, 8)).toEqual([{ name: 'a', slot: 0 }, { name: 'b', slot: 1 }]);
  expect(d.series.map((s) => s.key)).toEqual([{ name: 'a', slot: 0 }]);
  const justB = applyFilters(sales, [{ column: 2, kind: 'in', values: ['b'], blanks: false }]);
  expect((chartData(newChart({ kind: 'line', x: 0, split: 2 }), justB, sales) as LineData).series.map((s) => s.key)).toEqual([{ name: 'b', slot: 1 }]);
});

test('series past the limit share one grey "Other"', () => {
  const wide = table({ s: Array.from({ length: 60 }, (_, i) => `s${i % 12}`), n: Array.from({ length: 60 }, (_, i) => i), m: Array.from({ length: 60 }, (_, i) => i * 2) });
  const keys = seriesKeys(wide, 0, 8);
  expect(keys).toHaveLength(8);
  expect(keys.at(-1)).toEqual({ name: 'Other', slot: -1 });
  const d = chartData(newChart({ kind: 'scatter', x: 1, y: 2, split: 0 }), wide, wide) as ScatterData;
  expect(d.groups.map((g) => g.points.length)).toEqual([5, 5, 5, 45]);
});

test('says plainly why a chart cannot be drawn', () => {
  const message = (patch: Parameters<typeof newChart>[0], t = sales) => {
    const d = chartData(newChart(patch), t, sales);
    return d.kind === 'error' ? d.message : 'drawn';
  };
  expect(message({ kind: 'bar' })).toMatch(/Pick a column/);
  expect(message({ kind: 'bar', x: 77 })).toMatch(/Pick a column/);
  expect(message({ kind: 'line', x: 1 })).toMatch(/needs a date column/);
  expect(message({ kind: 'histogram', x: 1 })).toMatch(/not a number column/);
  expect(message({ kind: 'scatter', x: 3, y: 1 })).toMatch(/two number columns/);
  expect(message({ kind: 'bar', x: 1 }, { ...sales, rows: [], sourceRows: [] })).toMatch(/No rows match/);
  expect(message({ kind: 'correlation' }, table({ a: [1], b: ['x'] }))).toMatch(/at least two/);
});

test('suggests a board that fits the table', () => {
  const kinds = suggestCharts(sales).map((c) => c.kind);
  expect(kinds[0]).toBe('line');
  expect(kinds).toContain('scatter');
  for (const spec of suggestCharts(sales)) expect(chartData(spec, sales, sales).kind).toBe(spec.kind);
  expect(suggestCharts(table({ note: ['only', 'words', 'here'] })).length).toBeLessThanOrEqual(1);
});

test('titles say what is drawn', () => {
  expect(chartTitle(newChart({ kind: 'bar', x: 1, y: 3, agg: 'sum', split: 2 }), sales)).toBe('Total amount by city and kind');
  expect(chartTitle(newChart({ kind: 'bar', x: 1, y: 3, agg: 'mean', split: 2 }), sales)).toBe('Average amount by city');
  expect(chartTitle(newChart({ kind: 'line', x: 0 }), sales, 'month')).toBe('Rows by month');
});

/** Everything drawn has to sit inside the picture, whatever the size. */
function outside(scene: Scene): string[] {
  const bad: string[] = [];
  const check = (what: string, x: number, y: number) => {
    if (!(x >= -0.5 && x <= scene.width + 0.5 && y >= -0.5 && y <= scene.height + 0.5)) bad.push(`${what} at ${x},${y}`);
  };
  for (const { tag, attrs, text } of [...scene.shapes, ...scene.targets.flatMap((t) => t.highlight)]) {
    const n = (k: string) => Number(attrs[k]);
    if (tag === 'rect') {
      check('rect', n('x'), n('y'));
      check('rect', n('x') + n('width'), n('y') + n('height'));
    } else if (tag === 'line') {
      check('line', n('x1'), n('y1'));
      check('line', n('x2'), n('y2'));
    } else if (tag === 'circle') check('circle', n('cx'), n('cy'));
    else if (tag === 'text') check(`text ${text}`, n('x'), n('y'));
    else if (/NaN|Infinity/.test(String(attrs['d']))) bad.push(`path ${attrs['d']}`);
  }
  return bad;
}

const awkward = {
  plain: sales,
  negative: table({ date: [utc(1), utc(2), utc(3)], city: ['x', 'y', 'z'], kind: ['a', 'b', 'a'], amount: [-5, 3, -9], weight: [1, 2, 4] }),
  flat: table({ date: [utc(1), utc(1), utc(1)], city: ['x', 'x', 'x'], kind: ['a', 'a', 'a'], amount: [4, 4, 4], weight: [0, 0, 0] }),
  tiny: table({ date: [utc(1), utc(2), utc(5)], city: ['x', 'y', 'z'], kind: ['a', 'b', 'c'], amount: [0.0001, 0.0002, 0.00015], weight: [1e9, 2e9, 5e9] }),
  long: table({ date: [utc(1), utc(2), utc(3)], city: ['A very long name that goes on and on and on', 'b', 'c'], kind: ['a', 'b', 'c'], amount: [1, 2, 3], weight: [3, 2, 9] }),
};
const specs = [
  newChart({ kind: 'bar', x: 1, y: 3, agg: 'sum' }), newChart({ kind: 'bar', x: 1, y: 3, agg: 'sum', split: 2 }), newChart({ kind: 'bar', x: 1, y: 3, agg: 'mean' }),
  newChart({ kind: 'line', x: 0, y: 3, agg: 'mean' }), newChart({ kind: 'line', x: 0, y: 4, agg: 'sum', split: 2 }),
  newChart({ kind: 'histogram', x: 3 }), newChart({ kind: 'scatter', x: 4, y: 3, split: 2 }), newChart({ kind: 'correlation' }),
];

describe.each(Object.entries(awkward))('scenes for %s data', (_, t) => {
  test.each(specs)('$kind $agg', (spec) => {
    const data = chartData(spec, t, t);
    if (data.kind === 'error') throw new Error(data.message);
    for (const width of [320, 1100]) {
      const scene = buildScene(data, valueLabel(spec, t), width, defaultHeight(data), LIGHT);
      expect(outside(scene)).toEqual([]);
      expect(scene.targets.length).toBeGreaterThan(0);
      expect(scene.table.rows.length).toBeGreaterThan(0);
      expect(JSON.stringify(scene)).not.toMatch(/NaN|Infinity|undefined/);
    }
  });
});

test('bar lengths are true to the values', () => {
  const spec = newChart({ kind: 'bar', x: 1, y: 3, agg: 'sum' });
  const data = chartData(spec, sales, sales) as BarData;
  const scene = buildScene(data, 'x', 600, 200, LIGHT);
  const lengths = scene.shapes.filter((s) => s.tag === 'path').map((s) => {
    const xs = [...String(s.attrs['d']).matchAll(/(?:M|0 0 1 )([\d.]+)/g)].map((m) => Number(m[1]));
    return Math.max(...xs) - Math.min(...xs);
  });
  expect(lengths[0]! / lengths[1]!).toBeCloseTo(30 / 12, 1);
});

test('the pointer finds the right mark', () => {
  const data = chartData(newChart({ kind: 'scatter', x: 4, y: 3 }), sales, sales) as ScatterData;
  const scene = buildScene(data, '', 500, 260, LIGHT);
  const third = scene.targets[2]!;
  expect(pickTarget(scene, third.x + 5, third.y - 4)).toBe(2);
  expect(pickTarget({ ...scene, targets: [third] }, third.x + 200, third.y)).toBe(-1);
});

test('ticks cover the data on round numbers', () => {
  expect(niceTicks(0, 97, 4)).toEqual([0, 25, 50, 75, 100]);
  expect(niceTicks(-3, 8, 4)).toEqual([-5, 0, 5, 10]);
  expect(niceTicks(5, 5, 4)[0]).toBeLessThanOrEqual(5);
});

test('text on a filled cell always reads', () => {
  expect([inkOn('#f2a600'), inkOn('#efefef'), inkOn('#191919')]).toEqual(['#0b0b0b', '#0b0b0b', '#ffffff']);
  const lum = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i]!, 0);
  for (const theme of [LIGHT, DARK]) {
    for (const fill of [...theme.positive, ...theme.negative]) {
      const [a, b] = [lum(fill), lum(inkOn(fill))].sort((x, y) => y - x);
      expect((a! + 0.05) / (b! + 0.05)).toBeGreaterThanOrEqual(4.5);
    }
  }
});

describe('exports', () => {
  const nasty = clean(parseCsv('"<img src=x onerror=alert(1)>",n\n"<script>alert(1)</script>",1\n"a&b ""c""",2\nz,3\nz,4'), defaultRecipe());

  test('an SVG is well formed and escapes what the file said', () => {
    const spec = newChart({ kind: 'bar', x: 0, y: 1, agg: 'sum' });
    const data = chartData(spec, nasty.table, nasty.table) as BarData;
    const svg = sceneToSvg(buildScene(data, 'n', 600, 200, LIGHT), LIGHT, chartTitle(spec, nasty.table), 'note & more');
    expect(svg).not.toMatch(/<script|<img/);
    expect(svg).toContain('&#60;script');
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="640"/);
    expect((svg.match(/<(\w+)/g) ?? []).length).toBe((svg.match(/\/>|<\/\w+>/g) ?? []).length);
  });

  test('the report lists fixes and columns and escapes everything', () => {
    const html = buildReport({ fileName: '<b>x</b>.csv', result: nasty, filterNotes: ['n from 2'], shownRows: 3, charts: [{ title: 't', svg: '<svg></svg>' }] });
    expect(html).not.toMatch(/<b>x|<img|<script/);
    expect(html).toContain('Charts cover 3 rows where n from 2.');
    expect(html).toContain('Nothing needed fixing.');
    expect(html).toContain("default-src 'none'");
  });

  test('long titles are cut to fit', () => expect(clip('a'.repeat(500), 100)).toMatch(/^a+…$/));
});
