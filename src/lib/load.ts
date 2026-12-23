import { CsvError, parseCsv } from './csv';
import type { RawTable } from './types';

export const MAX_BYTES = 150 * 1024 * 1024;

/** Text from bytes: UTF-8, UTF-16 with a byte order mark, or the Windows encoding older Excel saves in. */
export function decode(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

export function parseBytes(bytes: Uint8Array): RawTable {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4) {
    throw new CsvError('This is an Excel or zip file. Open it in your spreadsheet app and save it as CSV first.');
  }
  return parseCsv(decode(bytes));
}

export type WorkerReply = { ok: true; table: RawTable } | { ok: false; message: string };

/** Reads a file away from the main thread, so the page stays responsive while a big one is parsed. */
export async function loadFile(file: File): Promise<RawTable> {
  if (file.size > MAX_BYTES) throw new CsvError('This file is over 150 MB, which is more than a browser tab handles well. Split it first.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length < 256 * 1024 || typeof Worker === 'undefined') return parseBytes(bytes);
  const worker = new Worker(new URL('./parse.worker.ts', import.meta.url), { type: 'module' });
  try {
    return await new Promise<RawTable>((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => (data.ok ? resolve(data.table) : reject(new CsvError(data.message)));
      worker.onerror = () => reject(new CsvError('This file could not be read.'));
      worker.postMessage(bytes, [bytes.buffer]);
    });
  } finally {
    worker.terminate();
  }
}
