// Test players: saves agents make, so that the owner can try a version as someone who is already far in the game. One small file each, in the game's folder.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const PLAYERS = 'Assets/TestPlayers', PLAYER_NAME = /^[A-Za-z0-9][\w ()'-]{0,39}$/;
/** One thing the game had saved. Whoever plays the test takes the place of {player} and {playerName}. */
export interface Save { store: string; scope?: string; ordered?: boolean; key: string; value: unknown; meta?: unknown }
export interface TestPlayer { about: string; /** Stays in the game after the approval. Without it, it is only there to check the work it came with. */ keep?: boolean; saves: Save[] }
export interface Entry { j: string; u?: number[]; m?: unknown; c: number; t: number; n: number }
export type Stores = Record<string, Record<string, Entry>>;
const slot = (s: Save) => `${s.ordered ? 'ordered' : 'standard'}/${s.store}/${s.scope ?? 'global'}`, text = (v: unknown): v is string => typeof v === 'string' && !!v;

export function readPlayer(json: string, name: string): TestPlayer {
  const file = `${PLAYERS}/${name}.json`, bad = (why: string): never => { throw new Error(`${file}: ${why}`); };
  if (!PLAYER_NAME.test(name)) bad('name the file with up to 40 letters, numbers, spaces, dashes or brackets');
  let p: any; try { p = JSON.parse(json); } catch (e: any) { bad(`not valid JSON: ${e.message}`); }
  if (!p || typeof p !== 'object' || !text(p.about) || p.about.length > 200) bad('"about" must say in up to 200 characters who this is, like "Has $50,000 and 10 cars"');
  if (p.keep !== undefined && typeof p.keep !== 'boolean') bad('"keep" must be true or false');
  if (!Array.isArray(p.saves) || !p.saves.length || p.saves.length > 500) bad('"saves" must be a list of 1 to 500 saves, like {"store": "PlayerData", "key": "Player_{player}", "value": {"cash": 100}}');
  const had = new Set<string>();
  for (const [i, s] of p.saves.entries()) {
    const at = `save ${i + 1}`; if (!s || typeof s !== 'object') bad(`${at} must be an object`);
    if (!text(s.store) || s.store.length > 50) bad(`${at} needs the "store" name the game passes to GetDataStore`); if (s.scope !== undefined && !text(s.scope)) bad(`${at}: "scope" must be a text`);
    if (!text(s.key) || s.key.length > 60) bad(`${at} needs the "key" the game saves under, with {player} where the user id goes`);
    if (s.value === undefined || s.value === null) bad(`${at} needs a "value"`); if (s.ordered && !Number.isInteger(s.value)) bad(`${at}: an ordered store only takes whole numbers`);
    const id = `${slot(s)}\0${s.key}`; if (had.has(id)) bad(`${at} has the same store and key as an earlier one`); had.add(id);
  }
  return p;
}
export const playerStores = (p: TestPlayer, now = Date.now()): Stores => { const out: Stores = {}; for (const s of p.saves) (out[slot(s)] ??= {})[s.key] = { j: JSON.stringify([s.value]), ...(s.meta !== undefined && { m: s.meta }), c: now, t: now, n: 1 }; return out; };

/** The saves of several test players for a test in which they all play, with the numbers Studio gives them: -1, -2 and so on. What they share, the first one brings. */
export function togetherStores(all: (TestPlayer | undefined)[], now = Date.now()): Stores {
  const out: Stores = {}; all.forEach((p, i) => { if (!p) return; const id = -(i + 1), fill = (s: string) => s.replaceAll('"{player:number}"', String(id)).replaceAll('{playerName}', `Player${i + 1}`).replaceAll('{player}', String(id));
    for (const [slot, keys] of Object.entries(playerStores(p, now))) for (const [key, e] of Object.entries(keys)) { const k = fill(key); (out[slot] ??= {})[k] ??= { ...e, j: fill(e.j), ...(k !== key && { u: [id] }) }; } });
  return out;
}

/** Turns what a test saved into a test player: the account that played it is taken out, so it fits anyone. */
export function capture(stores: Stores, who: { id: number; name: string }, about: string): TestPlayer {
  const esc = who.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), id = new RegExp(`(?<!\\d)${who.id}(?!\\d)`, 'g'), name = new RegExp(`(?<!\\w)${esc}(?!\\w)`, 'g'), say = (s: string) => s.replace(id, '{player}').replace(name, '{playerName}');
  const plain = (v: any): any => typeof v === 'string' ? say(v) : v === who.id ? '{player:number}' : Array.isArray(v) ? v.map(plain) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [say(k), plain(x)])) : v;
  const saves: Save[] = []; for (const [at, all] of Object.entries(stores)) {
    const m = /^(standard|ordered)\/(.*)\/([^/]*)$/s.exec(at); if (!m) continue;
    for (const [key, e] of Object.entries(all)) saves.push({ store: m[2], ...(m[3] !== 'global' && { scope: m[3] }), ...(m[1] === 'ordered' && { ordered: true }), key: say(key), value: plain(JSON.parse(e.j)[0]), ...(e.m !== undefined && !(Array.isArray(e.m) && !e.m.length) && { meta: plain(e.m) }) });
  }
  return { about, saves };
}
export const playerNames = (dir: string) => { const d = join(dir, PLAYERS); return existsSync(d) ? readdirSync(d).filter((f) => /\.json$/i.test(f)).map((f) => f.slice(0, -5)).sort() : []; };
export function openPlayer(dir: string, name: string): TestPlayer {
  const all = playerNames(dir); if (!all.includes(name)) throw new Error(`There is no test player "${name}".${all.length ? ` There are: ${all.join(', ')}.` : ''}`);
  return readPlayer(readFileSync(join(dir, PLAYERS, `${name}.json`), 'utf8'), name);
}
