import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { execFile, spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { Content } from './filetools.ts';
import { cleanEnv } from './runner.ts';

/** Who asks for Studio: one agent at work on one task. */
export interface Seat { task: number; title: string; who: string; game: number; gameName: string }
export interface DeskState { using: (Seat & { since: number }) | null; waiting: (Seat & { since: number })[] }
export interface Link { call(name: string, args: object, ms?: number): Promise<Content[]>; close(): void }
export interface Window { alive(): boolean; close(force?: boolean): Promise<void> }
export interface DeskDeps { changed: () => void; found?: () => boolean; connect?: () => Promise<Link>; start?: (file: string) => Window; /** Without a call for this long, Studio goes back. */ idleMs?: number; /** The longest one agent keeps it while others wait. */ turnMs?: number; openMs?: number }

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
function startStudio(file: string): Window {
  const p = spawn(join(studioFolder()!, 'RobloxStudioBeta.exe'), [file], { detached: true, stdio: 'ignore', env: cleanEnv() as NodeJS.ProcessEnv }); let over = false; p.on('exit', () => { over = true; }); p.on('error', () => { over = true; }); p.unref();
  const kill = (...how: string[]) => new Promise<void>((r) => execFile('taskkill', ['/PID', String(p.pid), ...how], { windowsHide: true }, () => r()));
  return { alive: () => !over, close: async (force) => { if (over) return; if (!force) { await kill(); for (let i = 0; i < 32 && !over; i++) await wait(250); } if (!over) await kill('/T', '/F'); for (let i = 0; i < 20 && !over; i++) await wait(100); } };
}

/** Roblox Studio, used by one agent at a time. Each gets a window of its own with its own version in it, never one of the owner's. */
export function studioDesk(d: DeskDeps) {
  type Turn = Seat & { since: number; last: number; link?: Link; window?: Window; id?: string; file?: string; calls: number };
  type Waiter = Seat & { since: number; go: () => void; no: (e: Error) => void };
  const idleMs = d.idleMs ?? 5 * 60_000, turnMs = d.turnMs ?? 15 * 60_000; let using: Turn | null = null, closing: Promise<void> = Promise.resolve(); const waiting: Waiter[] = [], why = new Map<number, string>(), barred = new Set<number>();
  const brief = ({ task, title, who, game, gameName, since }: Seat & { since: number }) => ({ task, title, who, game, gameName, since });
  /** Puts the agent's window away. It is saved over its own throwaway file first, so that Studio has nothing to ask. */
  async function away(t: Turn, force = false) {
    const { window, link, file, id } = t; t.window = t.link = t.file = t.id = undefined;
    if (window?.alive() && link && id && !force) { await link.call('start_stop_play', { is_start: false, studio_id: id }, 15_000).catch(() => {}); await link.call('save_place', { studio_id: id }, 15_000).catch(() => {}); }
    await window?.close(force); link?.close(); if (file) for (const f of [file, `${file}.lock`]) try { rmSync(f, { force: true }); } catch { /* still held for a moment; the next build of this name replaces it */ }
  }
  function next() { if (using || !waiting.length) return; const w = waiting.shift()!; using = { ...brief(w), since: Date.now(), last: Date.now(), calls: 0 }; w.go(); }
  function release(reason?: string, force = false) {
    const t = using; if (!t) return closing; if (reason) why.set(t.task, reason);
    // The next one only starts once this window is really gone.
    closing = away(t, force).catch(() => {}).then(() => { if (using === t) using = null; next(); d.changed(); }); (t as any).over = true; d.changed(); return closing;
  }
  const mine = (task: number) => using?.task === task && !(using as any).over ? using : null;
  const watch = setInterval(() => {
    if (!using || (using as any).over || using.calls) return; const now = Date.now();
    if (now - using.last > idleMs) void release('You did not use Studio for a while, so it was closed. Call open_studio if you still need it.');
    else if (waiting.length && now - using.since > turnMs) void release('Another agent was waiting, so your turn in Studio ended. Call open_studio to get in line again if you still need it.');
  }, Math.min(5000, idleMs / 2)); watch.unref();
  return {
    available: d.found ?? (() => !!studioFolder()),
    state: (): DeskState => ({ using: using && brief(using), waiting: waiting.map(brief) }),
    /** Waits until it is this agent's turn, then opens its version. Called again, it opens the newest version instead. */
    async open(seat: Seat, build: () => Promise<string>) {
      if (barred.has(seat.task)) throw new Error('The owner took Studio back. Finish without it, and say in your summary what you could not test.');
      why.delete(seat.task);
      if (!mine(seat.task)) { await new Promise<void>((go, no) => { waiting.push({ ...seat, since: Date.now(), go, no }); if (!using) next(); d.changed(); }); d.changed(); }
      const t = mine(seat.task)!; t.calls++; const still = () => { if (mine(seat.task) !== t) throw new Error(why.get(seat.task) ?? 'Studio was closed.'); };
      try {
        if (t.window) await away(t); still();
        const file = await build(); still(); t.file = file; t.link = await (d.connect ?? connectStudio)(); still(); t.window = (d.start ?? startStudio)(file); const name = basename(file).toLowerCase(), until = Date.now() + (d.openMs ?? 90_000);
        while (!t.id) {
          still(); if (!t.window.alive()) throw new Error('Studio closed again while it was starting.'); if (Date.now() > until) throw new Error(HELP);
          const said = await t.link.call('list_roblox_studios', {}, 15_000).catch(() => []), text = said.map((x) => x.type === 'text' ? x.text : '').join('') || '{}';
          // Only the window with exactly our own file in it. The owner's windows are never matched.
          try { t.id = (JSON.parse(text).studios ?? []).find((s: any) => typeof s.file === 'string' && basename(s.file).toLowerCase() === name)?.id; } catch { /* not ready yet */ }
          if (!t.id) await wait(d.connect ? 10 : 1000);
        }
        still();
      } catch (e) { if (mine(seat.task) === t) await release(undefined); else await away(t, true); throw e; }
      finally { t.calls--; t.last = Date.now(); }
    },
    async call(task: number, name: string, args: object, ms?: number) {
      const t = mine(task); if (!t?.id) throw new Error(why.get(task) ?? 'Call open_studio first.');
      if (!t.window!.alive()) { void release(); throw new Error('The Studio window was closed. Call open_studio if you still need it.'); }
      t.calls++; try { return await t.link!.call(name, { ...args, studio_id: t.id }, ms); } catch (e) { if (mine(task) !== t) throw new Error(why.get(task) ?? 'Studio was closed.'); throw e; } finally { t.calls--; t.last = Date.now(); }
    },
    /** The agent is done with Studio, or stopped altogether. */
    async leave(task: number) {
      for (let i = waiting.length; i--;) if (waiting[i].task === task) { waiting.splice(i, 1)[0].no(new Error('Stopped')); d.changed(); }
      if (mine(task)) await release();
    },
    /** A new run of an agent may use Studio again, whatever happened in the one before. */
    fresh(task: number) { barred.delete(task); why.delete(task); },
    /** The owner takes Studio back. This agent finishes without it. */
    free() { if (!using) return; barred.add(using.task); void release('The owner took Studio back. Finish without it, and say in your summary what you could not test.', true); },
    async shutdown() { clearInterval(watch); for (const w of waiting.splice(0)) w.no(new Error('Stopped')); if (using) await release('Stopped', true); },
  };
}
export type Desk = ReturnType<typeof studioDesk>;
export const deskFile = (dataDir: string, task: number) => join(dataDir, 'builds', `agent-test-${task}-${Math.random().toString(36).slice(2, 8)}.rbxl`);
