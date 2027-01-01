// Keeps open places in Roblox Studio up to date. A small Studio plugin asks this server, on this PC only, what the approved game looks like.
import { onlinePlace } from './roblox.ts';
import { openInStudio } from './desk.ts';
import type { Missing } from './preload.ts';
import { mapApply } from './store.ts';
import { testSaves, uploaded, uploadsOf } from './testplace.ts';
import { execFile } from 'node:child_process';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { keyOf, modelsBefore } from './models.ts';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { basename, isAbsolute, join, relative, resolve } from 'node:path';
import type { Config } from './config.ts';
import type { Db, Game } from './db.ts';
import { arrangeLuau, goesTo, keyWith, partsText } from './arrange.ts';
import { part as readPart, pieces } from './reading.ts';
import * as g from './git.ts';
import { readPlace, type Item } from './place.ts';
import { mapChanges, type MapChange } from './mapchange.ts';
import { placementsIn, type Placement } from './placing.ts';
import { withAnimations } from './animation.ts';
import { withSounds } from './sounds.ts';
import { NO_ROJO } from './rojo.ts';
import { fingerprint, workOut, writeScript, type Edit, type Offer } from './edits.ts';
export { fingerprint };

export const STUDIO_PORT = 4879;
const FILE = 'BrickForeman.lua', OLD_FILE = 'RobloxGameMaker.lua'; // the app's name until 28 December 2026
interface Version { rev: string; /** What changed scripts were before, see earlier(). */ before: string[]; items: Item[]; skipped: string[]; models: { name: string; key: string; path: string; /** It was in the game before it was imported. */ old?: boolean; /** So was it, but its file changed since. */ changed?: boolean; /** It goes in as parts: where each one goes. */ to?: string[][] }[]; /** Left out when the file cannot be read: then nothing is moved. */ placed?: Placement[]; maps: MapChange[]; problems: string[] }
interface Seen { at: number; edited: string[]; models: number; /** Which ones; an older plugin only says how many. */ waiting: string[]; /** Approved map changes that are not in the place yet. */ maps: string[]; note: string }
export interface StudioState { /** Approved models go in without a click. */ addModels: boolean; /** Games that saved something while a version was tried. */ testData: number[]; installed: boolean; problem: string; connected: { game: number; edited: string[]; models: number; waiting: string[]; maps: string[]; /** Scripts changed there that can come into the app. */ ready: number; /** So can these, but the app never put them there, so nobody knows which one is newer. */ unsure: number; /** The owner said the game does not need these. */ unneeded: string[]; note: string }[] }

/** A place file that says nothing about its lighting counts as an old "Compatibility" one, and Studio shows a message about that each time.
 *  So places get Roblox's current lighting, unless the game chose its own. Syncing leaves this out: plugins may not set it. */
export function withLighting(project: any) {
  const at = project.tree.Lighting ??= {}, own = at.$properties ?? {}; if ('Technology' in own) return project;
  at.$properties = { ...own, ...('LightingStyle' in own ? {} : { LightingStyle: 'Realistic', PrioritizeLightingQuality: own.PrioritizeLightingQuality ?? true }), Technology: 'Future' }; return project;
}
const PARTS = new Set(['Part', 'MeshPart', 'WedgePart', 'CornerWedgePart', 'TrussPart', 'SpawnLocation', 'Seat', 'VehicleSeat', 'UnionOperation', 'Attachment']);
/** Rotation numbers of a turn in degrees, as Orientation means it: around Y, then X, then Z. */
export function turned(turn: number[]) {
  const [x, y, z] = turn.map((d) => d * Math.PI / 180), [cx, sx, cy, sy, cz, sz] = [Math.cos(x), Math.sin(x), Math.cos(y), Math.sin(y), Math.cos(z), Math.sin(z)];
  return [cy * cz + sy * sx * sz, -cy * sz + sy * sx * cz, sy * cx, cx * sz, cx * cz, -sx, -sy * cz + cy * sx * sz, sy * sz + cy * sx * cz, cy * cx].map((n) => Math.round(n * 1e6) / 1e6 + 0);
}
/** Where a part of the project file stands, however it is written there. */
export function partFrame(properties: any): number[] {
  const p = { ...properties }; placed(p); const cf = Array.isArray(p.CFrame) ? p.CFrame : p.CFrame?.CFrame;
  if (Array.isArray(cf)) return cf.flat(3).length === 12 ? cf.flat(3) : [0, 0, 0, ...turned([0, 0, 0])];
  return cf?.position ? [...cf.position, ...cf.orientation.flat()] : [0, 0, 0, ...turned([0, 0, 0])];
}
/** Rojo writes a part's Position and Orientation into the place, but Roblox only reads CFrame there: every part would end up in the middle of the world. */
function placed(p: any) {
  const three = (v: any): number[] | null => { const x = Array.isArray(v) ? v : v?.Vector3; return Array.isArray(x) && x.length === 3 && x.every((n: any) => typeof n === 'number') ? x : null; };
  const at = three(p.Position), turn = three(p.Orientation) ?? three(p.Rotation); if (p.CFrame || !(at || turn)) return;
  const [x, y, z] = (turn ?? [0, 0, 0]).map((d) => d * Math.PI / 180), [cx, sx, cy, sy, cz, sz] = [Math.cos(x), Math.sin(x), Math.cos(y), Math.sin(y), Math.cos(z), Math.sin(z)];
  const m = three(p.Orientation) || !turn ? [cy * cz + sy * sx * sz, -cy * sz + sy * sx * cz, sy * cx, cx * sz, cx * cz, -sx, -sy * cz + cy * sx * sz, sy * sz + cy * sx * cz, cy * cx] // turned around Y, then X, then Z
    : [cy * cz, -cy * sz, sy, cx * sz + sx * sy * cz, cx * cz - sx * sy * sz, -sx * cy, sx * sz - cx * sy * cz, sx * cz + cx * sy * sz, cx * cy]; // Rotation: X, then Y, then Z
  p.CFrame = [...(at ?? [0, 0, 0]), ...m.map((n) => Math.round(n * 1e6) / 1e6 + 0)]; delete p.Position; delete p.Orientation; delete p.Rotation;
}
/** default.project.json of a game, ready to be built with `outside`, with the mark that tells the plugin which game it is. */
export function markedProject(dir: string, mark?: string) {
  const project = JSON.parse(readFileSync(join(dir, 'default.project.json'), 'utf8'));
  // Rojo reads every rule about file names, such as which scripts run on the player's side, from the project file's own folder. The game is linked in there as "game".
  const path = (p: string) => { const full = resolve(dir, p), rel = relative(resolve(dir), full); return !rel ? 'game' : rel.startsWith('..') || isAbsolute(rel) ? full : `game/${rel.replaceAll('\\', '/')}`; }, rule = (p: unknown) => typeof p === 'string' ? `game/${p.replace(/^\.?\//, '')}` : p;
  if (Array.isArray(project.globIgnorePaths)) project.globIgnorePaths = project.globIgnorePaths.map(rule);
  if (Array.isArray(project.syncRules)) project.syncRules = project.syncRules.map((r: any) => ({ ...r, pattern: rule(r.pattern), ...(r.exclude !== undefined ? { exclude: rule(r.exclude) } : {}) }));
  const absolute = (n: any) => {
    if (!n || typeof n !== 'object') return;
    if (PARTS.has(n.$className) && n.$properties) placed(n.$properties);
    if (typeof n.$path === 'string') n.$path = path(n.$path); else if (n.$path?.optional) n.$path.optional = path(n.$path.optional);
    for (const [k, v] of Object.entries(n)) if (!k.startsWith('$')) absolute(v);
  };
  absolute(project.tree); withSounds(withAnimations(project, dir), dir);
  if (!mark) return project;
  const at = project.tree.ServerStorage ??= {}; at.$attributes = { ...at.$attributes, GameMakerGame: mark };
  return project;
}

/** Builds a changed project file without putting it into the game's folder: it stands in one of its own, next to a link to the game. */
export async function outside<T>(dir: string, out: string, project: object, build: (file: string) => Promise<T>): Promise<T> {
  const at = `${out}.build`, link = join(at, 'game'), file = join(at, 'default.project.json');
  const clear = () => { if (lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink()) unlinkSync(link); rmSync(file, { force: true }); if (existsSync(at)) rmdirSync(at); }; // only ever the link, never what it leads to
  clear(); mkdirSync(at, { recursive: true });
  try { symlinkSync(resolve(dir), link, 'junction'); writeFileSync(file, JSON.stringify(project)); return await build(file); } finally { try { clear(); } catch (e: any) { console.error(`Clearing ${at}: ${e.message}`); } }
}
/** What scripts of an imported game were before approved work changed them. A script in the place that still is one of these was not edited by the owner. */
async function earlier(x: Game): Promise<string[]> {
  if (!x.imported) return [];
  const raw = await g.git(x.path, 'log', '--format=', '--raw', '--no-abbrev', '--no-renames', '--diff-filter=MD', '-n', '300', '--', '*.lua', '*.luau').catch(() => ''), blobs = [...new Set([...raw.matchAll(/^:\d+ \d+ ([0-9a-f]{40,64}) /gm)].map((m) => m[1]))].slice(0, 400), out: string[] = [];
  for (let i = 0; i < blobs.length; i += 8) out.push(...await Promise.all(blobs.slice(i, i + 8).map(async (b) => fingerprint(await g.git(x.path, 'cat-file', 'blob', b)))));
  return [...new Set(out)];
}

/** Games that are tried before they are approved reach their test data here. */
export const testUrl = (port: number) => `http://localhost:${port}/test-data`;
export function studio(d: { cfg: Config; db: Db; rojo?: string; port?: number; pluginsDir?: string; addModels?: () => boolean; /** Uploads for this game's place are under way elsewhere. */ holds?: (id: number) => boolean; /** Brings scripts that were changed in Studio into the game's files, and says how it went. */ bring?: (id: number, ids: string[]) => Promise<string>; onChange: () => void }) {
  const { cfg, db } = d, port = d.port ?? STUDIO_PORT, dir = d.pluginsDir ?? process.env.GAME_MAKER_PLUGINS ?? join(process.env.LOCALAPPDATA ?? '', 'Roblox', 'Plugins'), target = join(dir, FILE);
  const saved = db.get<{ value: string }>(`SELECT value FROM settings WHERE key='studio'`);
  /** key: only our own plugin may read the games. id: tells games of different copies of this app apart. */
  const own: { key: string; id: string } = saved ? JSON.parse(saved.value) : { key: randomBytes(24).toString('hex'), id: randomBytes(5).toString('hex') };
  if (!saved) db.run(`INSERT INTO settings(key, value) VALUES('studio', ?)`, JSON.stringify(own));
  const saves = testSaves(cfg.dataDir, own.key, () => d.onChange());
  const source = () => readFileSync(new URL('./studio-plugin.luau', import.meta.url), 'utf8').replace('__PORT__', String(port)).replace('__KEY__', own.key).replace('__MAPS__', mapApply).replace('__ARRANGE__', arrangeLuau);
  const installed = () => { try { return readFileSync(target, 'utf8').includes(own.key); } catch { return false; } };
  const mark = (id: number) => `${own.id}-${id}`, last = new Map<number, Seen>(), seen = new Map<number, Seen>(); let problem = '';
  const game = (m: string | null) => { const id = m?.startsWith(`${own.id}-`) ? Number(m.slice(own.id.length + 1)) : NaN; return Number.isInteger(id) ? db.get<Game>('SELECT * FROM games WHERE id=?', id) : undefined; };

  const build = (project: string, out: string) => new Promise<void>((ok, no) => {
    const { rojo } = d; if (!rojo) return no(new Error(NO_ROJO));
    execFile(rojo, ['build', project, '-o', out], { windowsHide: true, timeout: 60_000 }, (e, so, se) => e ? no(new Error(`The game does not build: ${(se || so || e.message).trim()}`)) : ok());
  });
  const note = (id: number) => join(cfg.dataDir, 'builds', `place-${id}.print`), print = (f: string) => createHash('sha1').update(readFileSync(f)).digest('hex');
  /** The place in the game's folder is still exactly what this app put there: the owner never saved it in Studio. */
  function untouched(x: Game) { const f = join(x.path, `${basename(x.path)}.rbxl`); try { return readFileSync(note(x.id), 'utf8') === print(f); } catch { return false; } }
  /** Places from before this was written down: made again the same way, they are the same to the last byte if nobody saved them. */
  async function known(x: Game) {
    const f = join(x.path, `${basename(x.path)}.rbxl`), project = join(cfg.dataDir, 'builds', `place-${x.id}.project.json`), again = join(cfg.dataDir, 'builds', `place-${x.id}-again.rbxl`); if (existsSync(note(x.id)) || !existsSync(f) || !existsSync(project)) return;
    try { await build(project, again); if (print(again) === print(f)) writeFileSync(note(x.id), print(f)); } catch { /* then it counts as the owner's */ } finally { rmSync(again, { force: true }); }
  }
  const heads = new Map<number, { stamp: string; rev: string }>(), versions = new Map<number, Version>(), making = new Map<number, Promise<Version>>();
  /** The approved version. Git is only asked again after its log changed, since the plugin asks every two seconds. */
  async function head(x: Game) {
    const s = statSync(join(x.path, '.git', 'logs', 'HEAD'), { throwIfNoEntry: false }), stamp = s ? `${s.mtimeMs}:${s.size}` : '', old = heads.get(x.id);
    if (stamp && old?.stamp === stamp) return old.rev;
    const rev = (await g.head(x.path)).trim(); heads.set(x.id, { stamp, rev }); return rev;
  }
  function modelsIn(root: string) {
    const found: Version['models'] = [], problems: string[] = [], base = join(root, 'Assets', 'Models');
    for (const f of existsSync(base) ? readdirSync(base, { recursive: true, encoding: 'utf8' }).sort() : []) {
      if (!/\.glb$/i.test(f)) continue;
      const path = join(base, f), name = basename(f).replace(/\.glb$/i, '');
      if (found.some((m) => m.name === name)) problems.push(`Two models are called ${name}; only the first is used`);
      else try { const to = goesTo(path); found.push({ name, path, key: keyWith(keyOf(path), partsText(path)), ...(to && { to }) }); } catch (e: any) { problems.push(`${name} is not offered: ${e.message}`); }
    }
    return { found, problems };
  }
  async function version(x: Game): Promise<Version> {
    const rev = await head(x), have = versions.get(x.id);
    if (have?.rev === rev) return have;
    if (!making.has(x.id)) making.set(x.id, (async () => {
      const out = join(cfg.dataDir, 'builds', `sync-${x.id}.rbxlx`);
      for (let i = 0; ; i++) {
        const before = await head(x); let p: object | undefined; try { p = markedProject(x.path); } catch { /* Rojo itself says best what is wrong with a broken file */ }
        await (p ? outside(x.path, out, p, (f) => build(f, out)) : build(join(x.path, 'default.project.json'), out));
        const read = readPlace(readFileSync(out, 'utf8')), m = modelsIn(x.path);
        if (await head(x) !== before && i < 5) continue; // something was approved while this was being read
        let placed: Placement[] | undefined; try { placed = placementsIn(x.path); } catch (e: any) { m.problems.push(e.message); }
        let maps: MapChange[] = []; try { maps = await mapChanges(x.path); } catch (e: any) { m.problems.push(e.message); }
        const own = modelsBefore(db, x);
        const v = { rev: before, before: await earlier(x), ...read, models: m.found.map((y) => ({ ...y, old: own.keys.has(y.key), changed: !own.keys.has(y.key) && own.names.has(y.name) })), placed, maps, problems: m.problems }; versions.set(x.id, v); return v;
      }
    })().finally(() => making.delete(x.id)));
    return making.get(x.id)!;
  }
  /** Models the owner does not want in the place, by name with what is in them: a changed one is asked about again. */
  const unneeded = (id: number): Record<string, string> => { const r = db.get<{ value: string }>('SELECT value FROM settings WHERE key=?', `unneeded-${id}`); return r ? JSON.parse(r.value) : {}; };
  /** What Studio gets to hear about. A model that stands in the world is always needed. */
  function offered(id: number, v: Version) {
    const no = unneeded(id), stands = new Set(v.placed?.map((p) => p.model)), out = v.models.filter((m) => no[m.name] === m.key && !stands.has(m.name));
    return { rev: out.length ? `${v.rev}-${createHash('sha1').update(out.map((m) => m.name + m.key).join()).digest('hex').slice(0, 12)}` : v.rev, models: v.models.filter((m) => !out.includes(m)), out: out.map((m) => m.name) };
  }
  /** What the owner's place has, and whose it is, as its plugin last said. Without that nothing is uploaded ahead: it could be there already. */
  const inPlace = (id: number): { owner: string; have: Record<string, string> } | null => { const r = db.get<{ value: string }>('SELECT value FROM settings WHERE key=?', `in-place-${id}`); return r ? JSON.parse(r.value) : null; }, noted = new Map<number, string>();
  function remember(id: number, owner: string, models: Version['models']) {
    if (!/^(user|group)-[1-9]\d{0,17}$/.test(owner)) return; const value = JSON.stringify({ owner, have: Object.fromEntries(models.map((m) => [m.name, m.key])) }); if (noted.get(id) === value) return; noted.set(id, value);
    db.run('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', `in-place-${id}`, value);
  }
  const partsIn = new Map<string, { part: string; name: string; image: boolean }[]>(); // by model and version: reading a detailed one takes seconds
  async function partsFor(m: { name: string; key: string; path: string }) {
    const k = `${m.name} ${m.key}`, had = partsIn.get(k); if (had) return had; const out: { part: string; name: string; image: boolean }[] = [];
    try {
      const all = await pieces(m.path, m.key), walk = (g: { pieces: any[]; models?: any[] }) => { for (const p of g.pieces) { const name = `${m.name} ${p.object ?? p.name}`; out.push({ part: p.key, name, image: false }); for (const [kind, image] of Object.entries<string>(p.maps ?? {})) out.push({ part: image, name: `${name} ${kind}`, image: true }); } for (const c of g.models ?? []) walk(c); };
      if (all.groups) for (const g of all.groups) walk(g); else walk({ pieces: all.pieces });
    } catch { out.length = 0; /* a broken model: the plugin says so */ }
    if (partsIn.size > 1000) partsIn.clear(); partsIn.set(k, out); return out;
  }
  /** Shapes and pictures of approved models that the owner's place will need and Roblox does not have. */
  async function missing(id: number): Promise<Missing | null> {
    const x = db.get<Game>('SELECT * FROM games WHERE id=?', id), at = inPlace(id); if (!x || !at) return null;
    const list = offered(id, await version(x)).models.filter((m) => !m.old && !m.changed && at.have[m.name] !== m.key); if (!list.length) return null;
    const there = uploadsOf(cfg.dataDir, at.owner).all(), had = new Set<string>(), todo: Missing['todo'] = [], add = (model: string, part: string, name: string, image: boolean) => { if (part && !there[part] && !had.has(part)) { had.add(part); todo.push({ model, part, name, image }); } };
    for (const m of list.map((m) => ({ ...m, size: statSync(m.path, { throwIfNoEntry: false })?.size ?? 0 })).sort((a, b) => a.size - b.size)) for (const p of await partsFor(m)) add(m.key, p.part, p.name, p.image);
    const [kind, number] = at.owner.split('-'); return todo.length ? { game: mark(id), url: `http://localhost:${port}`, key: own.key, [kind]: Number(number), todo } : null;
  }
  /** Reads something of one of the game's models. */
  async function model<T>(x: Game, key: string, read: (path: string) => Promise<T>) {
    const m = (await version(x)).models.find((y) => y.key === key); if (!m) throw new Error('That model changed in the meantime. Try again.');
    try { return await read(m.path); } catch (e: any) { throw new Error(`${m.name} cannot be added: ${e.message}`); }
  }

  /** Scripts the owner changed in Studio, as the plugin last sent them. */
  const edits = new Map<number, Map<string, Edit>>(), /** What came back into the files already: the place may take the app's version over these. */ taken = new Map<number, Set<string>>();
  /** Keeps what is still changed there, and says what has to be sent. */
  function wanted(id: number, texts: string): string[] {
    const had = edits.get(id) ?? new Map<string, Edit>(), list = texts.split('\n').map((l) => l.split('\t')).filter((l) => l.length === 3 && l[0]).slice(0, 50), now = new Map<string, Edit>(), send: string[] = [];
    for (const [path, base, print] of list) { const e = had.get(path); if (e && e.base === base && fingerprint(e.source) === print) now.set(path, e); else send.push(path); }
    if (now.size !== had.size) d.onChange(); edits.set(id, now); return send.slice(0, 10);
  }
  const bodyOf = async (req: IncomingMessage) => { const parts: Buffer[] = []; let n = 0; for await (const p of req) { n += p.length; if (n > 2_000_000) throw new Error('That is too long'); parts.push(p); } return JSON.parse(Buffer.concat(parts).toString('utf8')); };

  const json = (res: ServerResponse, code: number, v: unknown) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(v)); };
  const same = (a: unknown) => typeof a === 'string' && a.length === own.key.length && timingSafeEqual(Buffer.from(a), Buffer.from(own.key));
  const server = createServer({ maxHeaderSize: 131_072 }, async (req, res) => { // the plugin sends its lists in the address
    try {
      if (!req.headers.origin && /^(localhost|127\.0\.0\.1):\d+$/.test(req.headers.host ?? '') && /^\/test-data(\?|$)/.test(req.url ?? '')) return await saves.answer(req, res);
      // Websites send an Origin and other programs do not know the key.
      if (req.headers.origin || !/^(localhost|127\.0\.0\.1):\d+$/.test(req.headers.host ?? '') || !same(req.headers['x-game-maker-key'])) return json(res, 403, { error: 'This plugin belongs to another copy of Brick Foreman. Set up syncing again in its Settings.' });
      const url = new URL(req.url!, 'http://localhost'), q = url.searchParams;
      if (req.method === 'POST' && (url.pathname === '/edit' || url.pathname === '/bring')) {
        const x = game(q.get('game')); if (!x) return json(res, 404, { error: 'This place belongs to a game that is not in this copy of Brick Foreman', unknown: true });
        const b = await bodyOf(req), of = edits.get(x.id) ?? new Map<string, Edit>();
        if (url.pathname === '/bring') { if (!d.bring) return json(res, 404, { error: 'Not found' }); const said = await d.bring(x.id, [...of.keys()]); return json(res, 200, { said }); }
        if (![b.path, b.base, b.source].every((v) => typeof v === 'string') || b.path.length > 1000 || b.base.length > 40 || (of.size >= 500 && !of.has(b.path))) return json(res, 400, { error: 'That is not a script' });
        of.set(b.path, { path: b.path, base: b.base, source: b.source.replace(/\r\n?/g, '\n') }); edits.set(x.id, of); d.onChange(); return json(res, 200, { ok: true });
      }
      if (req.method !== 'GET') return json(res, 405, { error: 'Only reading is possible' });
      if (url.pathname === '/games') return json(res, 200, { games: db.all<Game>('SELECT * FROM games ORDER BY id DESC').map((x) => ({ id: mark(x.id), name: x.name })) });
      const x = game(q.get('game')); if (!x) return json(res, 404, { error: 'This place belongs to a game that is not in this copy of Brick Foreman', unknown: true });
      const here = seen.get(x.id); if (here) here.at = Date.now(); // it asks for shapes for a while when models go in
      if (url.pathname === '/here') { const was = last.get(x.id); if (!here && was) { seen.set(x.id, { ...was, at: Date.now() }); d.onChange(); } return json(res, 200, { ok: true }); }
      if (url.pathname === '/sync') {
        // A file on this PC of a game that is built on Roblox is only a copy, such as one for a test. Approved work goes into the real place.
        if (q.get('place') === '0' && onlinePlace(x)) return json(res, 200, { error: 'This is a copy on your PC. Work you approve goes into your place on Roblox: use "Open game in Studio" in the app.' });
        const v = await version(x), old = seen.get(x.id), give = offered(x.id, v), auto = !!d.addModels?.() && !d.holds?.(x.id);
        const now: Seen = { at: Date.now(), edited: (q.get('edited') ?? '').split('\n').filter(Boolean).slice(0, 50), models: Math.max(0, Number(q.get('models')) || 0), waiting: (q.get('waiting') ?? '').split('\n').filter((n) => give.models.some((m) => m.name === n)), maps: (q.get('maps') ?? '').split('\n').filter((n) => v.maps.some((m) => m.name === n)), note: (q.get('note') ?? '').slice(0, 300) };
        if (q.get('rev') === give.rev && now.models === now.waiting.length) remember(x.id, q.get('owner') ?? '', give.models.filter((m) => !now.waiting.includes(m.name)));
        seen.set(x.id, now); last.set(x.id, now); if (!old || JSON.stringify({ ...old, at: 0 }) !== JSON.stringify({ ...now, at: 0 })) d.onChange();
        const texts = q.get('texts'), send = texts === null ? [] : wanted(x.id, texts);
        return json(res, 200, q.get('rev') === give.rev ? { rev: give.rev, auto, send } : { rev: give.rev, auto, send, taken: [...taken.get(x.id) ?? []], name: x.name, before: v.before, items: v.items, skipped: v.skipped, problems: v.problems, models: give.models.map(({ name, key, old, changed, to, path }) => ({ name, key, size: statSync(path, { throwIfNoEntry: false })?.size ?? 0, ...(old ? { old } : {}), ...(changed ? { changed } : {}), ...(to ? { to } : {}) })), placed: v.placed, maps: v.maps.map(({ name, key, about, says }) => ({ name, key, about, says })) });
      }
      const key = q.get('key') ?? '', part = q.get('part') ?? '';
      if (url.pathname === '/map') { const m = (await version(x)).maps.find((y) => y.name === q.get('name') && y.key === key);
        // a window that was open during an update of the app still has the older plugin, which would leave these out without a word
        if (m?.changes.some((c) => c.lights || c.tags || c.attributes || c.folder) && !(Number(q.get('knows')) >= 2)) return json(res, 409, { error: 'This map change needs the newer Brick Foreman plugin. Save your place, close this Studio window and open the place again, then click Put it in.' });
        return m ? json(res, 200, { name: m.name, key: m.key, changes: m.changes }) : json(res, 404, { error: 'That map change is no longer the same. Try again.' }); }
      if (url.pathname === '/model') { const m = await model(x, key, (p) => pieces(p, key)); return json(res, 200, m.groups ? { groups: m.groups } : { pieces: m.pieces }); }
      // Shapes the owner put on Roblox: test copies can use them, so they also show while playing.
      if (url.pathname === '/uploads') { const l = uploadsOf(cfg.dataDir, q.get('owner') ?? ''), ids = q.get('ids'); if (ids) { l.add(ids); return json(res, 200, { ok: true }); } return json(res, 200, { ids: l.all() }); }
      if (url.pathname === '/added') { uploaded(cfg.dataDir).add(q.get('ids') ?? ''); return json(res, 200, { ok: true }); }
      if (url.pathname === '/mesh' || url.pathname === '/image') { const m = await model(x, key, (p) => readPart(p, key, part)); if (m === null) return json(res, 404, { error: `No such ${url.pathname === '/mesh' ? 'mesh' : 'picture'}` }); res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); return void res.end(m); }
      json(res, 404, { error: 'Not found' });
    } catch (e: any) { if (!res.headersSent) json(res, 500, { error: e.message }); else res.destroy(); }
  });
  server.on('error', (e: any) => { problem = e.code === 'EADDRINUSE' ? `Another program uses port ${port}, which syncing needs. If a second copy of this app is open, close it.` : e.message; d.onChange(); });
  // Studio closed, or the place was: nobody says goodbye, so notice the silence.
  const watch = setInterval(() => { let gone = false; for (const [id, s] of seen) if (Date.now() - s.at > 9000) { seen.delete(id); edits.delete(id); last.set(id, s); gone = true; } if (gone) d.onChange(); }, 3000); watch.unref();

  return {
    /** Starts answering, and brings an installed plugin up to date with this version of the app. */
    start() {
      const old = join(dir, OLD_FILE); // with both files Studio would run the plugin twice
      try { if (readFileSync(old, 'utf8').includes(own.key)) { writeFileSync(target, source()); rmSync(old); } } catch (e: any) { if (e.code !== 'ENOENT') console.error(`Studio plugin: ${e.message}`); }
      if (installed() && readFileSync(target, 'utf8') !== source()) try { writeFileSync(target, source()); } catch (e: any) { console.error(`Studio plugin: ${e.message}`); }
      return new Promise<void>((ok) => { server.once('listening', ok); server.once('error', () => ok()); server.listen(port, '127.0.0.1'); });
    },
    stop() { clearInterval(watch); server.close(); server.closeAllConnections(); },
    /** For work that must not go on next to the owner's Studio: a place that was busy for a moment still counts. */
    missing, open: (id: number) => seen.has(id) || Date.now() - (last.get(id)?.at ?? 0) < 60_000,
    state: (): StudioState => ({ addModels: !!d.addModels?.(), installed: installed(), problem, testData: saves.games(), connected: [...seen].map(([id, { at: _, ...s }]) => { const v = versions.get(id); return { game: id, ...s, ready: [...edits.get(id)?.values() ?? []].filter((e) => e.base).length, unsure: [...edits.get(id)?.values() ?? []].filter((e) => !e.base).length, unneeded: v ? offered(id, v).out : [] }; }) }),
    /** What the scripts changed in Studio would change in the game's files. */
    async edits(x: Game): Promise<Offer[]> { if (!d.rojo) throw new Error(NO_ROJO); return (await workOut(d.rojo, x.path, [...edits.get(x.id)?.values() ?? []])).map(({ text: _, ...o }) => o); },
    /** Writes them into the files, for the caller to put into git. seen: what the owner looked at, by script. Without it only what is certain goes in. */
    async take(x: Game, ids: string[], seen?: Record<string, string>): Promise<{ files: string[]; left: { name: string; why: string }[] }> {
      if (!d.rojo) throw new Error(NO_ROJO); const all = edits.get(x.id), list = await workOut(d.rojo, x.path, ids.map((i) => all?.get(i)).filter((e) => !!e)), files: string[] = [], left: { name: string; why: string }[] = [], here = taken.get(x.id) ?? new Set<string>();
      for (const o of list) {
        const why = o.how === 'cannot' ? o.why : !seen && o.how === 'choose' ? 'Look at it in the app and choose.' : seen && seen[o.id] !== o.seen ? 'It changed while you were looking. Look at it again.' : ''; if (why) { left.push({ name: o.name, why }); continue; }
        writeScript(join(x.path, o.file), o.text); files.push(o.file); here.add(fingerprint(all!.get(o.id)!.source));
      }
      taken.set(x.id, here); return { files, left };
    },
    /** Says which models the game needs in its place, or takes that back. Nothing is removed from Studio or from the game's files. */
    async need(x: Game, names: string[], needed: boolean) {
      const v = await version(x), no = unneeded(x.id), stands = new Set(v.placed?.map((p) => p.model));
      for (const name of names) {
        const m = v.models.find((y) => y.name === name); if (!m) throw new Error(`There is no model ${name} any more`);
        if (needed) delete no[name]; else if (stands.has(name)) throw new Error(`${name} is placed in the world, so the game needs it`); else no[name] = m.key;
      }
      for (const k of Object.keys(no)) if (!v.models.some((m) => m.name === k)) delete no[k];
      db.run('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', `unneeded-${x.id}`, JSON.stringify(no));
      const s = seen.get(x.id); if (s && !needed) { s.waiting = s.waiting.filter((n) => !names.includes(n)); s.models = s.waiting.length; } d.onChange();
    },
    install() {
      if (!d.rojo) throw new Error(NO_ROJO);
      if (!d.pluginsDir && !process.env.GAME_MAKER_PLUGINS && !existsSync(join(process.env.LOCALAPPDATA ?? '', 'Roblox'))) throw new Error('Roblox Studio is not installed for this Windows user');
      mkdirSync(dir, { recursive: true }); writeFileSync(target, source()); d.onChange();
    },
    remove() { if (installed()) rmSync(target); d.onChange(); },
    /** The game's own place. Once the owner saved it, it is their file and only the plugin changes it. */
    async place(x: Game) {
      const file = join(x.path, `${basename(x.path)}.rbxl`); await known(x);
      // Yours from the first time you save it. Until then it is only a copy of the game's files, so it is made again from the newest ones, unless it is open now.
      if (existsSync(file) && (!untouched(x) || openInStudio(file))) return file;
      if (x.imported) throw new Error(`The map of this game is not in its files, so opening it from here would show an empty place. Connect your online place instead, or save a copy of it as ${file}.`);
      const project = withLighting(markedProject(x.path, mark(x.id)));
      try { await outside(x.path, join(cfg.dataDir, 'builds', `place-${x.id}`), project, (f) => build(f, file)); } catch (e) { if (existsSync(file) && /being used|denied|os error (5|32)/i.test(String(e))) return file; throw e; }
      writeFileSync(note(x.id), print(file)); return file;
    },
    untouched, tests: { url: testUrl(port), saves },
    async lookBack() { for (const x of db.all<Game>('SELECT * FROM games')) await known(x); },
    installed,
  };
}
export type Studio = ReturnType<typeof studio>;
