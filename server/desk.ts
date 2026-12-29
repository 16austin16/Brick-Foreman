import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { execFile, spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { freemem } from 'node:os';
import { basename, join } from 'node:path';
import type { Content } from './filetools.ts';
import { keepBehind, letGo, readyBehind } from './behind.ts';
import { cleanEnv } from './runner.ts';

/** Who asks for Studio: one agent at work on one task. */
export interface Seat { task: number; title: string; who: string; game: number; gameName: string }
export interface DeskState { using: (Seat & { since: number })[]; waiting: (Seat & { since: number })[] }
export interface Link { call(name: string, args: object, ms?: number): Promise<Content[]>; close(): void }
export interface Window { alive(): boolean; close(force?: boolean): Promise<void> }
export interface DeskDeps { changed: () => void; found?: () => boolean; connect?: () => Promise<Link>; start?: (file: string, script?: string) => Window; /** Without a call for this long, Studio goes back. */ idleMs?: number; /** The longest one agent keeps it while others wait. */ turnMs?: number; openMs?: number; /** How many windows at the same time. */ limit?: () => number; /** Free memory of the PC in GB. */ free?: () => number }

const ROBLOX = join(process.env.LOCALAPPDATA ?? '', 'Roblox'), wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const HELP = 'Studio opened but does not let agents in. The owner can allow it: in Studio open Assistant, click ..., Manage MCP Servers, and turn on "Enable Studio as MCP server".';
/** The folder of the Studio in use. Roblox writes it down in mcp.bat, and changes it with every update. */
function studioFolder(): string | null {
  let dirs: string[] = []; try { const m = readFileSync(join(ROBLOX, 'mcp.bat'), 'utf8').match(/"([^"%]+)\\StudioMCP\.exe"/i); if (m) dirs.push(m[1]); } catch { /* not there: look at the versions */ }
  try { const v = join(ROBLOX, 'Versions'); dirs.push(...readdirSync(v).map((d) => join(v, d)).filter((d) => existsSync(join(d, 'StudioMCP.exe'))).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)); } catch { /* Studio is not installed */ }
  return dirs.find((d) => existsSync(join(d, 'StudioMCP.exe')) && existsSync(join(d, 'RobloxStudioBeta.exe'))) ?? null;
}
async function connectStudio(): Promise<Link> {
  const c = new Client({ name: 'brick-foreman', version: '1' }); await c.connect(new StdioClientTransport({ command: join(studioFolder()!, 'StudioMCP.exe'), args: [], stderr: 'ignore' }));
  return { close: () => void c.close().catch(() => {}), call: async (name, args, ms = 60_000) => {
    const r: any = await c.callTool({ name, arguments: args as Record<string, unknown> }, undefined, { timeout: ms }), parts: Content[] = r.content.map((x: any) => x.type === 'image' ? { type: 'image', data: x.data, mime: x.mimeType } : { type: 'text', text: x.text ?? '' });
    if (r.isError) throw new Error(parts.map((x) => x.type === 'text' ? x.text : '').join('\n').replace(/sabuiltin_\S+: /g, '') || 'Studio refused'); return parts;
  } };
}
/** A Studio window of its own for one place file. Only this one is ever closed, by its process number. */
function startStudio(file: string, script?: string): Window {
  const p = spawn(join(studioFolder()!, 'RobloxStudioBeta.exe'), script ? prepared(file, script) : [file], { detached: true, stdio: 'ignore', env: cleanEnv() as NodeJS.ProcessEnv }); let over = false; p.on('exit', () => { over = true; if (p.pid) letGo(p.pid); }); p.on('error', () => { over = true; }); p.unref(); if (p.pid) keepBehind(p.pid);
  const kill = (...how: string[]) => new Promise<void>((r) => execFile('taskkill', ['/PID', String(p.pid), ...how], { windowsHide: true }, () => r()));
  return { alive: () => !over, close: async (force) => { if (over) return; if (!force) { await kill(); for (let i = 0; i < 32 && !over; i++) await wait(250); } if (!over) await kill('/T', '/F'); for (let i = 0; i < 20 && !over; i++) await wait(100); } };
}

/** A window with a small game takes about 3 GB while it plays; the rest is for the owner's own programs. */
const WINDOW_GB = 3, SPARE_GB = 4;
/** Roblox Studio for agents. Each gets a window of its own with its own version in it, never one of the owner's. They play at the same time, and wait only when this PC is short of memory. */
export function studioDesk(d: DeskDeps) {
  type Turn = Seat & { since: number; last: number; over?: boolean; closing?: Promise<void>; link?: Link; window?: Window; id?: string; file?: string; script?: string; calls: number; /** Runs in the window before it closes. */ parting?: string };
  type Waiter = Seat & { since: number; go: () => void; no: (e: Error) => void };
  const idleMs = d.idleMs ?? 5 * 60_000, turnMs = d.turnMs ?? 15 * 60_000; const free = d.free ?? (() => freemem() / 2 ** 30), using: Turn[] = []; let opening: Promise<unknown> = Promise.resolve(); const waiting: Waiter[] = [], why = new Map<number, string>(), barred = new Set<number>();
  const brief = ({ task, title, who, game, gameName, since }: Seat & { since: number }) => ({ task, title, who, game, gameName, since });
  /** Puts the agent's window away. It is saved over its own throwaway file first, so that Studio has nothing to ask. */
  async function away(t: Turn, force = false) {
    const { window, link, file, script, id, parting } = t; t.parting = undefined; t.window = t.link = t.file = t.script = t.id = undefined;
    if (parting && window?.alive() && link && id) { await link.call('start_stop_play', { is_start: false, studio_id: id }, 5_000).catch(() => {}); await link.call('execute_luau', { datamodel_type: 'Edit', code: parting, timeout: 5, studio_id: id }, 5_000).catch(() => {}); }
    if (window?.alive() && link && id && !force) { await link.call('start_stop_play', { is_start: false, studio_id: id }, 15_000).catch(() => {}); await link.call('save_place', { studio_id: id }, 15_000).catch(() => {}); }
    await window?.close(force); link?.close(); if (file) for (const f of [file, `${file}.lock`, ...(script ? [script] : [])]) try { rmSync(f, { force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* still held for a moment; the next build of this name replaces it */ }
  }
  /** Why the next one has to wait, if it has to. The first window always may open. Windows that are not up yet have not taken their memory. */
  const full = () => !using.length ? '' : using.length >= Math.max(1, d.limit?.() ?? 8) ? 'the others are still using it' : free() - using.filter((t) => !t.id).length * WINDOW_GB < WINDOW_GB + SPARE_GB ? 'this PC is short of free memory for another window' : '';
  function next() { while (waiting.length && !full()) { const w = waiting.shift()!; using.push({ ...brief(w), since: Date.now(), last: Date.now(), calls: 0 }); w.go(); } }
  function release(t: Turn, reason?: string, force = false): Promise<void> {
    if (t.over) return t.closing ?? Promise.resolve(); if (reason) why.set(t.task, reason);
    // Its place is only free once the window is really gone.
    t.over = true; t.closing = away(t, force).catch(() => {}).then(() => { using.splice(using.indexOf(t), 1); next(); d.changed(); }); d.changed(); return t.closing;
  }
  const mine = (task: number) => using.find((t) => t.task === task && !t.over) ?? null;
  /** Two Studios that start at the same moment get in each other's way and one never connects, so they start one after another. */
  const alone = <T>(work: () => Promise<T>): Promise<T> => { const p = opening.then(work); opening = p.catch(() => {}); return p; };
  const watch = setInterval(() => {
    const now = Date.now(), quiet = using.filter((t) => !t.over && !t.calls);
    for (const t of quiet) if (now - t.last > idleMs) void release(t, 'You did not use Studio for a while, so it was closed. Call open_studio if you still need it.');
    const longest = quiet.find((t) => !t.over && now - t.since > turnMs); if (waiting.length && longest && !using.some((t) => t.over)) void release(longest, 'Another agent was waiting, so your turn in Studio ended. Call open_studio to get in line again if you still need it.');
    const had = waiting.length; next(); if (had !== waiting.length) d.changed(); // memory may have become free
  }, Math.min(5000, idleMs / 2)); watch.unref();
  return {
    available: d.found ?? (() => !!studioFolder()),
    state: (): DeskState => ({ using: using.filter((t) => !t.over).map(brief), waiting: waiting.map(brief) }),
    /** Opens this agent's version, once there is room for its window. Called again, it opens the newest version instead. */
    async open(seat: Seat, build: () => Promise<string | { path: string; script?: string }>, onWait?: (why: string) => void) {
      if (barred.has(seat.task)) throw new Error('The owner took Studio back. Finish without it, and say in your summary what you could not test.');
      why.delete(seat.task);
      if (!mine(seat.task)) { await new Promise<void>((go, no) => { waiting.push({ ...seat, since: Date.now(), go, no }); next(); if (waiting.some((w) => w.go === go)) onWait?.(full() || 'others are first in line'); d.changed(); }); d.changed(); }
      const t = mine(seat.task)!; t.calls++; const still = () => { if (mine(seat.task) !== t) throw new Error(why.get(seat.task) ?? 'Studio was closed.'); };
      try {
        if (t.window) await away(t); still();
        const built = await build(), { path: file, script } = typeof built === 'string' ? { path: built, script: undefined } : built; t.file = file; t.script = script; still();
        await alone(async () => { still(); t.link = await (d.connect ?? connectStudio)(); still(); if (!d.start) { await readyBehind(); still(); } t.window = (d.start ?? startStudio)(file, script); const name = basename(file).toLowerCase(), until = Date.now() + (d.openMs ?? 90_000);
        while (!t.id) {
          still(); if (!t.window.alive()) throw new Error('Studio closed again while it was starting.'); if (Date.now() > until) throw new Error(using.some((o) => o !== t && o.id) ? 'This Studio window opened but did not connect. Call open_studio once more; if it happens again, finish without it and say what you could not test.' : HELP);
          const said = await t.link.call('list_roblox_studios', {}, 15_000).catch(() => []), text = said.map((x) => x.type === 'text' ? x.text : '').join('') || '{}';
          // Only the window with exactly our own file in it. The owner's windows are never matched.
          try { t.id = (JSON.parse(text).studios ?? []).find((s: any) => typeof s.file === 'string' && basename(s.file).toLowerCase() === name)?.id; } catch { /* not ready yet */ }
          if (!t.id) await wait(d.connect ? 10 : 1000);
        }
        }); still();
      } catch (e) { if (mine(seat.task) === t) await release(t); else await away(t, true); throw e; }
      finally { t.calls--; t.last = Date.now(); }
    },
    async call(task: number, name: string, args: object, ms?: number) {
      const t = mine(task); if (!t?.id) throw new Error(why.get(task) ?? 'Call open_studio first.');
      if (!t.window!.alive()) { void release(t); throw new Error('The Studio window was closed. Call open_studio if you still need it.'); }
      t.calls++; try { return await t.link!.call(name, { ...args, studio_id: t.id }, ms); } catch (e) { if (mine(task) !== t) throw new Error(why.get(task) ?? 'Studio was closed.'); throw e; } finally { t.calls--; t.last = Date.now(); }
    },
    /** What to put back in this agent's window before it closes, however it closes. */
    parting(task: number, code: string) { const t = mine(task); if (t) t.parting = code; },
    /** The agent is done with Studio, or stopped altogether. */
    async leave(task: number) {
      for (let i = waiting.length; i--;) if (waiting[i].task === task) { waiting.splice(i, 1)[0].no(new Error('Stopped')); d.changed(); }
      const t = using.find((x) => x.task === task); if (t) await release(t);
    },
    /** Whether the owner keeps this agent out of Studio. */ barred: (task: number) => barred.has(task),
    /** A new run of an agent may use Studio again, whatever happened in the one before. */
    fresh(task: number) { barred.delete(task); why.delete(task); },
    /** The owner closes one agent's window, or all of them. Those agents finish without it. */
    free(task?: number) { for (const t of using.filter((x) => !x.over && (task === undefined || x.task === task))) { barred.add(t.task); void release(t, 'The owner took Studio back. Finish without it, and say in your summary what you could not test.', true); } },
    async shutdown() { clearInterval(watch); for (const w of waiting.splice(0)) w.no(new Error('Stopped')); await Promise.all(using.map((t) => release(t, 'Stopped', true))); },
  };
}
export type Desk = ReturnType<typeof studioDesk>;
/** Opens a place from Roblox for editing, the way Roblox documents it (create.roblox.com/docs/studio/cli). */
export const editOnline = (p: { universe: number; place: number }) => ['--task', 'EditPlace', '--placeId', String(p.place), '--universeId', String(p.universe)];
export const openOnline = (p: { universe: number; place: number }) => openWith(editOnline(p), 'Open the place from Roblox instead.');
/** Opens a place on this PC and runs a script in it first, in the same documented way. */
const prepared = (place: string, script: string) => ['--task', 'RunScript', '--localPlaceFile', place, '--runScriptFile', script];
export const openPrepared = (place: string, script: string) => openWith(prepared(place, script));
const openWith = (args: string[], instead = '') => new Promise<void>((ok, no) => {
  const folder = studioFolder(); if (!folder) return no(new Error(`Roblox Studio was not found on this PC. ${instead}`.trim()));
  const s = spawn(join(folder, 'RobloxStudioBeta.exe'), args, { detached: true, stdio: 'ignore', env: cleanEnv() as NodeJS.ProcessEnv }); s.once('error', () => no(new Error('Studio could not be started'))); s.once('spawn', () => { s.unref(); ok(); });
});
export const deskFile = (dataDir: string, task: number) => join(dataDir, 'builds', `agent-test-${task}-${Math.random().toString(36).slice(2, 8)}.rbxlx`);
