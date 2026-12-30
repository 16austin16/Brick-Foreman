// Calculations for agents: plain Luau in a program of its own that knows nothing but the text it is given. No Roblox, no files, no network.
import { readFileSync, statSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import { fork } from 'node:child_process';
import { availableParallelism, constants, setPriority } from 'node:os';
import { fileURLToPath } from 'node:url';
import * as z from 'zod';
import { inside } from './gate.ts';
import type { AppTool } from './runner.ts';

const FILES = 40, BYTES = 5_000_000, SHOWN = 24_000, SECONDS = 120;
let busy = 0; const line: (() => void)[] = [], SIDE = Math.max(2, Math.min(6, Math.floor(availableParallelism() / 4)));
/** Why there is no answer. Only what the program itself said counts: a guess here once sent everybody looking for memory that was not missing. */
export const ended = (code: number | null, said: string) => /out of memory|allocation failed/i.test(said) ? 'Error: it needed more memory than a program here may have. Do less at once.'
  : `Error: the part of the app that runs Luau stopped by itself (code ${code}), so this says nothing about your program. Try once more. If it happens again, tell the orchestrator, for the owner: ${(said.split('\n').find((l) => /error|warning/i.test(l)) ?? 'it gave no reason').trim().slice(0, 300)}`;
/** A few at a time, so that agents cannot fill up the PC with them. Programs and not threads: threads of one program made each other three times as slow. */
export function runLuau(code: string, files: { path: string; text: string }[], seconds = SECONDS): Promise<{ ok: boolean; text: string }> {
  const go = () => new Promise<{ ok: boolean; text: string }>((ok) => { busy++;
    const w = fork(fileURLToPath(new URL('./luau-worker.ts', import.meta.url)), [String(process.pid), String(seconds)], { env: { ELECTRON_RUN_AS_NODE: '1', ...(process.env.SystemRoot && { SystemRoot: process.env.SystemRoot }) }, stdio: ['ignore', 'ignore', 'pipe', 'ipc'], execArgv: ['--max-old-space-size=512'], windowsHide: true } as any); let over = false, said = ''; w.stderr!.on('data', (d) => { said = (said + d).slice(-20_000); });
    try { if (w.pid) setPriority(w.pid, constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* then as fast as the rest */ } w.send({ code, files }, () => {});
    const end = (r: { ok: boolean; text: string }) => { clearTimeout(late); w.kill(); if (!over) { over = true; busy--; line.shift()?.(); } ok(r); }, late = setTimeout(() => end({ ok: false, text: `Stopped after ${seconds} seconds. Nothing it printed is kept. Do less at once, or look for a loop that never ends.` }), seconds * 1000);
    w.once('message', (m) => end({ ok: String(m)[0] === '.', text: String(m).slice(1) })); w.once('error', (e: any) => end({ ok: false, text: `Error: ${e.message}` })); w.once('close', (code) => end({ ok: false, text: ended(code, said) }));
  });
  return busy < SIDE ? go() : new Promise<void>((r) => line.push(r)).then(go);
}
/** For agents that write code, and for the Reviewer. `dir` is their own copy of the game. */
export const luauTool = (dir: string): AppTool => ({
  name: 'run_luau', description: `Run a Luau program outside Roblox and get what it prints and returns: for calculations, checks of data and plans, and testing plain logic. It needs no Studio and nobody presses Play. There is no Roblox in it: no game, workspace, Instance, Vector3 or CFrame, only the standard library with math, vector, table, string and buffer. It cannot change anything; what you want to keep, save yourself. It may take up to ${SECONDS} seconds.`,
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
