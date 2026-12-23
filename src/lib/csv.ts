import type { RawTable } from './types';

const DELIMITERS = [',', ';', '\t', '|'] as const;

export class CsvError extends Error {}

/** Splits delimited text into records, following RFC 4180 and forgiving what real exports get wrong. */
export function parseRecords(text: string, delimiter: string, maxRecords = Infinity) {
  const records: string[][] = [];
  let record: string[] = [];
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const n = text.length;
  let unclosedQuote = false;

  const endRecord = () => {
    // A blank line is a record with one empty field; it carries nothing.
    if (record.length > 1 || record[0] !== '') records.push(record);
    record = [];
  };

  while (i <= n && records.length < maxRecords) {
    let field = '';
    if (text[i] === '"') {
      i++;
      let start = i;
      for (;;) {
        const quote = text.indexOf('"', i);
        if (quote === -1) {
          field += text.slice(start);
          i = n;
          unclosedQuote = true;
          break;
        }
        if (text[quote + 1] === '"') {
          field += text.slice(start, quote + 1);
          i = quote + 2;
          start = i;
          continue;
        }
        field += text.slice(start, quote);
        i = quote + 1;
        break;
      }
      // Anything between the closing quote and the delimiter is kept rather than lost.
      const start2 = i;
      while (i < n && text[i] !== delimiter && text[i] !== '\n' && text[i] !== '\r') i++;
      field += text.slice(start2, i);
    } else {
      const start = i;
      while (i < n && text[i] !== delimiter && text[i] !== '\n' && text[i] !== '\r') i++;
      field = text.slice(start, i);
    }
    record.push(field);

    if (i >= n) {
      endRecord();
      break;
    }
    if (text[i] === delimiter) {
      i++;
      continue;
    }
    i += text[i] === '\r' && text[i + 1] === '\n' ? 2 : 1;
    endRecord();
    if (i >= n) break;
  }
  return { records, unclosedQuote };
}

/** Picks the delimiter that splits the first records into the most, and the most even, fields. */
export function detectDelimiter(text: string): string {
  let best: string = ',';
  let bestScore = 0;
  const sample = text.slice(0, 64 * 1024);
  for (const delimiter of DELIMITERS) {
    const { records } = parseRecords(sample, delimiter, 50);
    const width = records[0]?.length ?? 0;
    if (width < 2) continue;
    const even = records.filter((r) => r.length === width).length / records.length;
    const score = even * 100 + Math.min(width, 50) / 50;
    if (score > bestScore) {
      bestScore = score;
      best = delimiter;
    }
  }
  return best;
}

function uniqueHeaders(raw: string[]): string[] {
  const seen = new Set<string>();
  return raw.map((value, i) => {
    const base = value.trim().replace(/\s+/g, ' ') || `Column ${i + 1}`;
    let name = base;
    for (let k = 2; seen.has(name.toLowerCase()); k++) name = `${base} (${k})`;
    seen.add(name.toLowerCase());
    return name;
  });
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

export function parseCsv(text: string, delimiter = detectDelimiter(text)): RawTable {
  if (text.includes('\u0000')) {
    throw new CsvError('This looks like a binary file, not a CSV. If it is a spreadsheet, export it as CSV first.');
  }
  const { records, unclosedQuote } = parseRecords(text, delimiter);
  const [first, ...body] = records;
  if (!first) throw new CsvError('This file is empty.');
  if (body.length === 0) throw new CsvError('This file has a header row but no data under it.');

  const warnings: string[] = [];
  const named = first.length;
  // Extra unnamed columns are only kept when they hold something: many exports end lines with a stray comma.
  let width = named;
  for (const row of body) {
    for (let c = row.length - 1; c >= width; c--) {
      if (row[c]!.trim() !== '') {
        width = c + 1;
        break;
      }
    }
  }
  let short = 0;
  let long = 0;
  const rows = body.map((row) => {
    if (row.length < named) short++;
    if (row.length === width) return row;
    if (row.length > width) return row.slice(0, width);
    return row.concat(new Array<string>(width - row.length).fill(''));
  });
  if (width > named) long = body.filter((row) => row.length > named).length;

  if (short) warnings.push(`${plural(short, 'row')} had fewer values than the header. The gaps were left empty.`);
  if (long) {
    warnings.push(
      `${plural(long, 'row')} had more values than the header. ${width - named === 1 ? 'An extra column was' : 'Extra columns were'} added so nothing is lost.`,
    );
  }
  if (unclosedQuote) warnings.push('A quote is opened and never closed, so the last rows may have run together.');

  const headers = uniqueHeaders([...first, ...new Array<string>(width - named).fill('')]);
  return { headers, rows, delimiter, warnings };
}

/** Text a spreadsheet would run as a formula when the file is opened. Plain numbers such as -5 are safe. */
const FORMULA = /^[=@\t\r]|^[+-](?![\d.,\s]*%?$)/;

export function toCsv(headers: string[], rows: Iterable<string[]>, delimiter = ','): string {
  const quote = (value: string) => {
    const safe = FORMULA.test(value) ? `'${value}` : value;
    return safe.includes(delimiter) || /["\r\n]|^\s|\s$/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
  };
  const lines = [headers.map(quote).join(delimiter)];
  for (const row of rows) lines.push(row.map(quote).join(delimiter));
  return lines.join('\r\n') + '\r\n';
}
