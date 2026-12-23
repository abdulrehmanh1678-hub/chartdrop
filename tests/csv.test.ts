import { describe, expect, test } from 'vitest';
import { CsvError, detectDelimiter, parseCsv, toCsv } from '../src/lib/csv';
import { decode, parseBytes } from '../src/lib/load';

describe('parseCsv', () => {
  test('handles quotes, escaped quotes, commas and line breaks inside a field', () => {
    const t = parseCsv('name,note\n"Ann, B","said ""hi""\nthen left"\nCy,\n');
    expect(t.headers).toEqual(['name', 'note']);
    expect(t.rows).toEqual([['Ann, B', 'said "hi"\nthen left'], ['Cy', '']]);
    expect(t.warnings).toEqual([]);
  });

  test('reads every line ending and drops the byte order mark', () => {
    for (const eol of ['\n', '\r\n', '\r']) expect(parseCsv(`\ufeffa,b${eol}1,2${eol}${eol}3,4`)).toMatchObject({ headers: ['a', 'b'], rows: [['1', '2'], ['3', '4']] });
  });

  test('pads short rows, keeps long ones and says so', () => {
    const t = parseCsv('a,b\n1\n1,2,3\n4,5');
    expect(t.headers).toEqual(['a', 'b', 'Column 3']);
    expect(t.rows).toEqual([['1', '', ''], ['1', '2', '3'], ['4', '5', '']]);
    expect(t.warnings).toHaveLength(2);
  });

  test('ignores a stray comma at the end of each row', () => {
    const t = parseCsv('a,b\n1,2,\n3,4,\n');
    expect(t.headers).toEqual(['a', 'b']);
    expect(t.rows).toEqual([['1', '2'], ['3', '4']]);
    expect(t.warnings).toEqual([]);
  });

  test('gives unnamed and repeated headers their own names', () => {
    expect(parseCsv('x,,X,x\n1,2,3,4').headers).toEqual(['x', 'Column 2', 'X (2)', 'x (3)']);
  });

  test('warns about a quote that is never closed', () => {
    expect(parseCsv('a,b\n1,"two\n3,4').warnings[0]).toMatch(/never closed/);
  });

  test.each([['', /empty/], ['a,b\n', /no data/], ['a\u0000b,c\n1,2', /binary/]])('explains why %j cannot be read', (text, message) => {
    expect(() => parseCsv(text)).toThrow(message);
    expect(() => parseCsv(text)).toThrow(CsvError);
  });
});

test('finds the delimiter, even when values hold commas', () => {
  expect(detectDelimiter('a;b;c\n1,5;2,5;3\n4,1;5;6')).toBe(';');
  expect(detectDelimiter('a\tb\n1, 2\t3')).toBe('\t');
  expect(detectDelimiter('a|b\n1|2')).toBe('|');
  expect(detectDelimiter('only one column\n1\n2')).toBe(',');
});

describe('toCsv', () => {
  test('survives a round trip', () => {
    let seed = 7;
    const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const parts = ['a', '"', ',', '\n', '\r\n', ' ', 'é', '1', ';', "'"];
    const rows = Array.from({ length: 300 }, () => ['k', ...Array.from({ length: 3 }, () => Array.from({ length: next(6) }, () => parts[next(parts.length)]).join(''))]);
    // A leading carriage return is one of the characters that gets disarmed, see the next test.
    const want = rows.map((r) => r.map((v) => (v.startsWith('\r') ? `'${v}` : v)));
    expect(parseCsv(toCsv(['a', 'b', 'c', 'd'], rows), ',').rows).toEqual(want);
  });

  test('disarms formulas but leaves numbers alone', () => {
    const csv = toCsv(['v'], [['=1+1'], ['@cmd'], ['+cmd|x'], ['-5'], ['-1,200.50'], ['-2%']]);
    expect(csv.split('\r\n').slice(1, -1)).toEqual(["'=1+1", "'@cmd", "'+cmd|x", '-5', '"-1,200.50"', '-2%']);
  });
});

describe('bytes', () => {
  test('decodes UTF-8, UTF-16 and old Windows files', () => {
    expect(decode(new TextEncoder().encode('café'))).toBe('café');
    expect(decode(Uint8Array.of(0xff, 0xfe, 0x61, 0, 0xe9, 0))).toBe('aé');
    expect(decode(Uint8Array.of(0xfe, 0xff, 0, 0x61))).toBe('a');
    expect(decode(Uint8Array.of(0x63, 0x61, 0x66, 0xe9))).toBe('café');
  });
  test('says what to do with a spreadsheet', () => {
    expect(() => parseBytes(Uint8Array.of(0x50, 0x4b, 3, 4, 0))).toThrow(/save it as CSV/);
  });
});
