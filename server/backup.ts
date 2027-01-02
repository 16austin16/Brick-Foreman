// Copies of everything the app and its games need, once a day, in a folder the owner chose.
// Every backup is a whole folder that can be opened by hand. A file that did not change since the backup before is not copied again: it is that
// same file under a second name (a hard link), so it takes no room. That is why the files in a backup are read-only.
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statfsSync, statSync, writeFileSync } from 'node:fs';
import { chmod, copyFile, link, mkdir, open, readdir, rename, rm, rmdir, stat, statfs, unlink } from 'node:fs/promises';
import { basename, isAbsolute, join, parse, relative, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { branchOf } from './git.ts';
import { slug } from './slug.ts';

/** One thing that can be brought back by itself: the app's own data, or the folder of a game. */
export interface Part { what: 'app' | number; name: string; /** Where it was. */ path: string; /** Its folder in the backup. */ dir: string }
export interface Backup { name: string; at: number; /** day: made by itself or with the button. before: what was there right before something was brought back. */ kind: 'day' | 'before'; files: number; bytes: number; /** What had to be copied, because the rest was in the backup before. */ copied: number; parts: Part[]; /** What a program had open, so it is missing. */ missed: string[]; /** What the drive itself could not read. Older backups do not have the list. */ damaged?: string[] }
interface Marker extends Backup { app: 'Brick Foreman'; home: string; done: boolean }
export interface Running { doing: string; done: number; /** 0: not known yet. */ total: number }
export interface Restored { at: number; /** When the backup was made. */ from: number; error: string; missed: string[] }
export interface Backups { folder: string; on: boolean; running: Running | null; error: string; list: Backup[]; /** A folder worth offering, and how much is free there. */ idea: { folder: string; free: number } | null; /** What shares a drive with the backups, so a broken drive would take both. */ sameDrive: string; restored: Restored | null }
interface Where { dataDir: string; libraryDir: string; gamesDir: string }
interface Order { folder: string; name: string; parts: (string | number)[] }

export const FOLDER = 'Brick Foreman backups';
const DAY = 86_400_000, NAME = /^Brick Foreman \d{4}-\d\d-\d\d \d\d-\d\d-\d\d$/, GB = 1e9;
/** In the data folder, but made again by itself, locked to this Windows user, or a backup already. What agents are working on (work) goes in another way. */
const OWN = new Set(['friends', 'local', 'work', 'window', 'builds', 'tools', 'codex', 'gemini', 'backups', 'updates', 'app.log', 'window.json', 'backup.json', 'restore.json', 'restored.json', 'maker.db', 'maker.db-wal', 'maker.db-shm', 'maker.db.new']);
const leftOut = (name: string) => OWN.has(name) || /\.bin$/.test(name);
const read = <T>(f: string): T | null => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
const write = (f: string, v: unknown) => { writeFileSync(`${f}.new`, JSON.stringify(v, null, 1)); renameSync(`${f}.new`, f); };
const within = (a: string, b: string) => { const r = relative(a, b); return !r || (!r.startsWith('..') && !isAbsolute(r)); };
const same = (a: string, b: string) => resolve(a).toLowerCase() === resolve(b).toLowerCase();
const drive = (p: string) => parse(resolve(p)).root.toLowerCase();
const gone = (e: any) => e?.code === 'ENOENT', held = (e: any) => ['EBUSY', 'EPERM', 'EACCES', 'UNKNOWN'].includes(e?.code);
/** The drive says no: a damaged place on it, or a cable. */
const broken = (e: any) => e?.code === 'EIO';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const size = (n: number) => n >= GB ? `${(n / GB).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`;

interface File { rel: string; size: number; mtime: number }
/** Everything in a folder; links to other places are not followed. */
async function walk(root: string, skip: (rel: string) => boolean = () => false) {
  const files: File[] = [], dirs: string[] = [], shut: string[] = [], bad: string[] = [], todo = ['']; let open = 0;
  const one = async (at: string) => { for (const e of await readdir(join(root, at), { withFileTypes: true }).catch((x) => { if (held(x) && at) shut.push(join(root, at)); else if (broken(x) && at) bad.push(join(root, at)); else if (!gone(x)) throw x; return []; })) { const rel = at ? `${at}/${e.name}` : e.name; if (skip(rel)) continue;
    if (e.isDirectory()) { dirs.push(rel); todo.push(rel); } else if (e.isFile()) { const s = await stat(join(root, rel)).catch((x) => { if (broken(x)) bad.push(join(root, rel)); else if (!gone(x)) throw x; return null; }); if (s) files.push({ rel, size: s.size, mtime: s.mtimeMs }); } } };
  await Promise.all(Array.from({ length: 12 }, async () => { for (;;) { const at = todo.pop(); if (at === undefined) { if (!open) return; await wait(2); continue; } open++; try { await one(at); } finally { open--; } } }));
  return { files, dirs, shut, bad };
}
async function these(root: string, names: string[]) {
  const files: File[] = [], dirs = new Set<string>(); for (const rel of names) { const s = await stat(join(root, rel)).catch(() => null); if (!s?.isFile()) continue; files.push({ rel, size: s.size, mtime: s.mtimeMs }); const at = rel.split('/').slice(0, -1).join('/'); if (at) dirs.add(at); }
  return { files, dirs: [...dirs], shut: [] as string[], bad: [] as string[] };
}
/** Not changed since. Two versions of a game can be saved within a second and have files of the same size, so the time has to be the very same.
 *  Loose is for asking whether a copy made a moment ago is there: some drives remember times only to two seconds. */
const equal = (a: { size: number; mtime: number }, b: { size: number; mtimeMs: number }, loose = false) => a.size === b.size && Math.abs(a.mtime - b.mtimeMs) < (loose ? 2001 : 1);
async function each<T>(list: T[], many: number, fn: (x: T) => Promise<void>) { let i = 0, bad: unknown; await Promise.all(Array.from({ length: many }, async () => { while (!bad && i < list.length) try { await fn(list[i++]); } catch (e) { bad ??= e; } })); if (bad) throw bad; }
const git = (dir: string, ...args: string[]) => new Promise<string>((ok, no) => execFile('git', ['-c', 'safe.directory=*', '--no-optional-locks', ...args], { cwd: dir, windowsHide: true, timeout: 180_000, maxBuffer: 6e7 }, (e, out) => e ? no(e) : ok(out)));
/** An agent's folder is a copy of the game, and the game's history has nearly all of it. Only what is new or changed in it counts. */
interface Unfinished { task: number; game: number; deleted: string[] }
async function changedIn(dir: string) { const list = async (...a: string[]) => (await git(dir, 'ls-files', '-z', ...a)).split('\0').filter(Boolean), deleted = await list('--deleted'), not = new Set(deleted); return { files: [...new Set([...await list('--modified'), ...await list('--others')])].filter((f) => !not.has(f) && !f.endsWith('/')), deleted }; }

const markerOf = (folder: string, name: string) => { const m = NAME.test(name) ? read<Marker>(join(folder, name, 'backup.json')) : null; return m?.app === 'Brick Foreman' ? { ...m, name } : null; };
/** The finished backups in a folder, newest first. */
export function backupsIn(folder: string): (Backup & { home: string })[] {
  let names: string[] = []; try { names = readdirSync(folder); } catch { return []; }
  return names.map((n) => markerOf(folder, n)).filter((m) => m?.done).map((m) => m!).sort((a, b) => b.at - a.at);
}
/** All of the last two days, one for each of the last 7 days, and one for each of the 4 weeks before that. What was there before something was brought back: the last 3. */
export function tooOld(list: { name: string; at: number; kind: Backup['kind'] }[]): string[] {
  const newest = Math.max(...list.map((x) => x.at)), days = new Map<string, string>(), weeks = new Map<number, string>(), day = (at: number) => new Date(at).toDateString(), keep = new Set(list.filter((x) => x.kind === 'before').sort((a, b) => b.at - a.at).slice(0, 3).map((x) => x.name));
  for (const b of list.filter((x) => x.kind === 'day').sort((a, b) => b.at - a.at)) {
    if (newest - b.at < 2 * DAY) keep.add(b.name); if (days.has(day(b.at))) continue; if (days.size < 7) { days.set(day(b.at), b.name); keep.add(b.name); continue; }
    const w = Math.floor((b.at / DAY + 4) / 7); if (weeks.has(w)) continue; if (weeks.size < 4) { weeks.set(w, b.name); keep.add(b.name); } else break;
  }
  return list.filter((b) => !keep.has(b.name)).map((b) => b.name);
}

/** Makes one backup. The database is copied first, so it never names something the game folders do not have yet. */
export async function make(w: Where, folder: string, kind: Backup['kind'], tell: (r: Running) => void, now = Date.now()): Promise<Backup> {
  const local = new Date(now - new Date(now).getTimezoneOffset() * 60_000).toISOString().slice(0, 19).replace('T', ' ').replaceAll(':', '-'), name = `Brick Foreman ${local}`, to = join(folder, name), mine = backupsIn(folder).filter((b) => same(b.home, w.dataDir)), before = mine[0];
  // What an earlier try left behind when the app was closed in the middle of it.
  for (const n of readdirSync(folder)) { const m = markerOf(folder, n); if (m && !m.done && same(m.home, w.dataDir)) await rm(join(folder, n), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
  if (existsSync(to)) throw new Error('There is a backup from this very second already');
  mkdirSync(to); const marker: Marker = { app: 'Brick Foreman', home: w.dataDir, done: false, name, at: now, kind, files: 0, bytes: 0, copied: 0, parts: [], missed: [], damaged: [] }, f = join(to, 'backup.json'); write(f, marker);
  try {
    tell({ doing: 'Saving the chats, tasks and settings', done: 0, total: 0 });
    mkdirSync(join(to, 'app', 'data'), { recursive: true }); const snap = join(to, 'app', 'data', 'maker.db');
    const db = new DatabaseSync(join(w.dataDir, 'maker.db'), { readOnly: true }); let games: { id: number; name: string; path: string }[], tasks: Map<number, number>; try { db.exec('PRAGMA busy_timeout=5000'); db.prepare('VACUUM INTO ?').run(snap); games = db.prepare('SELECT id, name, path FROM games ORDER BY id').all() as any; tasks = new Map((db.prepare('SELECT id, game_id FROM tasks').all() as any[]).map((t) => [t.id, t.game_id])); } finally { db.close(); }
    const copy = new DatabaseSync(snap, { readOnly: true }); try { if ((copy.prepare('PRAGMA quick_check').get() as any)?.quick_check !== 'ok') throw new Error('The copy of the chats and tasks is damaged'); } finally { copy.close(); }
    await chmod(snap, 0o444); marker.files++; marker.bytes += statSync(snap).size; marker.copied += statSync(snap).size;
    marker.parts.push({ what: 'app', name: 'Chats, tasks and library', path: w.dataDir, dir: 'app' });
    const jobs: { from: string; rel: string; skip?: (rel: string) => boolean; git?: boolean; only?: string[] }[] = [{ from: w.dataDir, rel: 'app/data', skip: leftOut }, { from: w.libraryDir, rel: 'app/library' }];
    for (const g of games) { if (!existsSync(g.path)) { marker.missed.push(`The folder of ${g.name} (${g.path}) was not there`); continue; } const dir = `games/${g.id}-${slug(g.name) || 'game'}`; marker.parts.push({ what: g.id, name: g.name, path: g.path, dir }); jobs.push({ from: g.path, rel: dir, git: existsSync(join(g.path, '.git', 'objects')) }); }
    const work = join(w.dataDir, 'work'), half: typeof jobs = []; await mkdir(join(to, 'app', 'unfinished'), { recursive: true });
    for (const e of existsSync(work) ? await readdir(work, { withFileTypes: true }) : []) {
      if (e.isFile()) { half.push({ from: work, rel: 'app/unfinished', only: [e.name] }); continue; } const id = Number(e.name), game = tasks.get(id); if (!e.isDirectory() || game === undefined || !existsSync(join(work, e.name, '.git'))) continue;
      const c = await changedIn(join(work, e.name)).catch(() => null); if (!c) { marker.missed.push(`Unfinished work of task ${id}`); continue; }
      write(join(to, 'app', 'unfinished', `${id}.json`), { task: id, game, deleted: c.deleted } satisfies Unfinished); half.push({ from: join(work, e.name), rel: `app/unfinished/${id}`, only: c.files });
    }
    // A game's versions are saved while this runs: with the names first and what they stand for after them, nothing is ever missing.
    const order = [...half, ...jobs].flatMap((j) => j.git ? [{ ...j, skip: (rel: string) => rel === '.git/objects' }, { from: join(j.from, '.git', 'objects'), rel: `${j.rel}/.git/objects` }] : [j]);
    let done = 0, total = 0; const guess = before?.files ?? 0;
    for (const j of order) {
      if (!existsSync(j.from)) continue; const label = j.rel.startsWith('app') ? 'Chats, tasks and library' : games.find((g) => j.rel.startsWith(`games/${g.id}-`))?.name ?? '';
      tell({ doing: `${label}: looking for what changed`, done, total: Math.max(guess, total) }); const { files, dirs, shut, bad } = j.only ? await these(j.from, j.only) : await walk(j.from, j.skip); marker.missed.push(...shut); marker.damaged!.push(...bad); total += files.length;
      const into = join(to, j.rel), old = before && join(folder, before.name, j.rel), sum = files.reduce((n, x) => n + x.size, 0);
      if (!before) { const s = await statfs(folder); if (Number(s.bavail) * Number(s.bsize) < sum + GB) throw new Error(`${size(sum)} are needed for ${label}, but only ${size(Number(s.bavail) * Number(s.bsize))} are free in ${folder}`); }
      await mkdir(into, { recursive: true }); for (const x of dirs) await mkdir(join(into, x), { recursive: true });
      await each(files, 4, async (x) => {
        const from = join(j.from, x.rel), at = join(into, x.rel), last = old && await stat(join(old, x.rel)).catch(() => null);
        const linked = last && equal(x, last) && await link(join(old!, x.rel), at).then(() => true, () => false); // a drive without hard links gets whole copies
        if (!linked) try { await keep(from, at); marker.copied += x.size; } catch (e) { 
          if (gone(e) && !existsSync(from)) { if (!existsSync(j.from)) throw new Error(`${j.from} cannot be reached any more. Is its drive still connected?`); done++; return; } // deleted meanwhile, but not a whole drive
          if (broken(e) && !await canWrite(to)) throw new Error(`The drive of ${folder} has an error and could not be written to. Choose a folder on another drive`);
          if (!held(e) && !broken(e)) throw e; (broken(e) ? marker.damaged! : marker.missed).push(from); done++; return;
        }
        marker.files++; marker.bytes += x.size; if (++done % 200 === 0) tell({ doing: `${label}: ${x.rel}`, done, total: Math.max(guess, total) });
      });
    }
    for (const j of jobs.filter((j) => j.git)) { const label = games.find((g) => j.rel.startsWith(`games/${g.id}-`))?.name; tell({ doing: `${label}: checking the version history`, done, total: Math.max(total, done) }); await git(join(to, j.rel), 'rev-list', '--objects', '--all', '--quiet').catch((e) => { if (e.code !== 'ENOENT' && !e.killed) marker.missed.push(`The version history of ${label} is not complete in this backup`); }); }
    marker.done = true; write(f, marker);
  } catch (e) { await rm(to, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {}); throw e; }
  // Only its own: another copy of the app may use the same folder.
  for (const n of tooOld([marker, ...mine])) await rm(join(folder, n), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
  const { app: _a, home: _h, done: _d, ...b } = marker; return b;
}
/** Whether an error while copying came from the other side. */
async function canWrite(dir: string) { const f = join(dir, 'try.tmp'); try { const h = await open(f, 'w'); try { await h.writeFile(Buffer.alloc(65_536, 1)); await h.sync(); } finally { await h.close(); } return true; } catch { return false; } finally { await rm(f, { force: true }).catch(() => {}); } }
/** Copies a file that may be written to at the same time. */
async function keep(from: string, at: string) {
  for (let i = 0; ; i++) try {
    const a = await stat(from); await copyFile(from, at); const b = await stat(from), c = await stat(at); if (a.mtimeMs === b.mtimeMs && a.size === b.size && c.size === a.size) return await chmod(at, 0o444); if (i >= 3) throw Object.assign(new Error(`${from} keeps changing`), { code: 'EBUSY' }); await wait(300);
  } catch (e) { await chmod(at, 0o666).then(() => unlink(at)).catch(() => {}); if (!held(e) || i >= 3) throw e; await wait(300); }
}

/** Makes a folder the same as its copy, or with add only puts in what the copy has. What the copy does not have is only deleted when `safe` has it, so nothing is lost for good. */
async function same2(from: string, to: string, safe: string, skip: ((rel: string) => boolean) | undefined, step: (rel: string) => void, add = false) {
  const want = await walk(from, skip), have = new Map((existsSync(to) ? (await walk(to, skip)).files : []).map((f) => [f.rel.toLowerCase(), f])), missed: string[] = [];
  await mkdir(to, { recursive: true }); for (const x of want.dirs) await mkdir(join(to, x), { recursive: true });
  await each(want.files, 8, async (x) => { step(x.rel); const h = have.get(x.rel.toLowerCase()); have.delete(x.rel.toLowerCase()); if (h && h.rel === x.rel && equal(x, { size: h.size, mtimeMs: h.mtime })) return; const at = join(to, x.rel), half = `${at}.bf-new`;
    for (let i = 0; ; i++) try { await copyFile(join(from, x.rel), half); await chmod(half, 0o666); if (h) await chmod(join(to, h.rel), 0o666).catch(() => {}); await rename(half, at); return; } catch (e) { if (!held(e) || i >= 9) { await rm(half, { force: true }).catch(() => {}); throw Object.assign(new Error(held(e) ? `${at} is open in another program` : (e as Error).message), { code: (e as any).code }); } await wait(300); } });
  if (add) return missed; for (const h of have.values()) { const at = join(to, h.rel), s = await stat(join(safe, h.rel)).catch(() => null); if (!s || !equal(h, s, true)) { missed.push(at); continue; } await chmod(at, 0o666).then(() => unlink(at)).catch((e) => { if (!gone(e)) missed.push(at); }); }
  const dirs = new Set(want.dirs.map((x) => x.toLowerCase())); for (const x of (await walk(to, skip)).dirs.sort((a, b) => b.length - a.length)) if (!dirs.has(x.toLowerCase())) await rmdir(join(to, x)).catch(() => {}); // only empty ones go
  return missed;
}
const orderFile = (w: Where) => join(w.dataDir, 'restore.json'), resultFile = (w: Where) => join(w.dataDir, 'restored.json');
export const restoring = (w: Where) => existsSync(orderFile(w));
/** Brings back what the owner chose, before the app opens its data. What is there now goes into a backup first, and comes back when anything fails. */
export async function bringBack(w: Where, tell: (r: Running) => void): Promise<Restored | null> {
  const o = read<Order>(orderFile(w)); if (!o) { rmSync(orderFile(w), { force: true }); return null; } let from = 0, saved: Backup | null = null, missed: string[] = [];
  const end = (error: string) => { const r: Restored = { at: Date.now(), from, error, missed }; write(resultFile(w), r); rmSync(orderFile(w), { force: true }); return r; };
  try {
    const m = markerOf(o.folder, o.name); if (!m?.done) throw new Error('The backup is not there any more'); from = m.at;
    const parts = m.parts.filter((p) => o.parts.includes(p.what)); if (!parts.length) throw new Error('Nothing was chosen');
    // The folder of a game is where the app has it now. On another PC its old drive may not exist.
    const now = new Map<number, string>(); if (existsSync(join(w.dataDir, 'maker.db'))) { const db = new DatabaseSync(join(w.dataDir, 'maker.db')); try { for (const g of db.prepare('SELECT id, path FROM games').all() as any[]) now.set(g.id, g.path); } catch { /* a new one */ } finally { db.close(); } }
    const target = (p: Part) => p.what === 'app' ? '' : [parts.some((x) => x.what === 'app') ? p.path : now.get(p.what) ?? p.path].map((x) => existsSync(parse(x).root) ? x : join(w.gamesDir, basename(x)))[0];
    saved = await make(w, o.folder, 'before', (r) => tell({ ...r, doing: `Keeping what is there now. ${r.doing}` }));
    const put = async (b: { name: string; parts: Part[] }, safe: Backup, undo = false) => {
      const at = (p: Part, x: { name: string; parts: Part[] }) => join(o.folder, x.name, x.parts.find((y) => y.what === p.what)?.dir ?? 'none'), total = b === m ? m.files : saved!.files; let done = 0; const step = (label: string) => { const now = undo ? 'Putting everything back as it was' : `Bringing back ${label}`; tell({ doing: now, done, total }); return (rel: string) => { if (++done % 200 === 0) tell({ doing: `${now}: ${rel}`, done, total }); }; }, out: string[] = [];
      for (const p of b.parts.filter((p) => parts.some((x) => x.what === p.what))) {
        const src = at(p, b), old = at(p, safe);
        if (p.what !== 'app') { const to = target(parts.find((x) => x.what === p.what)!); const inside = safe.parts.find((x) => x.what === p.what); out.push(...await same2(src, to, inside && same(inside.path, to) ? old : join(o.folder, 'none'), undefined, step(p.name))); continue; }
        out.push(...await same2(join(src, 'data'), w.dataDir, join(old, 'data'), leftOut, step(p.name)), ...await same2(join(src, 'library'), w.libraryDir, join(old, 'library'), undefined, step(p.name)));
        const half = join(w.dataDir, 'maker.db.new'); await copyFile(join(src, 'data', 'maker.db'), half); await chmod(half, 0o666); for (const x of ['maker.db-wal', 'maker.db-shm']) rmSync(join(w.dataDir, x), { force: true }); await rename(half, join(w.dataDir, 'maker.db'));
      }
      return out;
    };
    try { missed = await put(m, saved); } catch (e: any) { await put(saved, m, true); throw new Error(`${e.message}. Everything is as it was before.`); }
    const moved = parts.filter((p) => p.what !== 'app' && !same(target(p), p.path)); if (parts.some((p) => p.what === 'app') && moved.length) { const db = new DatabaseSync(join(w.dataDir, 'maker.db')); try { for (const p of moved) db.prepare('UPDATE games SET path=? WHERE id=?').run(target(p), p.what as number); } finally { db.close(); } }
    // What agents were in the middle of. A folder that is there is newer, so it stays; one that is gone is made again.
    const half = join(o.folder, m.name, 'app', 'unfinished'), work = join(w.dataDir, 'work'); if (parts.some((p) => p.what === 'app') && existsSync(half)) for (const n of readdirSync(half)) {
      const from = join(half, n), to = join(work, n); if (/\.(vforge|blend)$/.test(n)) { if (!existsSync(to)) { mkdirSync(work, { recursive: true }); await copyFile(from, to); await chmod(to, 0o666); } continue; }
      const u = /^\d+\.json$/.test(n) ? read<Unfinished>(from) : null, dir = u && join(work, String(u.task)), game = u && parts.find((p) => p.what === u.game); if (!u || !dir || !game || existsSync(dir)) continue;
      try { tell({ doing: `Making the folder of task ${u.task} again`, done: 0, total: 0 }); await git(target(game), 'worktree', 'prune'); await git(target(game), 'worktree', 'add', '--force', dir, branchOf(u.task)); for (const x of u.deleted) if (within(dir, join(dir, x))) rmSync(join(dir, x), { force: true }); await same2(join(half, String(u.task)), dir, dir, undefined, () => {}, true); }
      catch { missed.push(`Unfinished work of task ${u.task}. Its files are in ${join(half, String(u.task))}`); }
    }
    return end('');
  } catch (e: any) { return end(e.message); }
}

export function backups(d: Where & { changed: () => void; games: () => { id: number; path: string }[]; /** Closes the app and opens it again. */ again: () => void; every?: number; hours?: number }) {
  const file = join(d.dataDir, 'backup.json'), set = { folder: '', error: '', tried: 0, ...read<{ folder: string; error: string; tried: number }>(file) }; let running: Running | null = null, timer: NodeJS.Timeout | undefined, idea: Backups['idea'] = null, told = 0;
  const save = () => write(file, set), own = () => set.folder ? backupsIn(set.folder).filter((b) => same(b.home, d.dataDir)) : [], last = () => own().find((b) => b.kind === 'day')?.at ?? 0;
  const tell = (r: Running) => { const first = !running; running = r; if (first || Date.now() - told > 400) { told = Date.now(); d.changed(); } };
  async function run() {
    if (running || !set.folder) return; tell({ doing: 'Starting', done: 0, total: 0 }); set.tried = Date.now(); set.error = '';
    try { if (!existsSync(parse(set.folder).root)) throw new Error(`The drive of ${set.folder} is not connected`); mkdirSync(set.folder, { recursive: true }); await make(d, set.folder, 'day', tell); }
    catch (e: any) { set.error = e.code === 'ENOSPC' ? `There is no more room in ${set.folder}` : e.message; } finally { running = null; save(); d.changed(); }
  }
  const look = () => { if (set.folder && !running && Date.now() - last() > (d.hours ?? 22) * 3_600_000 && Date.now() - (set.error ? set.tried : 0) > 3_600_000) void run(); };
  /** The drive with the most room that holds neither the app's data nor a game. */
  async function think() {
    const used = new Set([d.dataDir, ...d.games().map((g) => g.path)].map(drive)), all = await Promise.all([...'CDEFGHIJKLMNOPQRSTUVWXYZ'].map((l) => `${l}:\\`).filter((r) => !used.has(r.toLowerCase())).map((r) => Promise.race([statfs(r).then((s) => ({ folder: join(r, FOLDER), free: Number(s.bavail) * Number(s.bsize) }), () => null), wait(1500).then(() => null)])));
    idea = all.filter((x) => x && x.free > 20 * GB).sort((a, b) => b!.free - a!.free)[0] ?? null; d.changed();
  }
  return {
    info(): Backups {
      const at = set.folder && drive(set.folder), shares = !at ? [] : [...(drive(d.dataDir) === at ? ['the app\'s own data'] : []), ...(d.games().some((g) => drive(g.path) === at) ? ['a game'] : [])];
      return { folder: set.folder, on: !!set.folder, running, error: set.error, list: set.folder ? backupsIn(set.folder).map(({ name, at, kind, files, bytes, copied, parts, missed, damaged }) => ({ name, at, kind, files, bytes, copied, parts, missed, damaged: damaged ?? [] })) : [], idea: set.folder ? null : idea, sameDrive: shares.join(' and '), restored: read<Restored>(resultFile(d)) };
    },
    /** '' turns it off; the backups that are there stay. */
    choose(folder: string) {
      if (running) throw new Error('A backup is being made. Wait until it is done.'); if (!folder) { set.folder = ''; set.error = ''; save(); d.changed(); return void think(); }
      if (!isAbsolute(folder) || !existsSync(parse(folder).root)) throw new Error('Choose a folder that exists'); folder = resolve(folder); if (basename(folder) !== FOLDER && !backupsIn(folder).length) folder = join(folder, FOLDER);
      for (const x of [d.dataDir, d.libraryDir, ...d.games().map((g) => g.path)]) if (within(x, folder) || within(folder, x)) throw new Error('Backups cannot be inside a game or the app\'s own data. Choose another folder.');
      mkdirSync(folder, { recursive: true }); set.folder = folder; set.error = ''; set.tried = 0; save(); d.changed(); look();
    },
    run() { if (!set.folder) throw new Error('Choose a folder for the backups first'); if (running) throw new Error('A backup is being made already'); void run(); },
    restore(name: string, parts: (string | number)[]) {
      if (running) throw new Error('A backup is being made. Wait until it is done.'); const b = set.folder ? backupsIn(set.folder).find((x) => x.name === name) : null; if (!b) throw new Error('This backup is not there any more');
      if (!parts.length || !parts.every((p) => b.parts.some((x) => x.what === p))) throw new Error('Choose what to bring back'); if (!parts.includes('app')) { const have = d.games().map((g) => g.id); if (!parts.every((p) => have.includes(p as number))) throw new Error('A game that is not in the app any more can only be brought back together with the chats and tasks'); }
      const free = statfsSync(d.dataDir); if (Number(free.bavail) * Number(free.bsize) < GB) throw new Error('There is too little room on the drive of the app');
      rmSync(resultFile(d), { force: true }); write(orderFile(d), { folder: set.folder, name, parts } satisfies Order); d.again();
    },
    /** The note about what was brought back was read. */
    seen() { rmSync(resultFile(d), { force: true }); d.changed(); },
    busy: () => !!running, look, done: async () => { while (running) await wait(20); },
    start() { timer = setInterval(look, d.every ?? 600_000); timer.unref(); setTimeout(look, 120_000).unref(); void think(); }, stop() { clearInterval(timer); },
  };
}
