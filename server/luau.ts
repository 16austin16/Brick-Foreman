// Calculations for agents: plain Luau in a thread that knows nothing but the text it is given. No Roblox, no files, no network.
import { readFileSync, statSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import { Worker } from 'node:worker_threads';
import * as z from 'zod';
import { inside } from './gate.ts';
import type { AppTool } from './runner.ts';

const FILES = 40, BYTES = 5_000_000, SHOWN = 24_000;
let busy = 0; const line: (() => void)[] = [], SIDE = 2;
/** Two at a time: agents cannot fill up the PC with them, and with four at once each took more than twice as long. */
export function runLuau(code: string, files: { path: string; text: string }[], seconds = 60): Promise<{ ok: boolean; text: string }> {
  const go = () => new Promise<{ ok: boolean; text: string }>((ok) => { busy++;
    const w = new Worker(new URL('./luau-worker.ts', import.meta.url), { workerData: { code, files }, env: {}, stdin: false, stdout: true, stderr: true, resourceLimits: { maxOldGenerationSizeMb: 512 } }); let over = false;
    const end = (r: { ok: boolean; text: string }) => { clearTimeout(late); void w.terminate(); if (!over) { over = true; busy--; line.shift()?.(); } ok(r); }, late = setTimeout(() => end({ ok: false, text: `Stopped after ${seconds} seconds. Nothing it printed is kept. Do less at once, or look for a loop that never ends.` }), seconds * 1000);
    w.once('message', (m: string) => end({ ok: m[0] === '.', text: m.slice(1) })); w.once('error', (e: any) => end({ ok: false, text: `Error: ${e.message}` })); w.once('exit', () => end({ ok: false, text: 'Error: it ended without an answer, perhaps because it needed too much memory.' }));
  });
  return busy < SIDE ? go() : new Promise<void>((r) => line.push(r)).then(go);
}
/** For agents that write code, and for the Reviewer. `dir` is their own copy of the game. */
export const luauTool = (dir: string): AppTool => ({
  name: 'run_luau', description: `Run a Luau program outside Roblox and get what it prints and returns: for calculations, checks of data and plans, and testing plain logic. It needs no Studio and nobody presses Play. There is no Roblox in it: no game, workspace, Instance, Vector3 or CFrame, only the standard library with math, vector, table, string and buffer. It cannot change anything; what you want to keep, save yourself. It may take up to 60 seconds.`,
  schema: { code: z.string().min(1).max(100_000).describe('The program. print shows text. For a program that is a file already: return require("tools/check.luau")'),
    files: z.array(z.string()).max(FILES).default([]).describe('Text files of your project folder it needs, by path. read("path") gives the text of one, and require("path") runs a .luau file and gives what that returns. Files that those require have to be named too') },
  run: async ({ code, files }) => {
    let left = BYTES; const given = [...new Set(files as string[])].map((p) => {
      const full = inside(dir, isAbsolute(p) ? p : join(dir, p)), s = full ? statSync(full, { throwIfNoEntry: false }) : undefined; if (!full || !s?.isFile()) throw new Error(`There is no file ${p} in the project folder.`);
      if ((left -= s.size) < 0) throw new Error('These files are too large together. 5 MB is the most.'); return { path: relative(dir, full).replaceAll('\\', '/'), text: readFileSync(full, 'utf8') };
    });
    const r = await runLuau(code, given), text = r.text.length > SHOWN ? `${r.text.slice(0, SHOWN / 2)}\n(${r.text.length - SHOWN} letters left out)\n${r.text.slice(-SHOWN / 2)}` : r.text;
    if (!r.ok) throw new Error(text); return text || 'It ran to the end without printing or returning anything.';
  },
});
