// Reads .glb files in a program of its own (reading-worker.ts). A large one takes many seconds, and the app would answer nobody in that time.
import { fork, type ChildProcess } from 'node:child_process';
import { constants, setPriority } from 'node:os';
import { fileURLToPath } from 'node:url';
import type { Group } from './arrange.ts';
import type { Piece } from './glb.ts';
import { shapesKnown, type Shaped } from './shapes.ts';

export type Job = { do: 'list'; path: string; key: string } | { do: 'part'; path: string; key: string; part: string } | { do: 'shapes'; path: string; key: string; studio: string | null };
type Waiting = { job: Job; tries: number; ok: (v: any) => void; no: (e: Error) => void };
let child: ChildProcess | undefined, last = 0; const waiting = new Map<number, Waiting>();

function reader(): ChildProcess {
  if (child) return child;
  const c = child = fork(fileURLToPath(new URL('./reading-worker.ts', import.meta.url)), [], { env: { ELECTRON_RUN_AS_NODE: '1', ...(process.env.SystemRoot && { SystemRoot: process.env.SystemRoot }) }, stdio: ['ignore', 'ignore', 'pipe', 'ipc'], execArgv: [], windowsHide: true } as any); let said = '';
  try { if (c.pid) setPriority(c.pid, constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* then as fast as the rest */ }
  c.stderr!.on('data', (d) => { said = (said + d).slice(-4000); }); c.on('error', (e) => { said ||= e.message; });
  c.on('message', ({ id, value, error }: any) => { const w = waiting.get(id); waiting.delete(id); if (!waiting.size) rest(c, false); if (error === undefined) w?.ok(value); else w?.no(new Error(error)); });
  c.on('close', () => { // it stopped by itself: what it was asked goes to a new one, once
    if (child === c) child = undefined;
    for (const [id, w] of waiting) if (w.tries++) { waiting.delete(id); w.no(new Error(`the app could not read it: ${said.split('\n').find((l) => /error/i.test(l))?.trim().slice(0, 200) ?? 'its reader stopped'}`)); } else send(id, w);
  });
  return c;
}
/** An idle reader does not keep the app from closing. */
const rest = (c: ChildProcess, busy: boolean) => { for (const x of [c, c.channel, c.stderr] as any[]) x?.[busy ? 'ref' : 'unref']?.(); };
const send = (id: number, w: Waiting) => { const c = reader(); rest(c, true); c.send({ id, job: w.job }, () => { /* when it is gone, close says so */ }); };
const ask = <T>(job: Job) => new Promise<T>((ok, no) => { const id = ++last, w = { job, tries: 0, ok, no }; waiting.set(id, w); send(id, w); });

/** For tests: the reader's process. */
export const readerId = () => child?.pid;
/** What a model is made of. `key` stands for what is in the file and in its list of parts. */
export const pieces = (path: string, key: string) => ask<{ pieces: Piece[]; groups: Group[] | null }>({ do: 'list', path, key });
/** One shape or picture of it as JSON, ready to be sent on, or null when it has no such part. */
export const part = (path: string, key: string, name: string) => ask<string | null>({ do: 'part', path, key, part: name });
/** What a test copy needs to build it. Its shapes are written to files the first time. */
export const shapes = async (studio: string | null, path: string, key: string): Promise<Shaped> => shapesKnown(studio, key) ?? ask<Shaped>({ do: 'shapes', studio, path, key });
