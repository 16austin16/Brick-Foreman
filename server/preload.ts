// Uploads approved models from a Studio window of the app's own, so that they are on Roblox before the owner opens their place.
import { execFile } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Desk } from './desk.ts';
import { luaText } from './testplace.ts';

export interface Missing { /** What the plugin calls the game. */ game: string; url: string; key: string; group?: number; user?: number; todo: { model: string; part: string; name: string; image: boolean }[] }
export interface Uploading { game: number; done: number; total: number; /** Roblox asked to go slower. */ slow: boolean }
interface Deps {
  desk: Pick<Desk, 'open' | 'call' | 'leave' | 'available' | 'barred' | 'fresh' | 'room' | 'state'>; rojo: () => string | undefined; dataDir: string; on: () => boolean; games: () => { id: number; name: string }[];
  /** What is not on Roblox yet, or null when there is nothing or it is not known. */ missing: (id: number) => Promise<Missing | null>;
  /** The owner has the place open, so its plugin does this. */ connected: (id: number) => boolean; changed: () => void; every?: number; poll?: number;
}
/** The plugin's own code for uploading, so that both do it the same way. */
export function preloadScript(m: Missing) {
  const file = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8').replaceAll('\r', ''), part = /-- uploads: start\n([\s\S]*?)-- shapes: end/.exec(file('./studio-plugin.luau'))![1];
  return file('./preload.luau').replace('__UPLOADS__', () => part).replace('__WORK__', () => luaText(JSON.stringify(m)));
}
const SHARE = 5 * 60_000, PAUSE = 30 * 60_000, CALM = new Error('Not needed now');
export function preload(d: Deps) {
  let now: Uploading | null = null, looking = false, ended = false, up = false; const later = new Map<number, { what: string; until: number }>(), wrong = new Map<number, string>(), wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const seat = (id: number) => -id; // tasks count up from 1, so this is never one of an agent
  async function run(g: { id: number; name: string }, m: Missing): Promise<{ failed: number; why: string }> {
    const task = seat(g.id), dir = join(d.dataDir, 'builds', `uploads-${g.id}`), file = join(d.dataDir, 'builds', `uploading-${g.id}-${Math.random().toString(36).slice(2, 8)}`); let last = { failed: 0, why: '' }, told = false; const since = Date.now();
    now = { game: g.id, done: 0, total: m.todo.length, slow: false }; d.changed();
    try {
      await d.desk.open({ task, title: 'Uploading approved models', who: 'Brick Foreman', game: g.id, gameName: g.name }, async () => {
        if (ended || !d.on() || d.connected(g.id)) throw CALM; up = true; // it may have waited for room
        mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, 'default.project.json'), JSON.stringify({ name: 'Uploads', tree: { $className: 'DataModel', Workspace: { $className: 'Workspace' } } }));
        const rojo = d.rojo(); if (!rojo) throw new Error('Rojo is not set up yet'); await new Promise<void>((ok, no) => execFile(rojo, ['build', dir, '-o', `${file}.rbxl`], { windowsHide: true, timeout: 60_000 }, (e) => e ? no(e) : ok()));
        writeFileSync(`${file}.luau`, preloadScript(m)); return { path: `${file}.rbxl`, script: `${file}.luau` };
      });
      for (let quiet = 0, before = ''; ;) {
        const stop = !told && (ended || !d.on() || d.connected(g.id) || (Date.now() - since > SHARE && d.desk.state().waiting.length > 0)); // agents that wait for room go first after a while if (stop) told = true;
        const said = (await d.desk.call(task, 'execute_luau', { datamodel_type: 'Edit', timeout: 5, code: `local s = game:GetService("ServerStorage") ${stop ? 's:SetAttribute("BrickForemanStop", true) ' : ''}return s:GetAttribute("BrickForemanUpload") or ""` }, 15_000)).map((x) => x.type === 'text' ? x.text : '').join('');
        const s = /\{.*\}/s.exec(said)?.[0]; if (s) { const v = JSON.parse(s); last = { failed: v.failed, why: v.why }; if (now.done !== v.done || now.slow !== v.slow) { now = { ...now, done: v.done, slow: v.slow }; d.changed(); } if (v.over) return last; }
        quiet = said === before ? quiet + 1 : 0; before = said; if (quiet * (d.poll ?? 3000) > 11 * 60_000) throw new Error('Nothing was uploaded for a while'); // Roblox may ask to wait for up to ten minutes
        await wait(d.poll ?? 3000);
      }
    } finally { await d.desk.leave(task); up = false; for (const x of [dir, `${file}.rbxl`, `${file}.luau`]) rmSync(x, { recursive: true, force: true, maxRetries: 5 }); now = null; d.changed(); }
  }
  async function look() {
    if (looking || ended || !d.on() || !d.desk.available()) return; looking = true;
    try {
      for (const g of d.games()) {
        if (ended || !d.on() || d.connected(g.id)) continue; const m = await d.missing(g.id).catch(() => null); if (!m) { wrong.delete(g.id); later.delete(g.id); continue; }
        const what = m.todo.map((x) => x.part).sort().join(), old = later.get(g.id); if (old?.what === what && Date.now() < old.until) continue;
        if (d.desk.barred(seat(g.id))) { if (old?.what === what) continue; d.desk.fresh(seat(g.id)); } // the owner closed the window: only something new opens it again
        if (!d.desk.room()) return;
        const hold = (why: string) => { later.set(g.id, { what, until: Date.now() + PAUSE }); if (why) wrong.set(g.id, why); };
        try { const r = await run(g, m); wrong.delete(g.id); if (r.why) { const left = await d.missing(g.id).catch(() => null); later.set(g.id, { what: left?.todo.map((x) => x.part).sort().join() ?? '', until: Date.now() + PAUSE }); wrong.set(g.id, r.why); } }
        catch (e: any) { if (e !== CALM) hold(d.desk.barred(seat(g.id)) ? '' : e.message); }
      }
    } finally { looking = false; d.changed(); }
  }
  const watch = setInterval(() => void look(), d.every ?? 15_000); watch.unref();
  return { look, stop() { ended = true; clearInterval(watch); }, busy: () => !!now, /** The plugin waits until this is over, so that nothing is uploaded twice. */ holds: (id: number) => up && now?.game === id,
    state: (): { uploading: Uploading | null; wrong: { game: number; why: string }[] } => ({ uploading: now, wrong: [...wrong].map(([game, why]) => ({ game, why })) }) };
}
