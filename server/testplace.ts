// What makes one version of a game playable in Studio before it is approved: datastores that work, and the owner's own map.
import { type Anim, forStudio, makeAnimation } from './animation.ts';
import { mapApply } from './store.ts';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { arrangeLuau } from './arrange.ts';
import type { Item } from './place.ts';
import { keyOf } from './models.ts';
import { part as readPart } from './reading.ts';
import type { Shaped } from './shapes.ts';
import { capture, playerStores, togetherStores, type Entry, type Stores, type TestPlayer } from './testplayers.ts';

const NAME = 'BrickForemanTestData', MAX = 40e6;
/** What a script says instead of game:GetService("DataStoreService"). On one line, so line numbers stay the same. */
export const SAVES = `require(game:GetService("ReplicatedStorage"):WaitForChild("${NAME}"))`;
const Q = `(?:"|'|&quot;|&apos;)DataStoreService(?:"|'|&quot;|&apos;)`, ASKS = new RegExp(`\\bgame\\s*(?::\\s*(?:GetService|FindService)\\s*(?:\\(\\s*${Q}\\s*\\)|${Q})|\\.DataStoreService\\b)`, 'g');
const file = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
/** Puts something inside a service of a place Rojo wrote, which may not have that service yet. */
function into(xml: string, service: string, props: string, kids: string) {
  const at = xml.search(new RegExp(`^  <Item class="${service}" referent="[^"]*">`, 'm'));
  if (at < 0) return xml.replace(/<\/roblox>\s*$/, () => `  <Item class="${service}" referent="bf-${service}">\n    <Properties>\n      <string name="Name">${service}</string>\n${props}    </Properties>\n${kids}  </Item>\n</roblox>`);
  const end = xml.indexOf('</Properties>', at); let own = xml.slice(at, end); if (props) own = own.replace(/^.*name="HttpEnabled".*\n/m, '');
  return `${xml.slice(0, at)}${own}${props}</Properties>\n${kids}${xml.slice(end + '</Properties>'.length)}`;
}
/** The place with test data instead of datastores. `found` says whether the game uses datastores at all. */
export function withTestSaves(xml: string, access: { url: string; key: string }): { xml: string; found: boolean } {
  let found = false; const out = xml.replace(ASKS, () => { found = true; return SAVES; }); if (!found) return { xml, found };
  const source = file('./test-data.luau').replace('__URL__', access.url).replace('__KEY__', access.key).replaceAll(']]>', ']]]]><![CDATA[>');
  return { found, xml: into(into(out, 'ReplicatedStorage', '', `    <Item class="ModuleScript" referent="bf-test-data">\n      <Properties>\n        <string name="Name">${NAME}</string>\n        <string name="Source"><![CDATA[${source}]]></string>\n      </Properties>\n    </Item>\n`), 'HttpService', '      <bool name="HttpEnabled">true</bool>\n', '') };
}
/** Scripts that are in one tree and not in the other, as paths. */
function scripts(items: Item[]) { const out = new Map<string, string[]>(), walk = (l: Item[], at: string[]) => { for (const x of l) { const p = [...at, x.n]; if (x.s !== undefined) out.set(p.join('\0'), p); walk(x.k, p); } }; for (const s of items) walk(s.k, [s.c]); return out; }
/** The game's models as they go into a copy. `models` has the pieces of each .glb by its key; url and key are for shapes that could not be put in a file. */
export interface Stands { url: string; key: string; models: Record<string, Shaped>; /** Those standing in the world. */ placed: { name: string; model: string; key: string; cf: number[]; scale: number; as: string }[]; /** Those the owner has not added to ReplicatedStorage.Models yet. */ shelf: { name: string; key: string }[]; /** Those that go in as parts: `file` finds the .glb, `key` is what the plugin marks them with, `to` where they go. */ parts: { name: string; file: string; key: string; to: string[][] }[] }
type MapStep = { name: string; key: string; changes: any[] };
/** The key of a map change for a copy: with another version of a model it copies, it has to be made again. */
export function withModels(m: MapStep, s?: Stands): string {
  const all = s ? [...s.parts.flatMap((p) => p.to.map((to) => ({ key: p.key, at: to }))), ...s.shelf.map((x) => ({ key: x.key, at: ['ReplicatedStorage', 'Models', x.name] })), ...s.placed.map((x) => ({ key: x.key, at: ['ReplicatedStorage', 'Models', x.model] }))] : [];
  const paths = new Map<string, string[]>(m.changes.filter((c) => c.op === 'copy' && c.root === 'ReplicatedStorage').map((c) => [c.path.join('\0'), [c.root, ...c.path]]));
  const used = new Set([...paths.values()].flatMap((p) => all.filter((x) => x.at.every((n, i) => p[i] === n)).map((x) => x.key))); return [m.key, ...used].join(' ');
}
/** What makes a copy of the owner's place this version. */
export function placeWork(name: string, items: Item[], approved: Item[], saves: boolean, stands?: Stands, maps: MapStep[] = [], /** No sound, for the copies of agents. */ quiet = false, anims: Anim[] = []) {
  const now = scripts(items); return { name, items, gone: [...scripts(approved)].filter(([k]) => !now.has(k)).map(([, p]) => p), saves: saves && SAVES, stands, maps: maps.map(({ name, key, changes }) => ({ name, key, changes })), ...(quiet && { quiet: file('./mute.luau') }), ...(anims.length && { anims: anims.map(forStudio) }) };
}
/** What Studio runs to do that. `home` is where an agent's open window gets its next version. */
export function placeScript(work: ReturnType<typeof placeWork>, home?: { url: string; key: string }) {
  const json = JSON.stringify({ ...work, ...(home && { home }) });
  return file('./test-place.luau').replace('__MAPS__', mapApply).replace('__ARRANGE__', arrangeLuau).replace('__ANIMATE__', makeAnimation).replace('__WORK__', () => luaText(json));
}
/** Any text as one Luau string, whatever is in it. */
export function luaText(s: string) { let eq = '='; while (s.includes(`]${eq}]`) || s.endsWith(`]${eq}`)) eq += '='; return `[${eq}[${s}]${eq}]`; }

/** Shapes the owner's plugin put on Roblox, by what is in them. Only numbers and fingerprints. */
export function uploaded(dataDir: string) {
  const path = join(dataDir, 'uploaded.json'), all = (): Record<string, number> => { try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return {}; } };
  return { all, add(list: string) { const now = all(); let more = false; for (const x of list.split(',')) { const m = /^([0-9a-f]{8,64}):(\d{1,18})$/.exec(x); if (m && now[m[1]] !== Number(m[2])) { now[m[1]] = Number(m[2]); more = true; } } if (more) { mkdirSync(dataDir, { recursive: true }); writeFileSync(`${path}.new`, JSON.stringify(now)); renameSync(`${path}.new`, path); } } };
}

/** Everything the plugin uploaded for one owner (a user or a group), shapes and pictures, so that nothing is uploaded twice. Studio's own memory for plugins does not keep it. */
export function uploadsOf(dataDir: string, owner: string) {
  const path = join(dataDir, `uploads-${owner}.json`); if (!/^(user|group)-\d{1,18}$/.test(owner)) throw new Error('Unknown owner');
  const all = (): Record<string, number> => { try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return {}; } };
  return { all, add(list: string) { const now = all(); for (const x of list.split(',')) { const m = /^([\w.-]{8,80}):(\d{1,18})$/.exec(x); if (m) now[m[1]] = Number(m[2]); } mkdirSync(dataDir, { recursive: true }); writeFileSync(`${path}.new`, JSON.stringify(now)); renameSync(`${path}.new`, path); } };
}

/** The same model, with the numbers of shapes that are on Roblox, for when they could not be put in files. */
export function withAssets(m: Shaped, dataDir: string): Shaped {
  if (m.folder) return m; const ids = uploaded(dataDir).all(), on = (p: any) => ids[p.key] ? { ...p, asset: ids[p.key] } : p;
  return { ...m, ...(m.pieces && { pieces: m.pieces.map(on) }), ...(m.groups && { groups: m.groups.map((g) => ({ ...g, pieces: g.pieces.map(on), models: g.models.map((x: any) => ({ ...x, pieces: x.pieces.map(on) })) })) }) };
}
/** One set of saves: the owner's own progress in a game, the test player they picked, or what one agent's test saved. */
export const slotOf = (game: number, of?: 'player' | { task: number }) => !of ? `${game}` : of === 'player' ? `${game}-player` : `${game}-task${of.task}`;
/** What games saved while they were tried, one file for each set of saves. Only a place made for a test knows the key to it. */
export function testSaves(dataDir: string, secret: string, changed: () => void = () => {}) {
  const dir = join(dataDir, 'test-data'), path = (id: string) => join(dir, `${id}.json`), key = (id: string) => `${id}.${createHmac('sha256', secret).update(`test-data ${id}`).digest('hex')}`;
  const who = new Map<string, { id: number; name: string }>(), offered = new Map<string, Map<string, string>>(), nexts = new Map<string, { token: string; work: string }>(), /** Which start of a set of saves is the current one. */ rounds = new Map<string, string>(), afresh = (id: string) => { who.delete(id); rounds.set(id, randomBytes(9).toString('hex')); };
  const write = (id: string, all: Stores) => { mkdirSync(dir, { recursive: true }); writeFileSync(`${path(id)}.new`, JSON.stringify(all)); renameSync(`${path(id)}.new`, path(id)); };
  const read = (id: string): Stores => { try { return JSON.parse(readFileSync(path(id), 'utf8')); } catch { return {}; } };
  return {
    key, /** Games that have some. */ games: () => { try { return readdirSync(dir).flatMap((f) => /^\d+\.json$/.test(f) ? [parseInt(f)] : []); } catch { return []; } },
    /** Starts a set of saves over, empty or as this test player. */ start(id: string, p?: TestPlayer) { afresh(id); if (p) write(id, playerStores(p)); else rmSync(path(id), { force: true }); },
    /** The same for a test with several players: one test player for each, or none. */ startTogether(id: string, all: (TestPlayer | undefined)[]) { afresh(id); write(id, togetherStores(all)); },
    /** What was saved, as a test player anyone can be. */
    capture(id: string, about: string) { const w = who.get(id), all = read(id); if (!w || !Object.values(all).some((x) => Object.keys(x).length)) throw new Error('The game has not saved anything for the player yet. Play until it does, or stop playing: many games save when the player leaves.'); return capture(all, w, about); },
    clear(id: string) { rmSync(path(id), { force: true }); changed(); },
    /** Keeps the next version for a window that is open, and gives the number it asks for. */
    next(id: string, work: string) { const token = randomBytes(9).toString('hex'); nexts.set(id, { token, work }); return token; },
    /** The model files one test may read. Returns how a placed model finds its own. */
    offer(id: string, paths: string[]) { const m = new Map(paths.map((p) => [keyOf(p), p])); offered.set(id, m); return new Map([...m].map(([k, p]) => [p, k])); },
    async answer(req: IncomingMessage, res: ServerResponse) {
      const say = (code: number, v: unknown) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(v)); };
      const given = String(req.headers['x-test-data'] ?? ''), id = given.split('.')[0], right = key(id); if (!/^\d+(-player|-task\d+)?$/.test(id) || given.length !== right.length || !timingSafeEqual(Buffer.from(given), Buffer.from(right))) return say(403, { error: 'Unknown test' });
      // Luau writes an empty table as a list, and so does the game when it has nothing saved yet.
      const q = new URL(req.url!, 'http://localhost').searchParams, want = q.get('model'), next = q.get('next');
      if (next) { const n = nexts.get(id); if (n?.token !== next) return say(404, { error: 'No such version' }); nexts.delete(id); res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); return void res.end(n.work); }
      if (want) {
        const path = offered.get(id)?.get(want), part = q.get('part') ?? ''; if (!path) return say(404, { error: 'No such model' });
        try { const text = await readPart(path, want, part); if (text === null) return say(404, { error: 'No such part' }); res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); return void res.end(text); } catch (e: any) { return say(422, { error: e.message }); }
      }
      if (req.method === 'GET') return say(200, { stores: read(id), round: rounds.get(id) ?? '' }); if (req.method !== 'POST') return say(405, { error: 'Unknown request' });
      const parts: Buffer[] = []; let size = 0; for await (const c of req) { size += c.length; if (size > MAX) return say(413, { error: 'Too much at once' }); parts.push(c); }
      let changes: any, by: any, round: any; try { ({ changes, player: by, round } = JSON.parse(Buffer.concat(parts).toString())); } catch { /* said below */ } if (!Array.isArray(changes) || !changes.every((c) => typeof c?.store === 'string' && typeof c.key === 'string')) return say(400, { error: 'Unknown changes' });
      // A game saves once more when its player leaves. If another test player was picked meanwhile, that would take the new one's place.
      if (typeof round === 'string' && rounds.has(id) && round !== rounds.get(id)) return say(200, { ok: true });
      const all = new Map(Object.entries(read(id)).map(([k, v]) => [k, new Map(Object.entries(v))]));
      for (const c of changes) { const s = all.get(c.store) ?? new Map<string, Entry>(); all.set(c.store, s); if (c.entry) s.set(c.key, c.entry); else s.delete(c.key); }
      if (Number.isInteger(by?.id) && typeof by.name === 'string') who.set(id, { id: by.id, name: by.name });
      const first = !existsSync(path(id)); write(id, Object.fromEntries([...all].map(([k, v]) => [k, Object.fromEntries(v)]))); say(200, { ok: true }); if (first) changed();
    },
  };
}
export type TestSaves = ReturnType<typeof testSaves>;
