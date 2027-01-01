// What the owner takes over from a friend's game: a model into the own library, and the friend's approved code as a folder that the orchestrator and agents can read.
// Everything that arrives is checked here, whatever the other app says: names, sizes, and that a file is what it claims to be.
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Friends } from './friends.ts';
import { noCode, type FriendAssets, type FriendCode, type FriendGame, type FriendPack } from './friendapp.ts';
import { says, type Saying } from './friendsays.ts';
import { inside } from './gate.ts';
import { SOURCES, type Models } from './models.ts';

const MB = 1024 * 1024, MOST = { glb: 60 * MB, texture: 20 * MB, source: 200 * MB, picture: 12 * MB, all: 260 * MB }, CODE = 80 * MB, LONGEST = 30 * 60_000;
/** Names Windows keeps for itself, or cannot write. */
const ODD = /(^|\/)(con|prn|aux|nul|com\d|lpt\d)(\.|\/|$)|[<>:"|?*\\\u0000-\u001f]|[. ](\/|$)|(^|\/)\.\.?(\/|$)|\/\//i;
/** A model may only point at textures next to it, never at a website or another folder. */
function rightModel(b: Buffer) {
  if (b.length < 20 || b.toString('latin1', 0, 4) !== 'glTF' || b.readUInt32LE(4) !== 2 || b.readUInt32LE(8) !== b.length || b.readUInt32LE(16) !== 0x4e4f534a) return false; const n = b.readUInt32LE(12); if (20 + n > b.length) return false;
  let j: any; try { j = JSON.parse(b.toString('utf8', 20, 20 + n)); } catch { return false; } return [...(Array.isArray(j.buffers) ? j.buffers : []), ...(Array.isArray(j.images) ? j.images : [])].every((x) => x?.uri === undefined || (typeof x.uri === 'string' && (/^data:/.test(x.uri) || /^[\w -][\w %.-]*\.(?:png|jpe?g)$/i.test(x.uri))));
}
const isPicture = (b: Buffer) => b.toString('latin1', 1, 4) === 'PNG' ? 'png' : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? 'jpg' : null;
const right = (kind: string, as: string, b: Buffer) => kind === 'glb' ? rightModel(b) : kind === 'texture' || kind === 'picture' ? !!isPicture(b) : as === 'source.vforge' ? /^\s*\{\s*"format"\s*:\s*"vertex-forge"/.test(b.toString('latin1', 0, 80)) : as === 'source.blend' && (b.toString('latin1', 0, 7) === 'BLENDER' || b.readUInt32BE(0) === 0x28b52ffd || (b[0] === 0x1f && b[1] === 0x8b));
const text = (v: unknown, most: number) => typeof v === 'string' ? v.slice(0, most) : '';

/** The games of one friend, for the list of games. While they are away it is the list from the last time. */
export interface FriendGames { friend: number; name: string; here: boolean; problem: string; games: FriendGame[] }
export interface Copying { friend: number; game: number; item: string; name: string; done: number; of: number }
export function friendCopies(d: { friends: Friends; models: Models; /** Where the code of friends is kept. */ dir: string; changed: () => void; /** Remembers which games friends had. */ last?: { read: () => Record<string, FriendGame[]>; write: (v: Record<string, FriendGame[]>) => void } }) {
  try { for (const x of readdirSync(d.dir)) if (/^part-[\da-f-]{36}$/.test(x)) rmSync(join(d.dir, x), { recursive: true, force: true }); } catch { /* nothing was left from before, or it is in use */ }
  let now: Copying | null = null; const taking = new Map<string, Promise<string>>(), busy = new Map<string, Promise<{ folder: string; files: number }>>();
  const who = (id: number) => { const f = d.friends.info().friends.find((x) => x.id === id); if (!f) throw new Error('You are not linked with this friend.'); return f; };
  /** Tells which copy in the library is which model of the friend. Their later version is another one. */
  const mark = (friend: number, key: string) => `friend-${friend}-${createHash('sha256').update(String(key)).digest('hex').slice(0, 20)}`;
  /** Both numbers come from outside and become a folder, so they have to be numbers. */
  const number = (n: unknown) => { if (!Number.isSafeInteger(n) || (n as number) < 1) throw new Error('Unknown number'); return String(n); }, folder = (friend: number, game: number) => join(d.dir, number(friend), number(game));
  async function copy(friend: number, game: number, item: string): Promise<string> {
    const f = who(friend), started = Date.now(), p = await d.friends.ask<FriendPack>(friend, 'pack', { game, item }), share = mark(friend, p.key), had = d.models.list().find((m) => m.share === share); if (had) return `model-${had.id}`;
    const files = (Array.isArray(p?.files) ? p.files : []).filter((x) => x && typeof x === 'object'), one = (kind: string) => files.filter((x) => x.kind === kind), all = files.reduce((n, x) => n + x.size, 0); if (one('glb').length !== 1 || files.length > 40) throw new Error('This is not a whole model.');
    for (const x of files) { if (!(x.kind in MOST) || x.kind as string === 'all' || !Number.isInteger(x.size) || x.size < 1 || typeof x.path !== 'string') throw new Error('This has a file in it that cannot be kept.'); if (x.size > MOST[x.kind]) throw new Error(`${x.kind === 'source' ? 'Its editable file' : 'A file of it'} is ${Math.round(x.size / MB)} MB. At most ${MOST[x.kind] / MB} MB can be copied.`); } if (all > MOST.all) throw new Error(`All of it together is ${Math.round(all / MB)} MB. At most ${MOST.all / MB} MB can be copied.`);
    const tmp = join(d.dir, `part-${randomUUID()}`), at = new Map<FriendPack['files'][number], string>(); mkdirSync(tmp, { recursive: true }); now = { friend, game, item, name: text(p.name, 80), done: 0, of: all }; d.changed();
    try {
      for (const [i, x] of files.entries()) {
        if (x.kind === 'source' && !SOURCES.some((s) => x.as === `source.${s}`)) throw new Error('This has a file in it that cannot be kept.'); const to = join(tmp, String(i)), w = await open(to, 'w'); let n = 0;
        try { for await (const b of d.friends.file(friend, x.path)) { n += b.length; if (n > x.size) throw new Error('A file did not arrive in one piece. Try again.'); if (Date.now() - started > LONGEST) throw new Error('This takes too long. Try again when the connection is better.'); await w.writeFile(b); now.done += b.length; d.changed(); } } finally { await w.close(); }
        const b = readFileSync(to); if (n !== x.size) throw new Error('A file did not arrive in one piece. Try again.'); if (x.kind === 'picture') { const type = isPicture(b); if (type) { renameSync(to, `${to}.${type}`); at.set(x, `${to}.${type}`); } continue; } // a picture of another kind is left out
        if (!right(x.kind, x.as, b)) throw new Error(`${x.kind === 'texture' ? 'A texture of it' : x.kind === 'glb' ? 'The model' : 'Its editable file'} is damaged or not what it says it is, so nothing was copied.`); at.set(x, to);
      }
      const m = d.models.add({ name: text(p.name, 80), about: text(p.about, 2000), how: text(p.how, 20_000), tags: p.tags, file: text(p.file, 80), by: `${f.name} (${f.way === 'github' ? 'GitHub' : 'Discord'})`, share }, { glb: at.get(one('glb')[0])!, textures: one('texture').map((x) => ({ as: String(x.as), path: at.get(x)! })), sources: one('source').map((x) => ({ type: x.as.split('.').pop()!, path: at.get(x)! })), pictures: one('picture').flatMap((x) => at.get(x) ?? []) });
      return `model-${m.id}`;
    } finally { now = null; rmSync(tmp, { recursive: true, force: true }); d.changed(); }
  }
  /** Makes the folder the same as the friend's approved code. Only what is new or different travels. */
  async function bring(friend: number, game: number): Promise<{ folder: string; files: number }> {
    const list = await d.friends.ask<FriendCode>(friend, 'code', { game }), to = folder(friend, game), note = `${to}.json`; let had: Record<string, string> = {}; try { had = JSON.parse(readFileSync(note, 'utf8')); } catch { /* none yet */ } if (!existsSync(to)) had = {};
    const names = new Set<string>(), want = (Array.isArray(list?.files) ? list.files : []).filter((f) => typeof f?.path === 'string' && f.path.length < 220 && /^[\da-f]{40,64}$/.test(f.id) && Number.isInteger(f.size) && f.size >= 0 && !noCode(f.path) && !ODD.test(f.path) && !names.has(f.path.toLowerCase()) && !!names.add(f.path.toLowerCase())).slice(0, 10_000); if (want.reduce((n, f) => n + f.size, 0) > CODE) throw new Error('The code of this game is too much to bring over.');
    const next: Record<string, string> = {}; for (const [path, id] of Object.entries(had)) if (want.some((f) => f.path === path)) next[path] = id; else { const at = inside(d.dir, join(to, path)); if (at) rmSync(at, { force: true }); }
    const need = want.filter((f) => next[f.path] !== f.id); mkdirSync(to, { recursive: true });
    for (let i = 0; i < need.length;) {
      const some: typeof need = []; for (let n = 0; i < need.length && some.length < 400 && (!some.length || n + need[i].size < 2e6); i++) { some.push(need[i]); n += need[i].size; }
      const texts = await d.friends.ask<string[]>(friend, 'texts', { game, ids: some.map((f) => f.id) }); if (!Array.isArray(texts) || texts.length !== some.length) throw new Error('The code did not arrive in one piece. Try again.');
      for (const [k, f] of some.entries()) { const at = join(to, f.path); if (!inside(to, at) || typeof texts[k] !== 'string') throw new Error('The code did not arrive in one piece. Try again.'); mkdirSync(dirname(at), { recursive: true }); writeFileSync(at, texts[k]); next[f.path] = f.id; } writeFileSync(note, JSON.stringify(next));
    }
    writeFileSync(note, JSON.stringify(next)); return { folder: to, files: want.length };
  }
  const once1 = <T>(m: Map<string, Promise<T>>, k: string, f: () => Promise<T>) => { const had = m.get(k); if (had) return had; const p = f().finally(() => m.delete(k)); m.set(k, p); return p; }; let last: Promise<unknown> = Promise.resolve();
  return {
    copying: () => now, dir: d.dir,
    /** The assets of a friend's game, and which of them are in the library here already. */
    async assets(friend: number, game: number): Promise<FriendAssets> { const a = says.assets(await d.friends.ask(friend, 'assets', { game })), have = new Map(d.models.list().map((m) => [m.share, `model-${m.id}`])); return { ...a, models: a.models.map(({ key, ...m }) => { const saved = have.get(mark(friend, key ?? '')); return saved ? { ...m, saved } : m; }) }; },
    /** Copies a model into the library, one at a time, and says where it is there. */
    take: (friend: number, game: number, item: string) => once1(taking, `${friend} ${game} ${item}`, () => { const p = last.then(() => copy(friend, game, item)); last = p.catch(() => {}); return p; }),
    code: (friend: number, game: number) => once1(busy, `${friend} ${game}`, () => bring(friend, game)),
    /** The games a friend shows now. Code of any other leaves this PC. */
    async games(friend: number): Promise<FriendGame[]> { const l = says.games(await d.friends.ask(friend, 'games')), at = join(d.dir, number(friend)); if (existsSync(at)) for (const x of readdirSync(at)) { const id = Number(x.replace(/\.json$/, '')); if (Number.isSafeInteger(id) && id > 0 && !l.some((g) => g.id === id)) this.forget(friend, id); } return l; },
    /** The games of every friend. One who is slow to answer does not hold up the others. */
    async list(wait = 4000): Promise<FriendGames[]> {
      const had = d.last?.read() ?? {}, on = d.friends.info().friends.filter((f) => f.state === 'linked'), got = await Promise.all(on.map(async (f): Promise<FriendGames> => {
        const old = (had[f.id] ?? []).map((g) => ({ ...g, working: 0, ready: 0 })), base = { friend: f.id, name: f.name, here: f.here, problem: f.problem }; if (!f.here) return { ...base, games: f.problem ? [] : old };
        let late: NodeJS.Timeout | undefined; try { return { ...base, games: await Promise.race([this.games(f.id), new Promise<FriendGame[]>((r) => { late = setTimeout(() => r(old), wait); })]) }; } catch { return { ...base, games: old }; } finally { clearTimeout(late); }
      })), next = Object.fromEntries(got.filter((f) => f.games.length).map((f) => [f.friend, f.games.map(({ id, name, place }) => ({ id, name, place, working: 0, ready: 0 }))])); if (JSON.stringify(next) !== JSON.stringify(had)) d.last?.write(next); return got;
    },
    /** Any other question about a game of a friend, with the answer in its proper shape. */
    look: async <K extends Exclude<Saying, 'assets' | 'games'>>(friend: number, what: K, b: object): Promise<ReturnType<(typeof says)[K]>> => says[what](await d.friends.ask(friend, what, b)) as ReturnType<(typeof says)[K]>,
    /** The friend's code leaves this PC when they are not linked any more, or do not show that game any more. */
    forget(friend: number, game?: number) { rmSync(game === undefined ? join(d.dir, number(friend)) : folder(friend, game), { recursive: true, force: true }); if (game !== undefined) rmSync(`${folder(friend, game)}.json`, { force: true }); },
  };
}
export type FriendCopies = ReturnType<typeof friendCopies>;
