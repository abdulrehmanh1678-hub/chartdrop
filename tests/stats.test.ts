import { describe, expect, test } from 'vitest';
import { applyFilters, type Filter } from '../src/lib/filter';
import { axisFormatter, formatDate, formatNumber, formatPercent, formatShort, labelFormatter } from '../src/lib/format';
import { correlation, histogram, niceStep, numberStats, quantile } from '../src/lib/stats';
import { autoBucket, bucketLabel, bucketStart, nextBucket, timeTicks } from '../src/lib/time';
import { table } from './helpers';

const utc = (y: number, m: number, d = 1) => Date.UTC(y, m - 1, d);

describe('statistics', () => {
  test('match values worked out by hand', () => {
    const s = numberStats([2, 4, 4, 4, 5, 5, 7, 9])!;
    expect(s).toMatchObject({ sum: 40, mean: 5, median: 4.5, min: 2, max: 9, q1: 4, q3: 5.5 });
    expect(s.sd).toBeCloseTo(Math.sqrt(32 / 7), 12);
    expect(s.outliers).toBe(1);
    expect(numberStats([])).toBeNull();
    expect(numberStats([3])).toMatchObject({ sd: 0, median: 3, outliers: 0 });
  });
  test('stay accurate for large values that sit close together', () => {
    expect(numberStats([1e9 + 4, 1e9 + 7, 1e9 + 13, 1e9 + 16])!.sd ** 2).toBeCloseTo(30, 6);
  });
  test('quantiles interpolate', () => {
    expect([0, 0.25, 0.5, 1].map((q) => quantile([1, 2, 3, 4], q))).toEqual([1, 1.75, 2.5, 4]);
  });
  test('bins have round edges and hold every value', () => {
    const values = Float64Array.from({ length: 500 }, (_, i) => Math.sin(i) * 37.3).sort();
    const bins = histogram(values);
    expect(bins.reduce((n, b) => n + b.count, 0)).toBe(500);
    for (const b of bins) expect(b.from % niceStep(74.6, 12)).toBeCloseTo(0, 9);
    expect(histogram([0, 5, 10], 2)).toEqual([{ from: 0, to: 5, count: 1 }, { from: 5, to: 10, count: 2 }]);
    expect(histogram([7, 7])).toEqual([{ from: 7, to: 7, count: 2 }]);
  });
  test('correlation skips gaps and constant columns', () => {
    const t = table({ a: [1, 2, 3, null, 5], b: [2, 4, 6, 1, 10], c: [-1, -2, -3, 0, -5], d: [1, 1, 1, 1, 1] });
    expect(correlation(t, 0, 1)).toEqual({ r: 1, n: 4 });
    expect(correlation(t, 0, 2)!.r).toBeCloseTo(-1, 12);
    expect(correlation(t, 0, 3)).toBeNull();
  });
});

describe('time', () => {
  test('buckets start on calendar boundaries, weeks on Monday', () => {
    const t = utc(2025, 5, 15) + 5e7;
    expect(['day', 'week', 'month', 'quarter', 'year'].map((b) => new Date(bucketStart(t, b as 'day')).toISOString().slice(0, 10))).toEqual(['2025-05-15', '2025-05-12', '2025-05-01', '2025-04-01', '2025-01-01']);
    expect(new Date(bucketStart(utc(1969, 12, 30), 'week')).toISOString().slice(0, 10)).toBe('1969-12-29');
    expect(nextBucket(utc(2025, 12), 'month')).toBe(utc(2026, 1));
    expect(nextBucket(utc(2025, 10), 'quarter')).toBe(utc(2026, 1));
  });
  test('labels and automatic periods', () => {
    expect([bucketLabel(utc(2025, 4), 'quarter'), bucketLabel(utc(2025, 4), 'month'), bucketLabel(utc(2025, 4, 7), 'week'), bucketLabel(utc(2025, 4), 'year')]).toEqual(['Q2 2025', 'Apr 2025', 'Week of 7 Apr 2025', '2025']);
    expect([30, 120, 700, 4000, 9000].map((d) => autoBucket(0, d * 864e5))).toEqual(['day', 'week', 'month', 'quarter', 'year']);
  });
  test('ticks fit the space and name each year once', () => {
    const ticks = timeTicks(utc(2024, 10), utc(2025, 9), 4);
    expect(ticks.map((t) => t.label)).toEqual(['Oct 2024', 'Jan 2025', 'Apr', 'Jul']);
    for (const most of [2, 5, 9]) expect(timeTicks(utc(1990, 1), utc(2025, 1), most).length).toBeLessThanOrEqual(most + 1);
  });
});

test('numbers are written for people', () => {
  const usd = { prefix: '$', suffix: '' };
  expect([formatNumber(1234.5, usd), formatNumber(-3, usd), formatNumber(0.00123), formatNumber(1234.567), formatNumber(12.5, { prefix: '', suffix: '%' }), formatNumber(900, { prefix: 'Rs', suffix: '' })]).toEqual(['$1,234.50', '-$3', '0.00123', '1,234.57', '12.5%', 'Rs 900']);
  expect([formatNumber(13, { ...usd, cents: true }), formatNumber(0, { ...usd, cents: true })]).toEqual(['$13.00', '$0.00']);
  expect([12100, 7426.45, 316, 9.5].map(labelFormatter([12100, 9.5], { ...usd, cents: true }))).toEqual(['$12.1K', '$7.4K', '$316', '$9.50']);
  expect([9350.4, 4500].map(labelFormatter([9350.4], { ...usd, cents: true }))).toEqual(['$9,350', '$4,500']);
  expect([formatShort(9999), formatShort(12_900, usd), formatShort(4_200_000)]).toEqual(['9,999', '$12.9K', '4.2M']);
  expect([0, 2000, 4000].map(axisFormatter([0, 2000, 4000]))).toEqual(['0', '2,000', '4,000']);
  expect([0, 5000, 10000].map(axisFormatter([0, 5000, 10000]))).toEqual(['0', '5K', '10K']);
  expect([0, 0.25, 0.5].map(axisFormatter([0, 0.25, 0.5]))).toEqual(['0.00', '0.25', '0.50']);
  expect([formatDate(utc(2025, 3, 7)), formatDate(utc(2025, 3, 7) + 36e5)]).toEqual(['7 Mar 2025', '7 Mar 2025, 01:00']);
  expect([formatPercent(0.0002), formatPercent(0.125), formatPercent(0)]).toEqual(['<0.1%', '12.5%', '0%']);
});

test('filters combine, treat blanks as asked and ignore columns that are gone', () => {
  const t = table({ city: ['Oslo', 'Rome', null, 'Oslo'], n: [1, 2, 3, null] });
  const rows = (...filters: Filter[]) => applyFilters(t, filters).sourceRows;
  expect(rows()).toEqual([0, 1, 2, 3]);
  expect(rows({ column: 0, kind: 'in', values: ['Oslo'], blanks: true })).toEqual([0, 2, 3]);
  expect(rows({ column: 0, kind: 'in', values: ['Oslo'], blanks: false }, { column: 1, kind: 'range', min: 1, max: null })).toEqual([0]);
  expect(rows({ column: 1, kind: 'range', min: null, max: 2 })).toEqual([0, 1]);
  expect(rows({ column: 0, kind: 'contains', text: ' os ' })).toEqual([0, 3]);
  expect(applyFilters(t, [{ column: 9, kind: 'contains', text: 'x' }, { column: 1, kind: 'range', min: null, max: null }])).toBe(t);
});
