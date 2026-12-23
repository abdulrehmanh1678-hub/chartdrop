import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { clean, defaultRecipe, recipeFromJson, recipeToJson, snakeCase, type ColumnRecipe, type FixId } from '../src/lib/clean';
import { parseCsv } from '../src/lib/csv';
import { inferFormat, inferRole } from '../src/lib/infer';
import { tableToCsv, tableToJson } from '../src/lib/report';
import { cellText } from '../src/lib/values';

const run = (csv: string, columns: Record<number, ColumnRecipe> = {}, off: FixId[] = []) => {
  const recipe = defaultRecipe();
  recipe.columns = columns;
  for (const id of off) recipe.options[id] = false;
  const result = clean(parseCsv(csv), recipe);
  const text = result.table.rows.map((row) => row.map((cell, c) => cellText(cell, result.table.columns[c]!)));
  const count = (key: string) => result.findings.find((f) => f.key === key)?.count ?? 0;
  return { ...result, text, count, types: result.table.columns.map((c) => c.type) };
};

describe('types', () => {
  test('reads each column as what it holds', () => {
    const { types, table } = run('id,when,paid,price,city\n1,2025-01-02,yes,$4.50,Oslo\n2,2025-01-03,no,$5.00,Rome\n3,,yes,$12.25,Rome');
    expect(types).toEqual(['number', 'date', 'boolean', 'number', 'text']);
    expect(table.columns.map((c) => c.role)).toEqual(['id', 'time', 'dimension', 'measure', 'dimension']);
    expect(table.columns[3]).toMatchObject({ prefix: '$', suffix: '' });
  });

  test('keeps codes with leading zeros, long digits and phone numbers as text', () => {
    expect(inferFormat(['00742', '10001', '94105']).type).toBe('text');
    expect(inferFormat(['12345678901234567', '12345678901234568']).type).toBe('text');
    expect(inferFormat(['+10000000000', '+10000000001']).type).toBe('text');
    expect(inferFormat(['0', '0.5', '10']).type).toBe('number');
  });

  test('works out day and month order from the whole column', () => {
    expect(inferFormat(['01/02/2025', '03/25/2025'])).toMatchObject({ type: 'date', dateOrder: 'mdy', dateOrderAmbiguous: false });
    expect(inferFormat(['01/02/2025', '25/03/2025'])).toMatchObject({ dateOrder: 'dmy', dateOrderAmbiguous: false });
    expect(inferFormat(['01/02/2025', '03/04/2025'])).toMatchObject({ dateOrder: 'dmy', dateOrderAmbiguous: true });
    expect(run('d,n\n01/02/2025,1\n03/04/2025,2').findings.some((f) => f.key === 'order-0')).toBe(true);
    expect(run('d,n\n01/02/2025,1\n03/04/2025,2', { 0: { dateOrder: 'mdy' } }).text[0]![0]).toBe('2025-01-02');
  });

  test('works out the decimal mark from the whole column', () => {
    const { text } = run('v;w\n1.234;a\n12,5;b\n1.000,75;c');
    expect(text.map((r) => r[0])).toEqual(['1234', '12.5', '1000.75']);
  });

  test('a column that is mostly words stays text', () => {
    expect(inferFormat(['1', '2', 'three', 'four']).type).toBe('text');
    expect(inferFormat(['', 'n/a']).type).toBe('text');
  });

  test('roles come from names and contents', () => {
    expect(inferRole({ name: 'orderId', type: 'number' }, 5, 5)).toBe('id');
    expect(inferRole({ name: 'Paid', type: 'boolean' }, 5, 2)).toBe('dimension');
    expect(inferRole({ name: 'Year', type: 'number' }, 5, 2)).toBe('dimension');
    expect(inferRole({ name: 'Comment', type: 'text' }, 100, 99)).toBe('id');
  });
});

describe('fixes', () => {
  const messy = 'City , Sales,Blank\n Oslo ,10,\noslo,10,\nOslo,n/a,\n,,\nRome,x7,\nRome,20,\nRome,30,\nRome,40,\nRome,50,\nRome,60,\nRome,70,';

  test('does all of it, in an order that makes the duplicates visible', () => {
    const r = run(messy);
    expect(r.table.columns.map((c) => c.name)).toEqual(['City', 'Sales']);
    expect(r.text.slice(0, 3)).toEqual([['Oslo', '10'], ['Oslo', ''], ['Rome', '']]);
    expect(r.rawRows).toBe(11);
    expect(['trim', 'mergeVariants', 'dropDuplicates', 'dropEmptyRows', 'dropEmptyColumns', 'invalid-1'].map(r.count)).toEqual([1, 1, 1, 1, 1, 1]);
    // Every row can be traced to its line: line 2 is source row 0.
    expect(r.table.sourceRows.slice(0, 3)).toEqual([0, 2, 4]);
  });

  test('a fix that is off changes nothing but is still counted', () => {
    const r = run(messy, {}, ['dropDuplicates', 'mergeVariants', 'dropEmptyRows']);
    expect(r.table.rows).toHaveLength(11);
    expect(r.text[1]![0]).toBe('oslo');
    expect(r.count('mergeVariants')).toBe(1);
    expect(r.findings.find((f) => f.key === 'dropEmptyRows')).toMatchObject({ count: 1, applied: false });
  });

  test('never changes the original', () => {
    const raw = parseCsv(messy);
    const before = structuredClone(raw);
    clean(raw, { ...defaultRecipe(), columns: { 1: { missing: 'mean' } } });
    expect(raw).toEqual(before);
  });

  test('the most used spelling wins, and a tie goes to the capitalised one', () => {
    expect(run('c,n\nin store,1\nIn-Store,2\nin store,3').text.map((r) => r[0])).toEqual(['in store', 'in store', 'in store']);
    expect(run('c,n\nPARIS,1\nParis,2\nparis,3').text[0]![0]).toBe('Paris');
  });

  test('does not merge free text such as ids', () => {
    const rows = Array.from({ length: 30 }, (_, i) => `a${i},1`).join('\n');
    expect(run(`ref,n\n${rows}\nA1,1`).count('mergeVariants')).toBe(0);
  });

  test('says when a column mixes currencies', () => {
    expect(run('p,q\n$5,1\n€6,2\n$7,3').findings.find((f) => f.key === 'currency-0')?.examples).toEqual(['$', '€']);
  });

  test('tidies headers and keeps them unique', () => {
    expect(snakeCase('  Order Total (£) ')).toBe('order_total');
    expect(snakeCase('unitPrice %')).toBe('unit_price_pct');
    expect(snakeCase('Café №')).toBe('cafe_no');
    const recipe = defaultRecipe();
    recipe.options.tidyHeaders = true;
    expect(clean(parseCsv('Unit price,unit-price\n1,2'), recipe).table.columns.map((c) => c.name)).toEqual(['unit_price', 'unit_price_2']);
  });
});

describe('gaps', () => {
  const csv = 'n,c\n1,a\n,b\n3,\n8,b';
  test.each([
    ['drop', ['1', '3', '8']], ['mean', ['1', '4', '3', '8']], ['median', ['1', '3', '3', '8']], ['previous', ['1', '1', '3', '8']], ['keep', ['1', '', '3', '8']],
  ] as const)('%s', (missing, want) => expect(run(csv, { 0: { missing } }).text.map((r) => r[0])).toEqual(want));

  test('fills with a value or the most common one', () => {
    expect(run(csv, { 0: { missing: 'value', fill: '1,000' } }).text[1]![0]).toBe('1000');
    expect(run(csv, { 0: { missing: 'value', fill: 'zero' } }).text[1]![0]).toBe('');
    expect(run(csv, { 1: { missing: 'mode' } }).text[2]![1]).toBe('b');
    expect(run('a,b\nyes,1\nyes,2\nn/a,3\nno,4', { 0: { missing: 'mode' } }).text[2]![0]).toBe('true');
  });

  test('ignores a rule that does not suit the type', () => {
    expect(run(csv, { 1: { missing: 'mean' } }).text[2]![1]).toBe('');
  });

  test('averages describe the rows that stay', () => {
    expect(run('n,c\n10,a\n100,\n,a\n20,a', { 0: { missing: 'mean' }, 1: { missing: 'drop' } }).text.map((r) => r[0])).toEqual(['10', '15', '20']);
  });
});

describe('recipes', () => {
  test('carry over to another file by header name', () => {
    const recipe = defaultRecipe();
    recipe.options.trim = false;
    recipe.columns = { 0: { name: 'town', missing: 'mode' }, 1: { type: 'text' } };
    const json = recipeToJson(recipe, ['City', 'Code']);
    const next = recipeFromJson(json, ['date', 'CITY']);
    expect(next.unmatched).toEqual(['Code']);
    expect(next.recipe.options.trim).toBe(false);
    expect(next.recipe.columns).toEqual({ 1: { name: 'town', missing: 'mode' } });
  });

  test('refuse other files and skip values they do not know', () => {
    expect(() => recipeFromJson('nope', [])).toThrow(/valid JSON/);
    expect(() => recipeFromJson('{"a":1}', [])).toThrow(/not a ChartDrop recipe/);
    const { recipe } = recipeFromJson('{"chartdrop":1,"options":{"trim":"x","__proto__":{}},"columns":{"a":{"type":"virus","missing":"drop","fill":3}}}', ['a']);
    expect(recipe.options.trim).toBe(true);
    expect(recipe.columns).toEqual({ 0: { missing: 'drop' } });
  });
});

describe('the sample file', () => {
  const raw = parseCsv(readFileSync(new URL('../src/samples/roastery-orders.csv', import.meta.url), 'utf8'));
  const result = clean(raw, defaultRecipe());

  test('comes out typed and tidy', () => {
    expect(result.table.columns.map((c) => [c.name, c.type])).toEqual([
      ['Order ID', 'text'], ['Order date', 'date'], ['Branch', 'text'], ['Product', 'text'], ['Channel', 'text'], ['Units', 'number'],
      ['Unit price', 'number'], ['Order total', 'number'], ['Rating', 'number'], ['Member', 'boolean'],
    ]);
    const distinct = (c: number) => new Set(result.table.rows.map((r) => r[c]).filter((v) => v !== null)).size;
    expect([distinct(2), distinct(3), distinct(4)]).toEqual([4, 7, 3]);
    expect(result.findings.find((f) => f.key === 'dropDuplicates')?.count).toBe(14);
    expect(new Set(result.table.rows.map((r) => r[0])).size).toBe(result.table.rows.length);
  });

  test('the export reads back as the same table, with nothing left to fix', () => {
    const again = clean(parseCsv(tableToCsv(result.table)), defaultRecipe());
    expect(again.table.rows).toEqual(result.table.rows);
    expect(again.findings.filter((f) => f.count && f.key !== 'tidyHeaders')).toEqual([]);
    const json = JSON.parse(tableToJson(result.table)) as Record<string, unknown>[];
    expect(json).toHaveLength(result.table.rows.length);
    expect(json[0]).toMatchObject({ 'Order ID': 'RO-10001', 'Order date': '2025-01-01', Branch: null, 'Unit price': 38, Member: true });
  });
});
