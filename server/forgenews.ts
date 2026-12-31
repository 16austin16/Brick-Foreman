// Is there a newer Vertex Forge? The app shows a notice and the orchestrator recommends it, once for each version. Installing stays the owner's click in Vertex Forge.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Db } from './db.ts';
import { forgeVersion } from './programs.ts';

/** For the app's pages. */
export interface ForgeInfo { now: string; update: ForgeUpdate | null; /** They put the notice away. It stays in Settings. */ later: boolean; /** Tasks that would be cut off now. */ busy: string[]; /** It has to be closed and opened to use the files it has. */ restart: boolean }
export interface ForgeUpdate { /** What is installed. */ now: string; next: string; /** What the release page says about it. */ notes: string }
/** What Vertex Forge itself says, over its bridge or in the file it leaves for when it is closed. Older ones say nothing. */
interface Said { version?: unknown; update?: { version?: unknown; skipped?: unknown; notes?: unknown } | null; /** Its files were replaced, but it still runs the old ones. */ restart_needed?: unknown; checked_at?: unknown; check_automatically?: unknown }
const RELEASES = 'https://api.github.com/repos/16austin16/Vertex-Forge/releases?per_page=30', HOUR = 3_600_000, VERSION = /^\d+\.\d+\.\d+(-[\w.]+)?$/;
/** 0.9.0-beta.9 is before 0.9.0-beta.10, and both are before 0.9.0. */
export function newer(a: string, b: string): boolean {
  const cut = (v: string) => { const [main, ...pre] = v.replace(/^v/, '').split('-'); return [main, pre.join('-')]; }, [am, ap] = cut(a), [bm, bp] = cut(b), order = (x: string, y: string) => x.localeCompare(y, 'en', { numeric: true });
  return (order(am, bm) || (!ap || !bp ? Number(!ap) - Number(!bp) : order(ap, bp))) > 0;
}
export function forgeNews(d: { db: Db; port: number; /** Where the installed one is, and whether modelers use it. */ server: () => string | null; used: () => boolean; ask: (params: object) => Promise<unknown>; open: () => void; busy: () => string[]; changed: () => void; /** To the orchestrator the owner works with. False: there is nobody to tell. */ tell: (u: ForgeUpdate) => boolean; web?: typeof fetch; home?: string; every?: number }) {
  let timer: NodeJS.Timeout | undefined, list: { at: number; all: { version: string; notes: string }[] } | null = null, tried = 0, stale = false, seen: ForgeUpdate | null = null, waits: NodeJS.Timeout | undefined;
  const installed = () => forgeVersion(d.server());
  const said = async (check: boolean): Promise<Said | null> => { const r = await d.ask(check ? { check: true } : {}).catch(() => null); stale = (r as Said | null)?.restart_needed === true; if (r && typeof r === 'object') return r; try { return JSON.parse(readFileSync(join(d.home ?? join(homedir(), '.vertex-forge'), `update-${d.port}.json`), 'utf8')); } catch { return null; } };
  /** Asked twice a day at most, unless the owner wants to know now. */
  async function releases(fresh: boolean) {
    if (list && Date.now() - list.at < (fresh ? HOUR / 12 : 12 * HOUR)) return list.all; if (!fresh && Date.now() - tried < HOUR) return list?.all ?? []; tried = Date.now();
    const r = await (d.web ?? fetch)(RELEASES, { headers: { 'User-Agent': 'brick-foreman' }, signal: AbortSignal.timeout(20_000) }); if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
    const all = (await r.json() as any[]).filter((x) => !x.draft && x.assets?.some((a: any) => /^Vertex-Forge-.*-win-x64\.zip$/.test(a.name))).map((x) => ({ version: String(x.tag_name).replace(/^v/, ''), notes: String(x.body ?? '') })).filter((x) => VERSION.test(x.version)); list = { at: Date.now(), all }; return all;
  }
  /** The newest one there is, when it is newer than the installed one. asked: the owner wants to know, so one they skipped counts too. */
  async function find(asked = false): Promise<ForgeUpdate | null> {
    const now = installed(); if (!now) return null; const s = await said(asked); if (!asked && s?.check_automatically === false) return null; // they do not want to be told
    const theirs = typeof s?.update?.version === 'string' && VERSION.test(s.update.version) ? s.update.version : '', own = typeof s?.update?.notes === 'string' ? s.update.notes : '', recent = typeof s?.checked_at === 'string' && Date.now() - Date.parse(s.checked_at) < 24 * HOUR;
    if (recent && !theirs) return null; let next = theirs, notes = own;
    if (!recent || !own) try { const all = await releases(asked); next = [theirs, ...(recent ? [] : all.map((x) => x.version))].filter(Boolean).reduce((a, b) => !a || newer(b, a) ? b : a, ''); notes = all.find((x) => x.version === next)?.notes ?? (next === theirs ? own : ''); } catch (e) { if (asked && !theirs) throw e; }
    if (!next || !newer(next, now) || (!asked && s?.update?.skipped === true && next === theirs)) return null;
    return { now, next, notes: notes.replace(/\r/g, '').trim().slice(0, 2500) };
  }
  type Kept = 'forge-told' | 'forge-later';
  const kept = (key: Kept) => d.db.get<{ value: string }>('SELECT value FROM settings WHERE key=?', key)?.value ?? '', keep = (key: Kept, v: string) => { d.db.run('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, v); };
  const show = (u: ForgeUpdate | null) => { const was = `${seen?.next}${stale}`; seen = u; if (`${u?.next}${stale}` !== was) d.changed(); };
  async function look() { if (!d.used()) return; let u: ForgeUpdate | null; try { u = await find(); } catch { return; } show(u); if (u && kept('forge-told') !== u.next && d.tell(u)) keep('forge-told', u.next); }
  return {
    info(): ForgeInfo { const now = installed(), update = seen && now && newer(seen.next, now) ? { ...seen, now } : null; return { now, update, later: !!update && kept('forge-later') === update.next, busy: update || stale ? d.busy() : [], restart: stale }; },
    /** The owner's "Check now". */
    async check() { try { show(await find(true)); } catch { throw new Error('GitHub could not be reached. Try again later'); } },
    later() { if (seen) { keep('forge-later', seen.next); d.changed(); } },
    find, look, installed, /** As it said when it was asked last. */ needsRestart: () => stale,
    /** Shows the owner Vertex Forge's own update window. One that is closed, or too old to be asked, is opened, and looks for itself. */
    async open() {
      const busy = d.busy(); if (busy.length) throw new Error(`Still working in Vertex Forge: ${busy.join(', ')}. Updating would cut ${busy.length === 1 ? 'it' : 'them'} off`);
      const was = installed(), end = Date.now() + 30 * 60_000; clearInterval(waits); waits = setInterval(() => { if (installed() !== was) d.changed(); else if (Date.now() < end) return; clearInterval(waits); }, 5000); waits.unref(); // the notice goes when the new one is there
      const r = await d.ask({ check: true, open: true }).catch(() => null) as Said | null; if (!r?.update) d.open();
    },
    start() { setTimeout(() => void look(), 90_000).unref(); timer = setInterval(() => void look(), d.every ?? HOUR); timer.unref(); }, stop() { clearInterval(timer); clearInterval(waits); },
  };
}
export type ForgeNews = ReturnType<typeof forgeNews>;
