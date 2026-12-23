import { describe, expect, test } from 'vitest';
import { cellText, dateOrderEvidence, decimalEvidence, isMissing, isoDate, parseBoolean, parseDate, parseNumber } from '../src/lib/values';

const day = (text: string, order?: 'dmy' | 'mdy') => {
  const ms = parseDate(text, order);
  return ms === null ? null : isoDate(ms);
};

describe('parseNumber', () => {
  test.each([
    ['42', 42], ['-3.5', -3.5], ['+7', 7], ['.5', 0.5], ['1,234,567.89', 1234567.89], ['12,34,567', 1234567],
    ['$1,240.00', 1240], ['-$5', -5], ['$-5', -5], ['(1,200)', -1200], ['(€3.50)', -3.5], ['Rs. 1,500', 1500], ['PKR 900', 900],
    ['12%', 12], ['1 234.5', 1234.5], ["1'000", 1000], ['3e4', 30000], ['250 €', 250], ['-0', 0],
  ])('%s is %d', (text, value) => expect(parseNumber(text)?.value).toBe(value));

  test.each(['', 'two', '1,2', '1.2.3', '12-5', '(5', '5)', '1,23,4', '$', '-', '+-5', '10 apples', '192.168.1.1'])('“%s” is not a number', (text) => {
    expect(parseNumber(text)).toBeNull();
  });

  test('reads a decimal comma when told to', () => {
    expect(parseNumber('1.234,56', ',')?.value).toBe(1234.56);
    expect(parseNumber('0,5 %', ',')).toEqual({ value: 0.5, prefix: '', suffix: '%' });
    expect(parseNumber('1,234.56', ',')).toBeNull();
  });

  test('knows which numbers prove their decimal mark', () => {
    expect(['1,234', '1.234', '1.234,5', '1,234.5', '12,5', '0.125', '1,234,567', '88'].map(decimalEvidence)).toEqual([null, null, ',', '.', ',', '.', '.', null]);
  });
});

describe('parseDate', () => {
  test.each([
    ['2025-03-07', '2025-03-07'], ['2025/3/7', '2025-03-07'], ['7 Mar 2025', '2025-03-07'], ['7th March, 2025', '2025-03-07'],
    ['Mar 7, 2025', '2025-03-07'], ['Friday, 7 March 2025', '2025-03-07'], ['07-Mar-25', '2025-03-07'], ['2025-03', '2025-03-01'], ['Sept 2025', '2025-09-01'],
    ['2025-03-07T14:30:00Z', '2025-03-07 14:30:00'], ['2025-03-07 02:30 PM', '2025-03-07 14:30:00'], ['2025-03-07T01:00:00+05:00', '2025-03-06 20:00:00'],
    ['2024-02-29', '2024-02-29'],
  ])('%s is %s', (text, iso) => expect(day(text)).toBe(iso));

  test.each(['2025-02-29', '31/02/2025', '2025-13-01', '7 Foo 2025', 'March', '12.5', '1999.12', '2025-01-01 25:00', '13:45'])('%s is not a date', (text) => {
    expect(day(text)).toBeNull();
  });

  test('reads 07/03/2025 in the order it is given', () => {
    expect(day('07/03/2025', 'dmy')).toBe('2025-03-07');
    expect(day('07/03/2025', 'mdy')).toBe('2025-07-03');
    expect(['25/03/2025', '03/25/2025', '03/04/2025', '2025-03-04'].map(dateOrderEvidence)).toEqual(['dmy', 'mdy', null, null]);
  });

  test('two-digit years turn at 1970', () => {
    expect([day('01/01/69'), day('01/01/70')]).toEqual(['2069-01-01', '1970-01-01']);
  });
});

test('missing words and yes/no words', () => {
  expect(['', ' ', 'N/A', 'null', '-', 'NaN', '#N/A'].every(isMissing)).toBe(true);
  expect(['0', 'no', 'Nana', 'none of these'].some(isMissing)).toBe(false);
  expect(['Yes', 'n', 'TRUE', 'maybe'].map(parseBoolean)).toEqual([true, false, true, null]);
});

test('exported values are exact and free of float noise', () => {
  expect(cellText(0.1 + 0.2, { type: 'number' })).toBe('0.3');
  expect(cellText(Date.UTC(2025, 2, 7), { type: 'date' })).toBe('2025-03-07');
  expect(cellText(null, { type: 'text' })).toBe('');
  expect(cellText(false, { type: 'boolean' })).toBe('false');
});
