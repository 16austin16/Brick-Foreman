// Brings in a game that already exists. The folder stays where it is and the app works in it, so everything in it is copied to a
// backup first, and every copied file is read again and compared before anything is added to the folder.
import { createHash, type Hash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statfsSync, statSync, writeFileSync } from 'node:fs';
import { appendFile, copyFile, mkdir, readdir, stat, utimes } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { newGameId, removedGames, type Db, type Game } from './db.ts';
import { git, gitAddAll } from './git.ts';
import { lastSaid, type Said, type SessionInfo } from './sessions.ts';
import { slug } from './slug.ts';

export type { Said, SessionInfo };
/** Written down with an imported game. */
export interface Imported { /** Where the backup is. */ backup: string; at: number; /** The folder already had its own git history. */ ownGit: boolean; session?: string }
const SETTLED_1 = 'This game existed before Brick Foreman. Read how its code is written and keep to that. The map and other things made in Studio, and large 3D files, are not in the project files: never take them for missing, and say when something could not be tried because of that.';
const SETTLED = `${SETTLED_1} The models it already had are in the owner's place where its own code looks for them, not in ReplicatedStorage.Models; only models made or changed here arrive there.`;
type Kind = 'rojo' | 'folders' | 'place';
export interface Look { folder: string; name: string; files: number; bytes: number; scripts: number; models: number; places: string[]; kind: Kind | null; ownGit: boolean; /** Files agents do not get a copy of. */ left: { files: number; bytes: number }; backup: string; adds: string[]; notes: string[]; problem: string; said: Said[] }
export interface Progress { game: string; step: 'looking' | 'backup' | 'checking' | 'adding' | 'done' | 'failed'; /** What exactly it does now, such as the file it is at. */ doing: string; /** What done and total count. */ unit: 'bytes' | 'files'; done: number; total: number; error: string; gameId: number | null; backup: string }
interface File { rel: string; size: number; mtime: number }

const MB = 1024 * 1024, SERVICES = ['ServerScriptService', 'ServerStorage', 'ReplicatedStorage', 'ReplicatedFirst', 'StarterGui', 'StarterPack', 'Workspace'], PLAYER = ['StarterPlayerScripts', 'StarterCharacterScripts'];
const SCRIPT = /\.luau?$/i, PLACE = /\.rbxlx?$/i, WORDS = new Set(['.lua', '.luau', '.json', '.toml', '.md', '.txt', '.csv', '.yaml', '.yml', '.py', '.js', '.ts']);
/** Never part of a game, or private. Everything still goes into the backup. */
const NEVER = ['node_modules/', '__pycache__/', '.venv/', '.claude/', '.codex/', '.env', '.env.*', '*.rbxl', '*.rbxlx', '*.rbxl.lock', '*.rbxlx.lock']; export const never = (rel: string) => /(^|\/)(node_modules|__pycache__|\.venv|\.claude|\.codex|\.git)\//.test(rel) || /(^|\/)\.env(\.[^/]*)?$/.test(rel) || /\.rbxlx?(\.lock)?$/i.test(rel);
const LIGHT = 300 * MB, BIG = 20 * MB;
/** Studio's own script folders name client scripts differently than Rojo does. Without this Rojo takes them for modules. */
const STUDIO_NAMES = [['local', 'clientScript'], ['legacy', 'legacyServerScript']].flatMap(([word, use]) => ['luau', 'lua'].map((e) => ({ pattern: `*.${word}.${e}`, use, suffix: `.${word}.${e}` })));

/** Windows takes names that differ only in capitals for the same file. */
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const isDir = (p: string) => !!statSync(p, { throwIfNoEntry: false })?.isDirectory(), within = (a: string, b: string) => { const r = relative(a, b); return !r || (!r.startsWith('..') && !isAbsolute(r)); };
const gb = (n: number) => n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`;

async function walk(root: string, stopped: () => boolean) {
  const files: File[] = [], dirs: string[] = [], links: string[] = [], todo = [''];
  const one = async (at: string) => { for (const e of await readdir(join(root, at), { withFileTypes: true })) { const rel = at ? `${at}/${e.name}` : e.name;
    if (e.isSymbolicLink()) links.push(rel); else if (e.isDirectory()) { dirs.push(rel); todo.push(rel); } else if (e.isFile()) { const s = await stat(join(root, rel)); files.push({ rel, size: s.size, mtime: s.mtimeMs }); } } };
  while (todo.length) { if (stopped()) throw new Error('Stopped'); await Promise.all(todo.splice(0, 16).map(one)); }
  return { files: files.sort((a, b) => a.rel < b.rel ? -1 : 1), dirs, links };
}
/** Which files agents do not get: they are too big to copy for every task. */
function heavy(files: File[]) {
  const all = files.filter((f) => !never(f.rel)), light = all.reduce((n, f) => n + f.size, 0) <= LIGHT;
  return all.filter((f) => f.size > BIG || (!light && !(WORDS.has(extname(f.rel).toLowerCase()) && f.size <= MB / 2)));
}
const exact = (rel: string) => `/${rel.replace(/[\\*?[\]]/g, '\\$&').replace(/ $/, '\\ ')}`;

/** The project file for folders named after Roblox's services, as Studio's script sync makes them. */
function projectFor(name: string, folder: string): object | null {
  const base = ['', 'src'].find((b) => [...SERVICES, ...PLAYER, 'StarterPlayer'].some((s) => isDir(join(folder, b, s)))); if (base === undefined) return null;
  const tree: any = { $className: 'DataModel' }, at = (...p: string[]) => [base, ...p].filter(Boolean).join('/');
  for (const s of SERVICES) if (isDir(join(folder, base, s))) tree[s] = { $path: at(s) };
  for (const s of PLAYER) { const p = [[s], ['StarterPlayer', s]].find((x) => isDir(join(folder, base, ...x))); if (p) (tree.StarterPlayer ??= {})[s] = { $path: at(...p) }; }
  return Object.keys(tree).length > 1 ? { name, tree, syncRules: STUDIO_NAMES } : null;
}
const kindOf = (folder: string, places: string[]): Kind | null => existsSync(join(folder, 'default.project.json')) ? 'rojo' : projectFor('x', folder) ? 'folders' : places.length === 1 ? 'place' : null;
/** Looks like a Roblox project, told from the top of the folder only. */
export function looksRoblox(folder: string) { try { const l = readdirSync(folder); return l.some((f) => PLACE.test(f) || /\.project\.json$/.test(f)) || !!projectFor('x', folder); } catch { return false; } }

/** Before an agent starts: what changed in an imported folder outside the app becomes part of what agents see. */
export async function keepUp(game: Game) {
  const i: Imported | null = game.imported ? JSON.parse(game.imported) : null; if (!i || i.ownGit) return;
  const big = (await git(game.path, 'ls-files', '--others', '--exclude-standard', '-z')).split('\0').filter((f) => f && (statSync(join(game.path, f), { throwIfNoEntry: false })?.size ?? 0) > BIG);
  if (big.length) await appendFile(join(game.path, '.git', 'info', 'exclude'), `${big.map(exact).join('\n')}\n`);
  await git(game.path, 'add', '-A'); if ((await git(game.path, 'status', '--porcelain')).trim()) await git(game.path, 'commit', '-m', 'Changed outside Brick Foreman');
}

export function importing(d: { db: Db; dataDir: string; rojo?: string; root: string; changed: () => void; added: (gameId: number) => void; sessions: () => Promise<{ sessionId: string; customTitle?: string; summary: string; cwd?: string; lastModified: number; archived?: boolean; from?: 'codex' }[]>; said?: (id: string) => Said[] | Promise<Said[]>; /** Sessions that worked somewhere in here are not worth listing. */ hide?: string }) {
  d.db.run('UPDATE decisions SET text=? WHERE text=?', SETTLED, SETTLED_1); // games imported before the second sentence was written
  const said = d.said ?? lastSaid; let now: Progress | null = null, stop = false, told = 0;
  const tell = (p: Partial<Progress>, always = true) => { Object.assign(now!, p); if (always || Date.now() - told > 400) { told = Date.now(); d.changed(); } };
  const rojo = (cwd: string, ...args: string[]) => new Promise<void>((ok, no) => { if (!d.rojo) return no(new Error('Rojo is not installed on this PC. The app needs it to build games.')); execFile(d.rojo, args, { cwd, windowsHide: true, timeout: 180_000, maxBuffer: 64 * MB }, (e, so, se) => e ? no(new Error((se || so || e.message).trim().slice(0, 1500))) : ok()); });

  function refuse(folder: string): string {
    if (!isAbsolute(folder) || !/^([a-z]:|\\\\)/i.test(folder)) return 'Choose a full folder path, like D:\\Roblox Games\\My Game'; if (!isDir(folder)) return `The folder ${folder} does not exist`;
    if (dirname(folder) === folder) return 'Choose the folder of one game, not a whole drive'; if ([homedir(), process.env.SystemRoot, process.env.ProgramFiles].some((p) => p && within(folder, p)) || [process.env.SystemRoot, process.env.ProgramFiles].some((p) => p && within(p, folder))) return 'Choose the folder of one game';
    if (within(folder, d.root) || within(folder, d.dataDir) || within(d.dataDir, folder)) return 'This is Brick Foreman\'s own folder';
    const real = realpathSync.native(folder); for (const g of d.db.all<Game>('SELECT * FROM games')) { if (!existsSync(g.path)) continue; const p = realpathSync.native(g.path); if (p.toLowerCase() === real.toLowerCase()) return `This folder is already the game "${g.name}"`; if (within(real, p) || within(p, real)) return `This folder and the game "${g.name}" are inside each other. Choose the folder of one game.`; }
    return '';
  }
  async function look(folder: string, session?: string, stopped = () => false): Promise<Look & { all: Awaited<ReturnType<typeof walk>> }> {
    folder = folder.trim() && resolve(folder.trim()); const no = refuse(folder); if (no) throw new Error(no);
    const all = await walk(folder, stopped), { files, links } = all, left = heavy(files), notes: string[] = [], adds: string[] = [], places = files.filter((f) => !f.rel.includes('/') && PLACE.test(f.rel)).map((f) => f.rel), kind = kindOf(folder, places), ownGit = existsSync(join(folder, '.git')); let problem = '';
    const bytes = files.reduce((n, f) => n + f.size, 0), free = statfsSync(d.dataDir), room = Number(free.bavail) * Number(free.bsize);
    if (!kind) problem = places.length ? 'There are several Roblox places in it and no script folders, so it is not clear which one is the game. Put one in a folder of its own.' : 'No Roblox game was found in it. It needs a Rojo project, folders named after Roblox services (like ServerScriptService), or one .rbxl place.';
    else if (!d.rojo) problem = 'Rojo is not installed on this PC. The app needs it to build games.';
    else if (room < bytes * 1.05 + 1e9) problem = `The backup needs ${gb(bytes)}, but only ${gb(room)} are free where backups go.`;
    if (ownGit && !problem) {
      if (!isDir(join(folder, '.git'))) problem = 'This folder is a linked copy of another git project. Choose the main one.';
      else { const branch = (await git(folder, 'symbolic-ref', '--short', 'HEAD').catch(() => '')).trim(); if (branch !== 'main') problem = `Its git is on "${branch || 'no branch'}". The app works on "main", so switch to that first.`; else if ((await git(folder, '--no-optional-locks', 'status', '--porcelain')).trim()) problem = 'It has changes that are not committed to git yet. Commit or put them away first, so nothing gets mixed up.'; else notes.push('It has its own git history. Work you approve is added to its main branch, and changes made elsewhere count once they are committed.'); }
    } else if (!ownGit && !problem) { const up = (await git(folder, 'rev-parse', '--show-toplevel').catch(() => '')).trim(); if (up) problem = `It is part of a bigger git project (${up}). Choose that folder, or move the game out of it.`; else adds.push('.git, the history of what you approve'); }
    if (kind === 'folders') adds.push('default.project.json, which says where each folder belongs in Roblox'); if (kind === 'place') adds.push('src and default.project.json, with the scripts taken out of the place');
    const before = removedGames(d.db).find((g) => same(resolve(g.path), folder)); if (before) notes.push(`You removed this game from the app before, as "${before.name}". To have its chat and tasks back, go to New game and press Put back there instead.`);
    const own = `${basename(folder)}.rbxl`; if (kind === 'place' && !same(places[0], own)) adds.push(`${own}, a copy of ${places[0]} for the app to use`);
    if (kind !== 'place' && !places.some((p) => same(p, own))) notes.push(`The map is not in these files. After the import, connect the place you already build in: the app shows how, under Open game in Studio.`);
    if (left.length) notes.push(`${left.length} large files (${gb(left.reduce((n, f) => n + f.size, 0))}) stay only in your folder. Agents work with copies that have the scripts and text, but not these.`);
    if (links.length) notes.push(`${links.length} links to other places are not followed or backed up.`);
    if (files.some((f) => !never(f.rel) && Date.now() - f.mtime < 10 * 60_000)) notes.push('Something in it changed in the last 10 minutes. If Claude Code, Codex or another program is working in it, stop that first.');
    return { all, folder, name: basename(folder), files: files.length, bytes, scripts: files.filter((f) => SCRIPT.test(f.rel) && !never(f.rel)).length, models: files.filter((f) => /^Assets\/Models\/.*\.glb$/i.test(f.rel)).length, places, kind, ownGit, left: { files: left.length, bytes: left.reduce((n, f) => n + f.size, 0) }, backup: join(d.dataDir, 'backups'), adds, notes, problem, said: session ? await said(session) : [] };
  }

  /** Copies everything, then reads every copy again and compares it with what was read from the original. */
  async function backUp(folder: string, all: Awaited<ReturnType<typeof walk>>, to: string) {
    const total = all.files.reduce((n, f) => n + f.size, 0), prints = new Map<string, string>(), print = async (from: string, hash: Hash, into?: string) => { const count = new Transform({ transform(c, _e, ok) { hash.update(c); now!.done += c.length; tell({}, false); if (stop) ok(new Error('Stopped')); else ok(null, c); } }); if (into) await pipeline(createReadStream(from), count, createWriteStream(into, { flags: 'wx' })); else await pipeline(createReadStream(from), count, async (s) => { for await (const _ of s); }); return hash.digest('hex'); };
    const each = async (fn: (f: File) => Promise<void>) => { const list = [...all.files]; let bad: unknown; await Promise.all(Array.from({ length: 4 }, async () => { for (let f; !bad && (f = list.shift());) try { await fn(f); } catch (e) { bad ??= e; } })); if (bad) throw bad; };
    tell({ step: 'backup', done: 0, total }); mkdirSync(to, { recursive: true }); for (const x of all.dirs) await mkdir(join(to, x), { recursive: true });
    await each(async (f) => { const from = join(folder, f.rel), into = join(to, f.rel); tell({ doing: `Copying ${f.rel}` }, false); try { prints.set(f.rel, await print(from, createHash('sha256'), into)); } catch (e: any) { if (stop) throw e; throw new Error(`${f.rel} could not be copied: ${e.message}`); }
      const s = await stat(from); if (s.size !== f.size || s.mtimeMs !== f.mtime) throw new Error(`${f.rel} changed while it was copied. Close the programs that work in this folder and try again.`); await utimes(into, s.atime, s.mtime); });
    tell({ step: 'checking', done: 0, total }); await each(async (f) => { tell({ doing: `Comparing ${f.rel}` }, false); if (await print(join(to, f.rel), createHash('sha256')) !== prints.get(f.rel)) throw new Error(`The backup of ${f.rel} is not the same as the original`); });
    tell({ doing: 'Writing the list of backed-up files' }); writeFileSync(`${to}.json`, JSON.stringify({ from: folder, made: new Date().toISOString(), files: all.files.length, bytes: total, sha256: Object.fromEntries(prints) }, null, 1));
  }
  async function add(l: Awaited<ReturnType<typeof look>>, name: string, backup: string, session: string | undefined, talk: boolean) {
    const { folder } = l, made: string[] = [], put = (rel: string, text: string) => { writeFileSync(join(folder, rel), text, { flag: 'wx' }); made.push(rel); }; tell({ step: 'adding', doing: 'Making the project file', done: 0, total: 0, unit: 'files' });
    try {
      if (l.kind === 'folders') put('default.project.json', `${JSON.stringify(projectFor(name, folder), null, 2)}\n`);
      if (l.kind === 'place') {
        const own = `${basename(folder)}.rbxl`, src = ['src', 'game-src'].find((x) => !existsSync(join(folder, x))); if (!src) throw new Error('There is already a "src" folder in it');
        if (!same(l.places[0], own)) { if (/x$/i.test(l.places[0])) throw new Error('Open the .rbxlx place in Studio and use File > Download a Copy to save it as .rbxl first'); if (existsSync(join(folder, own))) throw new Error(`There is already something called ${own}`); made.push(own); await copyFile(join(folder, l.places[0]), join(folder, own)); }
        const services = SERVICES.filter((s) => s !== 'Workspace'), tree: any = { $className: 'DataModel', StarterPlayer: {} }; made.push(src);
        for (const s of services) { mkdirSync(join(folder, src, s), { recursive: true }); tree[s] = { $path: `${src}/${s}` }; } for (const s of PLAYER) { mkdirSync(join(folder, src, s), { recursive: true }); tree.StarterPlayer[s] = { $path: `${src}/${s}` }; }
        put('default.project.json', '{}'); tell({ doing: `Taking the scripts out of ${own}` });
        for (;;) { // Rojo wants every folder of the project to be in the place, so the ones it does not find are left out
          writeFileSync(join(folder, 'default.project.json'), `${JSON.stringify({ name, tree }, null, 2)}\n`);
          try { await rojo(folder, 'syncback', 'default.project.json', '--input', own, '-y'); break; } catch (e: any) {
            const gone = e.message.match(/The child '(\w+)' of Instance/)?.[1], from = !gone ? null : gone in tree ? tree : tree.StarterPlayer && gone in tree.StarterPlayer ? tree.StarterPlayer : null; if (!from) throw new Error(`The scripts could not be taken out of ${own}: ${e.message}`);
            delete from[gone]; if (from === tree.StarterPlayer && !Object.keys(from).length) delete tree.StarterPlayer; rmSync(join(folder, src, gone), { recursive: true, force: true });
          }
        }
        for (const s of [...services, ...PLAYER]) if ((tree[s] || tree.StarterPlayer?.[s]) && (!isDir(join(folder, src, s)) || !readdirSync(join(folder, src, s)).length)) { mkdirSync(join(folder, src, s), { recursive: true }); writeFileSync(join(folder, src, s, '.gitkeep'), ''); }
      }
      const test = join(d.dataDir, 'builds', `import-${Date.now()}.rbxl`); mkdirSync(dirname(test), { recursive: true }); tell({ doing: 'Building the game once with Rojo, to be sure that agents can work on it' }); try { await rojo(folder, 'build', 'default.project.json', '-o', test); } catch (e: any) { throw new Error(`Rojo cannot build this game, so agents could not work on it: ${e.message}`); } finally { rmSync(test, { force: true }); }
      if (stop) throw new Error('Stopped');
      if (!l.ownGit) { made.push('.git'); await git(folder, 'init', '-b', 'main'); mkdirSync(join(folder, '.git', 'info'), { recursive: true }); writeFileSync(join(folder, '.git', 'info', 'exclude'), `${[...NEVER, ...heavy(l.all.files).map((f) => exact(f.rel))].join('\n')}\n`); 
        tell({ doing: 'Counting the files for the version history' }); const total = (await git(folder, 'ls-files', '--others', '--exclude-standard', '-z')).split('\0').filter(Boolean).length; tell({ total });
        await gitAddAll(folder, (path) => { now!.done++; tell({ doing: `Adding to the version history: ${path}` }, false); }); tell({ done: total, doing: 'Saving the first version' });
        await git(folder, 'commit', '-q', '--allow-empty', '-m', 'Imported into Brick Foreman');
      }
      else if (made.length) { await git(folder, 'add', '--', ...made.filter((m) => !PLACE.test(m))); await git(folder, 'commit', '-m', 'Imported into Brick Foreman'); }
    } catch (e) { if (l.ownGit) await git(folder, 'reset', '-q').catch(() => {}); for (const m of made) rmSync(join(folder, m), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); throw e; } // only what was made here a moment ago
    tell({ doing: 'Putting the game and its messages in the app' }); const at = Date.now(), imported: Imported = { backup, at, ownGit: l.ownGit, ...(session ? { session } : {}) }, id = d.db.run('INSERT INTO games(id, name, path, created, imported) VALUES(?,?,?,?,?)', newGameId(d.db), name, folder, at, JSON.stringify(imported));
    d.db.run('INSERT INTO decisions(game_id, text, created) VALUES(?,?,?)', id, SETTLED, at);
    if (talk) for (const s of l.said) d.db.run('INSERT INTO messages(game_id, role, text, created) VALUES(?,?,?,?)', id, s.role, s.text, s.at || at);
    d.db.run('INSERT INTO messages(game_id, role, text, created) VALUES(?,?,?,?)', id, 'app', `Imported from ${folder}. The backup from before is in ${backup}: ${l.files.toLocaleString('en-US')} files, each one checked.${talk && l.said.length ? ' The messages above come from the session you chose.' : ''} Say what you want to work on.`, at);
    return id;
  }
  return {
    progress: () => now, busy: () => !!now && !['done', 'failed'].includes(now.step),
    /** Sessions whose folder still looks like a Roblox game, newest first. */
    async sessions(): Promise<SessionInfo[]> { const seen = new Map<string, boolean>(), ok = (f: string) => { if (!seen.has(f)) seen.set(f, isDir(f) && !within(d.dataDir, f) && !(d.hide && within(d.hide, f)) && looksRoblox(f)); return seen.get(f)!; }; return (await d.sessions()).filter((s) => s.cwd && ok(resolve(s.cwd))).sort((a, b) => b.lastModified - a.lastModified).slice(0, 100).map((s) => ({ from: s.from ?? 'claude', id: s.sessionId, title: (s.customTitle || s.summary || 'Untitled').slice(0, 120), folder: resolve(s.cwd!), used: s.lastModified })); },
    async look(folder: string, session?: string): Promise<Look> { const { all: _, ...l } = await look(folder, session); return l; },
    /** Starts it; how it goes is in progress(). */
    start(o: { folder: string; name: string; session?: string; talk: boolean }) {
      if (now && !['done', 'failed'].includes(now.step)) throw new Error('Another game is being imported. Wait until it is done.'); const name = o.name.trim().slice(0, 60); if (!slug(name)) throw new Error('Give the game a name with at least one letter or number'); const no = refuse(resolve(o.folder)); if (no) throw new Error(no);
      stop = false; now = { game: name, step: 'looking', done: 0, total: 0, doing: '', unit: 'bytes', error: '', gameId: null, backup: '' }; d.changed();
      return { done: (async () => {
        let backup = '', complete = false;
        try {
          const l = await look(o.folder, o.session, () => stop); if (l.problem) throw new Error(l.problem);
          backup = join(d.dataDir, 'backups', `${slug(name)}-${new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 19).replace(/[T:]/g, '-')}`); for (let i = 2, first = backup; existsSync(backup) || existsSync(`${backup}.json`); i++) backup = `${first}-${i}`; await backUp(l.folder, l.all, backup); complete = true; tell({ backup });
          const id = await add(l, name, backup, o.session, o.talk); tell({ step: 'done', gameId: id }); d.added(id);
        } catch (e: any) { if (backup && !complete) rmSync(backup, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); tell({ step: 'failed', error: stop ? 'You stopped it.' : e.message }); }
      })() };
    },
    stop() { stop = true; }, clear() { if (now && ['done', 'failed'].includes(now.step)) now = null; d.changed(); },
  };
}
