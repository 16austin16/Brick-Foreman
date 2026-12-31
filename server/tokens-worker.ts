// The program that reads saved conversations for tokens.ts. They can be hundreds of megabytes, mostly pictures.
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { counter } from './tokens.ts';

process.on('message', async (path: string) => {
  try { const c = counter(); for await (const l of createInterface({ input: createReadStream(path, { highWaterMark: 1 << 20 }), crlfDelay: Infinity })) c.line(l); process.send!({ days: c.done() }); } catch { process.send!({ days: null }); }
});
process.on('disconnect', () => process.exit()); // the app is gone
