import { parseBytes, type WorkerReply } from './load';

self.onmessage = ({ data }: MessageEvent<Uint8Array>) => {
  let reply: WorkerReply;
  try {
    reply = { ok: true, table: parseBytes(data) };
  } catch (error) {
    reply = { ok: false, message: error instanceof Error ? error.message : 'This file could not be read.' };
  }
  postMessage(reply);
};
