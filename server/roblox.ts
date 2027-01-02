import { KEYS } from './keys.ts';
import { restartNote } from './restartnote.ts';
import { gunzipSync } from 'node:zlib';
import type { Entry, Where } from './savedata.ts';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import type { Db, Game } from './db.ts';
import { createHash } from 'node:crypto';
import { gameImages, imageSize, madeForPage } from './images.ts';
import { gameModels } from './models.ts';
import { compareUpdate, DAYS, readNumbers, type Effect, type Numbers, type Update } from './numbers.ts';

/** A picture of the game: "asset:1" is on Roblox, "file:a.png" is still only on this PC. url is null while Roblox checks it. */
export interface Art { id: string; url: string | null }
/** The place the owner builds in on Roblox. A game this app made there is kept as a file here and only sent there, so that one does not count. */
export const onlinePlace = (g: Game): { universe: number; place: number } | null => { const s: Saved = g.roblox ? JSON.parse(g.roblox) : {}; return s.universe && s.place && !s.made ? { universe: s.universe, place: s.place } : null; };
/** The owner's place on Roblox as a file on this PC. why: this is an older one, because the newest could not be fetched. */
export interface OnlineCopy { file: string; version: number; why?: string }
/** A version of the place as Roblox keeps it. live: it was published. */
export interface SavedPlace { version: number; at: number; live: boolean }
export interface RobloxPage {
  linked: { universe: number; place: number } | null; /** Put there by this app, but built there since; that can be undone. */ moved: boolean; title: string; about: string; icon: string | null; /** Roblox does not show the new icon yet. */ iconWait: boolean; images: Art[]; /** Made by agents and approved. */ made: { name: string; url: string; square: boolean; /** Meant for the Roblox page; the others can still be the icon of a pass or product. */ page: boolean; /** It was, and the owner took it off the list. */ away?: boolean }[];
  info: { by: string; players: number; visits: number; favorites: number; updated: string } | null; visibility: 'public' | 'private' | null;
  /** What would be pushed: the place kept for Studio, or one built from the files when there is none. */
  place: { from: 'studio' | 'files'; saved: number | null; models: number }; pushed: { at: number; version: number } | null; /** Built in its place on Roblox, so publishing from here would replace that; possible is false when there is no map here to replace it with. */ online: { possible: boolean; /** The newest version saved there, and whether players have it. null: not known. */ saved: SavedPlace | null; /** The key may fetch it, so it can be published from here. */ may: boolean } | null;
  key: RobloxKey; busy: string; problem: string;
  /** The group a new game goes to, or null for the owner's own account. */
  group: Group | null;
  animations: Motion[]; sounds: MadeSound[]; /** Approved videos for the game's page. The owner uploads them. */ trailers: { name: string; video: string; picture: string; seconds: number; at: number }[];
  /** Page changes that did not reach Roblox yet. */ unsent: boolean; /** false: Roblox did not say what is on the page now, so nothing here may replace it. */ known: boolean;
}
/** An approved animation. changed: Roblox still has the version before. */
export interface Motion { name: string; about: string; says: string; state: 'new' | 'changed' | 'on'; asset: string | null }
/** An approved sound in the version the owner picked. */
export interface MadeSound extends Motion { loop: boolean; seconds: number; bars: number[]; /** Its file: /sounds/<key>.wav */ key: string }
interface Sending<T> { list: (game: number) => Promise<T[]>; file: (game: number, name: string) => Promise<{ file: string; key: string; about: string }>; sent: (game: number, name: string, asset: string, key: string) => Promise<void> }
export interface Group { id: number; name: string }
/** From what the owner's role in the group may do with its games. It is a strong hint; Roblox decides when it is tried. "unknown": the key could not see the role. */
export interface GroupChoice extends Group { role: string; icon: string | null; can: 'yes' | 'no' | 'unknown'; /** Whether the key covers uploading pictures for this group. */ pictures: boolean }
export interface Owners { me: string; checked: boolean; groups: GroupChoice[] }
export interface RobloxKey { state: 'none' | 'ok' | 'bad' | 'unknown'; name: string; missing: string[] }
export interface PageEdit { title: string; about: string; icon?: string; images?: string[]; /** false: only pictures changed, so the title and description on Roblox stay as they are. */ text?: boolean }
/** Something players can buy with Robux. price is null when Roblox gives none. */
export interface ForSale { id: number; name: string; about: string; price: number | null; onSale: boolean; icon: string | null; /** Roblox adjusts the price by region or by itself. */ varies: boolean }
export interface Store { passes: ForSale[]; products: ForSale[]; /** The key may not see developer products. */ needs: boolean; /** What the key may make and change. */ can: { pass: boolean; product: boolean }; problems: string[] }
/** Something to make, or with item: what to change about it. Only what is given is sent. */
export interface Sell { kind: 'pass' | 'product'; item?: number; name?: string; about?: string; price?: number; onSale?: boolean; icon?: string }
/** needs: what is missing before Roblox gives any numbers. */
/** Did an update help? updates: the days on which players got a new version, newest first. listed: false when Roblox did not give them. effect is null without a full day since. */
export type UpdatePage = { needs: 'link' | 'key' | 'permission' } | { needs: null; updates: Update[]; listed: boolean; day: number | null; effect: Effect | null };
export type NumbersPage = { needs: 'link' | 'key' | 'permission'; numbers: null } | { needs: null; numbers: Numbers; /** What players do is still being asked. */ more?: boolean };
interface Saved { universe?: number; place?: number; /** Made by this app, so there was nothing of the owner's to replace. */ made?: boolean; /** So was this one, but the owner builds in its place on Roblox since. */ moved?: boolean; group?: Group; title?: string; about?: string; icon?: string; images?: string[]; /** The icon that went to Roblox last, and which one Roblox showed before it. */ sent?: { icon: string; at: number; was: string }; pushed?: { at: number; version: number } }
interface Deps { /** The place in the game's folder was never saved by the owner. */ untouched?: (g: Game) => boolean; db: Db; dataDir: string; build: (game: number) => Promise<string>; changed: () => void; ask?: typeof fetch; wait?: number; /** The game's own animations, which the owner puts on Roblox. */ animations?: Sending<Motion>; /** The same for sounds made from code. */ sounds?: Sending<MadeSound>; trailers?: (game: number) => RobloxPage['trailers'] }

const API = 'https://apis.roblox.com', EMPTY_PLACE = 95206881; // Roblox's own Baseplate, which a new game starts from
// Only permissions that Roblox's key form offers ("catalog" scopes in its docs). Its direct list of groups to publish for needs one that the form does not have.
const DATA = 'universe-datastores.objects', entryAt = (universe: number, store: string, scope: string, key: string) => { const e = encodeURIComponent; return `/cloud/v2/universes/${universe}/data-stores/${e(store)}${scope && scope !== 'global' ? `/scopes/${e(scope)}` : ''}/entries/${e(key)}`; };
const NEEDS: [scope: string, what: string][] = [['universe:write', 'make a new game'], ['universe-places:write', 'upload the game'], ['universe.place:write', 'change the title and description'], ['asset:read', 'see the images'], ['asset:write', 'change the icon and images'], ['group:read', 'see which groups you can publish to']];

/** The place for Studio lies next to the game's files. It has everything the owner built and added there. */
export function roblox({ db, dataDir, build, changed, animations: motions, sounds: noises, trailers, untouched = () => false, ask = fetch, wait = 1000 }: Deps) {
  let key = '', keyInfo: RobloxKey = { state: 'none', name: '', missing: [] }, owner = '', known: Promise<Owners> | null = null, scopes: { name: string; operations?: string[]; groupIds?: unknown[] }[] = [];
  const busy = new Map<number, string>(), problem = new Map<number, string>(), cache = new Map<string, { at: number; value: Promise<any> }>();
  const game = (id: number) => { const g = db.get<Game>('SELECT * FROM games WHERE id=?', id); if (!g) throw new Error('No such game'); return g; };
  /** What the orchestrator drew in the chat, newest first. */
  const drawnInChat = (id: number) => db.all<{ pictures: string; page: number | null }>(`SELECT pictures, page FROM messages WHERE game_id=? AND role='assistant' AND pictures<>'[]' ORDER BY id DESC LIMIT 40`, id).flatMap((m) => (JSON.parse(m.pictures) as string[]).flatMap((name) => { const file = join(dataDir, 'pasted', String(id), name), size = existsSync(file) && imageSize(readFileSync(file)); return size ? [{ name, file, square: size[0] === size[1], page: !!m.page }] : []; }));
  /** Pictures the owner took off "Made for this page", by what is in them: a new version of one with the same name shows up again. Nothing is deleted. */
  const AWAY = (id: number) => `page-away:${id}`, away = (id: number) => new Set<string>(JSON.parse(db.get<{ value: string }>('SELECT value FROM settings WHERE key=?', AWAY(id))?.value ?? '[]')), mark = (f: string) => createHash('sha1').update(readFileSync(f)).digest('hex').slice(0, 16);
  const madeHere = (g: Game) => [...gameImages(g.path).map((x) => ({ name: x.name, file: join(g.path, x.path), square: x.square, page: madeForPage(join(g.path, x.path)), url: `/games/${g.id}/images/${encodeURIComponent(x.name)}` })), ...drawnInChat(g.id).map((x) => ({ ...x, url: `/pasted/${g.id}/${x.name}` }))];
  /** The place the owner saved in Studio. One that is still as the app made it does not count: it may be older than what was approved since. */
  const studioPlace = (g: Game) => { const f = join(g.path, `${basename(g.path)}.rbxl`); return existsSync(f) && !untouched(g) ? f : null; };
  const noMap = (g: Game) => g.imported && !studioPlace(g) ? `The map of this game is not in its files, so publishing would replace your game with one that has no map. In Studio, open your place, choose File > Download a Copy, and save it as ${join(g.path, `${basename(g.path)}.rbxl`)} first.` : '';
  const saved = (g: Game): Saved => g.roblox ? JSON.parse(g.roblox) : {};
  const keep = (id: number, s: Saved) => { db.update('games', id, { roblox: JSON.stringify(s) }); changed(); };
  const line = (id: number, text: string) => { if (text) busy.set(id, text); else busy.delete(id); changed(); };
  const art = (id: number) => join(dataDir, 'roblox', String(id));
  const file = (id: number, name: string) => { const f = join(art(id), name); if (!/^[\w-]+\.(png|jpe?g)$/.test(name) || !existsSync(f)) throw new Error('That picture is no longer there'); return f; };

  /** What anybody can see, no key needed. */
  const look = (url: string, fresh = 60_000): Promise<any> => {
    const hit = cache.get(url); if (hit && Date.now() - hit.at < fresh) return hit.value;
    const value = ask(url, { signal: AbortSignal.timeout(15_000) }).then((r) => { if (!r.ok) throw new Error(`Roblox answered ${r.status}`); return r.json(); });
    cache.set(url, { at: Date.now(), value }); value.catch(() => cache.delete(url)); return value;
  };
  async function call(what: string, method: string, path: string, body?: object | FormData | Buffer) {
    if (!key) throw new Error('Save a Roblox API key first');
    const form = body instanceof FormData, raw = Buffer.isBuffer(body);
    const once = () => ask(API + path, { method, signal: AbortSignal.timeout(180_000), headers: { 'x-api-key': key, ...(form || !body ? {} : { 'Content-Type': raw ? 'application/octet-stream' : 'application/json' }) }, body: !body ? undefined : form ? body : raw ? new Uint8Array(body) : JSON.stringify(body) })
      .catch(() => { throw Object.assign(new Error(`Could not ${what}: Roblox could not be reached.`), { unsure: true }); });
    let r = await once(); for (let i = 0; method === 'GET' && (r.status === 429 || r.status >= 500) && i < 3; i++) { await new Promise((ok) => setTimeout(ok, wait * 2 ** i)); r = await once(); } // Roblox is often only busy for a moment. What changes something is never sent twice
    const v: any = await r.json().catch(() => ({})); if (r.ok) return v;
    const said = String(v.message ?? v.errors?.[0]?.message ?? v.detail ?? v.title ?? '').slice(0, 300);
    if (r.status === 401 && /key/i.test(said)) { keyInfo = { ...keyInfo, state: 'bad' }; changed(); }
    throw Object.assign(new Error(`Could not ${what}: ${r.status === 401 ? 'Roblox does not accept your API key.' : r.status === 403 ? `your account or your API key is not allowed to do this.${said ? ` (${said})` : ''}` : r.status === 409 && /^\/(game-passes|developer-products)\//.test(path) ? said || 'it clashes with something Roblox has already. Check the list and try again.' : /\/data-stores\//.test(path) && (r.status === 409 || r.status === 412) ? 'the game saved something newer there in the meantime.' : r.status === 409 ? 'the game is open in Studio with Team Create. Close it there first.' : r.status === 429 ? 'that was too often. Wait a minute.' : said || (r.status >= 500 ? `Roblox has trouble right now and answered ${r.status}. Try again in a few minutes.` : `Roblox answered ${r.status}`)}`), { unsure: r.status >= 500, status: r.status });
  }
  const reading = new Map<number, { first: Promise<Numbers>; all: Promise<Numbers> }>();
  // Roblox allows 30 questions a minute for everybody with a key of the same owner, counted apart for values and for names. A few are left for others.
  const minute = wait * 60, EACH = 27, lanes = new Map<string, { sent: number[]; until: number; line: { late: boolean; go: () => void }[]; timer: NodeJS.Timeout | null }>();
  const laneOf = (path: string) => { const k = /\/operations\//.test(path) ? '' : /dimension-values$/.test(path) ? 'names' : 'values'; let l = lanes.get(k); if (!l) lanes.set(k, l = { sent: [], until: 0, line: [], timer: null }); return { l, free: !k }; };
  function move(l: ReturnType<typeof laneOf>['l']) {
    const now = Date.now(); l.sent = l.sent.filter((t) => now - t < minute); while (l.line.length && now >= l.until && l.sent.length < EACH) { const i = l.line.findIndex((x) => !x.late); l.sent.push(now); l.line.splice(Math.max(0, i), 1)[0].go(); }
    if (l.line.length && !l.timer) { l.timer = setTimeout(() => { l.timer = null; move(l); }, Math.max(5, l.until - now, l.sent.length >= EACH ? l.sent[0] + minute - now : 0)); l.timer.unref?.(); }
  }
  /** Asks Roblox's numbers service. It answers a key without the permission the same way as a wrong key, so that says nothing about the key itself. */
  async function askNumbers(path: string, body?: object, late = false) {
    const { l, free } = laneOf(path); for (let i = 0, full = 0; ; i++) {
      if (!free) await new Promise<void>((go) => { l.line.push({ late, go }); move(l); });
      const r = await ask(API + path, { method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(60_000), headers: { 'x-api-key': key, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) }).catch(() => { throw new Error('Roblox could not be reached. Try again.'); });
      if (r.status === 401 || r.status === 403) throw Object.assign(new Error('Your Roblox API key may not read the numbers of this game'), { needs: 'permission' });
      const v: any = await r.json().catch(() => ({})); if (r.ok || (v.error && r.status < 429)) return v;
      if (r.status === 429 && v.error?.code !== 3000) { if (++full > 5) throw new Error('Roblox gets too many questions about your numbers right now. Try again in a few minutes.'); const s = Number(r.headers.get('retry-after') || r.headers.get('x-ratelimit-reset')) || 5 * full; l.until = Math.max(l.until, Date.now() + Math.min(60, s + 1) * wait); if (free) await new Promise((ok) => setTimeout(ok, l.until - Date.now())); i--; continue; }
      if ((r.status !== 429 && r.status < 500) || v.error?.code === 3000 || i >= 2) throw new Error(String(v.error?.message ?? v.message ?? '') || `Roblox answered ${r.status}`); await new Promise((ok) => setTimeout(ok, wait * 3 * (i + 1)));
    }
  }
  /** Uploads are worked on by Roblox for a while after they arrive. */
  async function finish(what: string, op: any) {
    for (let i = 0; op.path && !op.done; i++) { if (i > 90) throw new Error(`Could not ${what}: Roblox is still working on it. Look again later.`); await new Promise((r) => setTimeout(r, wait)); op = await call(what, 'GET', `/assets/v1/${op.path}`); }
    if (op.error) throw new Error(`Could not ${what}: ${op.error.message ?? 'Roblox refused it'}`); return op.response ?? op;
  }
  const request = (v: object, f?: string) => { const d = new FormData(); d.set('request', JSON.stringify(v)); if (f) d.set('fileContent', new Blob([new Uint8Array(readFileSync(f))], { type: /\.rbxm$/i.test(f) ? 'model/x-rbxm' : /\.wav$/i.test(f) ? 'audio/wav' : /\.png$/i.test(f) ? 'image/png' : 'image/jpeg' }), basename(f)); return d; };
  const upload = async (id: number, name: string, title: string, creator: object) => {
    const f = file(id, name), r = await finish('upload a picture', await call('upload a picture', 'POST', '/assets/v1/assets', request({ assetType: 'Image', displayName: title.slice(0, 50), description: 'A picture of the game', creationContext: { creator, assetPrivacy: 'OpenUse' } }, f)));
    if (!r.assetId) throw new Error('Could not upload a picture: Roblox did not say where it went'); return String(r.assetId);
  };
  /** What agents made goes to whoever owns the game there. One that fails stops the rest; those before it are written down already. */
  const sendMade = (id: number, kind: 'animation' | 'sound', from: Sending<unknown> | undefined, names: string[]) => {
    const one = kind === 'sound' ? 'a sound' : 'an animation', where = kind === 'sound' ? 'Audio' : 'Animations'; if (!from) throw new Error(`This cannot be sent from here: ${one}`); if (!key) throw new Error('Save a Roblox API key first'); if (!saved(game(id)).universe) throw new Error(`Put the game on Roblox first: ${one} belongs to whoever owns the game there.`);
    void work(id, async () => {
      const { universe } = saved(game(id)), u = await universeOf(universe!), group = u?.group && String(u.group).replace('groups/', ''), user = u?.user && String(u.user).replace('users/', ''); if (!group && !user) throw new Error(`Roblox did not say who owns this game, so the ${kind} was not sent. Try again in a moment.`); if (!group && user !== owner) throw new Error(`This game belongs to another account than your API key, so ${one} from here would not play in it.`);
      for (const [i, name] of names.entries()) {
        const n = names.length > 1 ? ` (${i + 1} of ${names.length})` : ''; line(id, `Preparing the ${kind} ${name}${n}`); const a = await from.file(id, name); line(id, `Sending the ${kind} ${name}${n}`); const doing = `put the ${kind} ${kind === 'sound' ? `${name} ` : ''}on Roblox`;
        const r = await finish(doing, await call(doing, 'POST', '/assets/v1/assets', request({ assetType: kind === 'sound' ? 'Audio' : 'Animation', displayName: name.slice(0, 50), description: a.about.slice(0, 1000), creationContext: { creator: group ? { groupId: group } : { userId: user } } }, a.file)));
        if (!r.assetId) throw new Error(`Roblox did not say where the ${kind} ${name} went. Look under ${where} in the Creator Hub before you try again.`); await from.sent(id, name, String(r.assetId), a.key).catch((e) => { throw new Error(`The ${kind} ${name} is on Roblox with the ID ${r.assetId}, but that could not be written into the game: ${e.message}`); });
      }
      return [];
    });
  };
  const allows = (scope: string, op: string) => !!key && scopes.some((x) => x.name === scope && x.operations?.includes(op)), selling = new Set<number>();
  const FETCH = 'Your Roblox API key may not fetch the place you saved on Roblox yet. In the Creator Hub, open the API key, add legacy-asset under Access Permissions, tick manage, and save. Then try again. Nothing has to be changed in the app.';
  const mayFetch = () => keyInfo.state === 'unknown' || allows('legacy-asset', 'manage');
  async function versions(place: number, token: string): Promise<{ list: SavedPlace[]; next: string }> {
    const r = await call('see what you saved on Roblox', 'GET', `/assets/v1/assets/${place}/versions?maxPageSize=50${token && `&pageToken=${encodeURIComponent(token)}`}`);
    return { list: (r.assetVersions ?? []).map((x: any) => ({ version: Number(/\/versions\/(\d+)$/.exec(x.path ?? '')?.[1] ?? 0), at: Date.parse(x.createTime) || 0, live: x.published === true })).filter((x: SavedPlace) => x.version > 0), next: r.nextPageToken ?? '' };
  }
  /** The days on which players got a new version, newest first. */
  async function updates(id: number): Promise<Update[]> {
    const { place } = saved(game(id)), since = Date.now() - DAYS * 86_400_000, days = new Map<number, Update>(); if (!place) return [];
    for (let i = 0, token = ''; i < 80; i++) {
      const { list, next } = await versions(place, token); for (const x of list) if (x.live && x.at >= since) { const day = Math.floor(x.at / 86_400_000), u = days.get(day); if (u) { u.times++; u.at = Math.max(u.at, x.at); } else days.set(day, { day, at: x.at, times: 1 }); }
      token = next; if (!token || (list.length > 1 && list[0].version > list.at(-1)!.version && list.at(-1)!.at < since)) break;
    }
    return [...days.values()].sort((a, b) => b.day - a.day);
  }
  const compared = new Map<string, { at: number; value: Promise<unknown> }>();
  /** Kept for an hour, unless it failed. */
  const hourly = <T,>(k: string, fresh: boolean, f: () => Promise<T>): Promise<T> => { const hit = compared.get(k); if (!fresh && hit && Date.now() - hit.at < 3_600_000) return hit.value as Promise<T>; const value = f(); value.catch(() => compared.delete(k)); compared.set(k, { at: Date.now(), value }); return value; };
  /** The newest version of the place on Roblox. Its docs do not say in which order they come, so one that starts with the oldest is read to the end. */
  async function newest(id: number): Promise<SavedPlace | null> {
    const { place } = saved(game(id)); let best: SavedPlace | null = null, token = '';
    for (let i = 0; i < 80; i++) {
      const { list: l, next } = await versions(place!, token);
      for (const x of l) if (!best || x.version > best.version) best = x;
      token = next; if (!token || (l.length > 1 && l[0].version > l.at(-1)!.version)) return best;
    }
    throw new Error('Could not see what you saved on Roblox: it has too many versions. Publish it in Studio.');
  }
  const seen = new Map<string, { at: number; value: Promise<SavedPlace | null> }>();
  const lastSave = (id: number) => { const k = `${id} ${saved(game(id)).place}`, hit = seen.get(k); if (hit && Date.now() - hit.at < 10_000) return hit.value; const value = newest(id); value.catch(() => seen.delete(k)); seen.set(k, { at: Date.now(), value }); return value; };
  /** The file of one version, exactly as Roblox keeps it. */
  async function placeFile(place: number, version: number): Promise<Buffer> {
    const v = await call('fetch what you saved on Roblox', 'GET', `/asset-delivery-api/v1/assetId/${place}/version/${version}`); let url: URL | null = null; try { url = new URL(v.location); } catch { /* none */ }
    if (!url || url.protocol !== 'https:' || !/(^|\.)(rbxcdn|roblox)\.com$/.test(url.hostname)) throw new Error('Could not fetch what you saved on Roblox: Roblox did not say where it is.');
    const r = await ask(url.href, { signal: AbortSignal.timeout(300_000) }).catch(() => null); if (!r?.ok) throw new Error('Could not fetch what you saved on Roblox. Try again.'); let b = Buffer.from(await r.arrayBuffer()); if (b[0] === 0x1f && b[1] === 0x8b) b = gunzipSync(b);
    if (b.subarray(0, 7).toString() !== '<roblox') throw new Error('Could not fetch what you saved on Roblox: that was not a place.'); return b;
  }
  // Copies of the owner's place on Roblox, for tests. The date of such a file is when that version was saved.
  const copies = join(dataDir, 'online'), copyOf = (id: number, place: number) => { const l = (existsSync(copies) ? readdirSync(copies) : []).flatMap((f) => { const m = /^(\d+)-(\d+)-v(\d+)\.rbxl$/.exec(f); return m && Number(m[1]) === id && Number(m[2]) === place ? [{ file: join(copies, f), version: Number(m[3]) }] : []; }); return l.sort((a, b) => b.version - a.version); };
  const looked = new Map<number, number>(), fetching = new Map<number, Promise<OnlineCopy>>(); let askedKey = 0;
  async function bring(id: number, place: number): Promise<OnlineCopy> {
    try {
      if (!key) throw new Error('Save a Roblox API key first'); if (!mayFetch() && Date.now() - askedKey > 20_000) { askedKey = Date.now(); await api.use(key, true); } if (!mayFetch()) throw new Error(FETCH);
      const v = await newest(id); if (!v) throw new Error('Roblox has no saved version of this game yet. Save it to Roblox in Studio first.'); const had = copyOf(id, place).find((x) => x.version === v.version); if (had) { looked.set(id, Date.now()); return { file: had.file, version: v.version }; }
      const b = await placeFile(place, v.version), file = join(copies, `${id}-${place}-v${v.version}.rbxl`); mkdirSync(copies, { recursive: true }); writeFileSync(`${file}.part`, b); if (v.at) utimesSync(`${file}.part`, new Date(v.at), new Date(v.at)); renameSync(`${file}.part`, file);
      looked.set(id, Date.now()); for (const x of copyOf(id, place).slice(3)) try { rmSync(x.file, { force: true }); } catch { /* next time */ } return { file, version: v.version };
    } catch (e: any) { const old = copyOf(id, place)[0]; if (old) return { ...old, why: e.message }; throw e; }
  }
  const universeOf = (u: number) => call('read the game', 'GET', `/cloud/v2/universes/${u}`).catch(() => null);
  /** Every image in order, also those Roblox has not approved yet. */
  const previews = async (place: number): Promise<{ asset: string; altText?: string }[]> => (await call('read the images', 'GET', `/assets/v1/assets/${place}?readMask=previews`)).previews ?? [];

  /** Sends title, description and pictures. One thing failing does not stop the others. What did not arrive stays saved here. */
  async function sendPage(id: number, e: PageEdit) {
    const { universe, place, group } = saved(game(id)), bad: string[] = [], { text, ...left0 } = e, left: Saved = left0, u = await universeOf(universe!), creator = u?.group ? { groupId: String(u.group).replace('groups/', '') } : !u && group ? { groupId: String(group.id) } : { userId: owner };
    const step = async (text: string, fn: () => Promise<void>) => { line(id, text); try { await fn(); } catch (x: any) { bad.push(x.message); } };
    if (text === false) { delete left.title; delete left.about; } else await step('Sending the title and description', async () => { await call('change the title and description', 'PATCH', `/cloud/v2/universes/${universe}/places/${place}?updateMask=displayName,description`, { displayName: e.title, description: e.about }); delete left.title; delete left.about; });
    if (e.icon) await step('Sending the icon', async () => { const before = (await look(iconUrl(universe!), 0).catch(() => null))?.data?.[0], a = await upload(id, e.icon!.slice(5), e.title, creator); await finish('change the icon', await call('change the icon', 'PATCH', `/assets/v1/assets/${place}?updateMask=icon`, request({ assetId: String(place), icon: `assets/${a}` }))); delete left.icon; left.sent = { icon: e.icon!.slice(5), at: Date.now(), was: before?.state === 'Completed' ? same(before.imageUrl) : '' }; });
    if (e.images) await step('Sending the images', async () => {
      const old = await previews(place!), list: { asset: string; altText?: string }[] = [];
      for (const [i, x] of e.images!.entries()) {
        const a = `assets/${x.startsWith('file:') ? await upload(id, x.slice(5), e.title, creator) : x.slice(6)}`; e.images![i] = `asset:${a.slice(7)}`; // not uploaded again if a later one fails
        list.push(old.find((p) => p.asset === a) ?? { asset: a });
      }
      await finish('change the images', await call('change the images', 'PATCH', `/assets/v1/assets/${place}?updateMask=previews`, request({ assetId: String(place), previews: list }))); delete left.images;
    });
    cache.clear(); keep(id, { universe, place, group, made: saved(game(id)).made, moved: saved(game(id)).moved, pushed: saved(game(id)).pushed, sent: saved(game(id)).sent, ...left }); return bad;
  }
  const iconUrl = (u: number) => `https://thumbnails.roblox.com/v1/games/icons?universeIds=${u}&size=512x512&format=Png`, same = (url: string) => /-([0-9a-f]{32})\//.exec(url)?.[1] ?? url; // one picture has another address for every size
  /** The icon to show: Roblox checks a new one first and shows none or the old one until then, so the owner's own stays up. */
  const iconNow = (id: number, s: Saved, t: any): { url: string | null; wait: boolean } => {
    const live: string | null = t?.state === 'Completed' ? t.imageUrl : null, age = Date.now() - (s.sent?.at ?? 0); if (!s.sent || age > 3 * 86_400_000 || !existsSync(join(art(id), s.sent.icon))) return { url: live, wait: false };
    const wait = !live || same(live) === s.sent.was; return { url: wait || age < 600_000 ? `/art/${id}/${s.sent.icon}` : live, wait };
  };
  /** One thing at a time per game. Problems stay on the page until the next try. */
  async function work(id: number, fn: () => Promise<string[]>) {
    if (busy.has(id)) throw new Error('This game is already being sent'); problem.delete(id); line(id, 'Starting');
    try { const bad = await fn(); if (bad.length) problem.set(id, bad.join('\n')); } catch (e: any) { problem.set(id, e.message); } finally { line(id, ''); }
  }
  const clean = (id: number, e: PageEdit): PageEdit => {
    const title = String(e.title ?? '').trim(), about = String(e.about ?? '').trim(); if (!title) throw new Error('Give the game a title'); if (title.length > 50) throw new Error('Roblox takes titles of up to 50 letters'); if (about.length > 1000) throw new Error('Roblox takes descriptions of up to 1000 letters');
    const one = (x: unknown) => { if (typeof x !== 'string' || !/^(file:[\w-]+\.(png|jpe?g)|asset:\d+)$/.test(x)) throw new Error('Unknown picture'); if (x.startsWith('file:')) file(id, x.slice(5)); return x; };
    if (e.images && (!Array.isArray(e.images) || e.images.length > 10)) throw new Error('Roblox shows up to 10 images'); return { title, about, icon: e.icon?.startsWith('file:') ? one(e.icon) : undefined, images: e.images?.map(one), text: e.text !== false };
  };

  const api = {
    busy: () => busy.size > 0,
    sending: (id: number) => busy.has(id),
    /** The place as last saved on Roblox, or null when this game is not built there. patience: so long (ms) a copy counts as new without asking again. */
    async copy(id: number, patience = 0): Promise<OnlineCopy | null> {
      const at = onlinePlace(game(id)); if (!at) return null; const have = copyOf(id, at.place)[0]; if (have && Date.now() - (looked.get(id) ?? 0) < patience) return have;
      const now = fetching.get(id); if (now) return now; const p = bring(id, at.place).finally(() => fetching.delete(id)); fetching.set(id, p); return p;
    },
    /** Why this game could not be published by itself later, empty: it could. */
    hinders: (id: number, publish: boolean, here = false) => !key ? 'Save a Roblox API key first' : !saved(game(id)).universe ? 'Put the game on Roblox once yourself first' : !publish ? '' : onlinePlace(game(id)) && !here ? mayFetch() ? '' : FETCH : noMap(game(id)),
    /** Looks again whether the key may fetch the saved place, after the owner changed it on Roblox. */
    async recheck(id: number) { if (key && onlinePlace(game(id)) && !mayFetch()) await this.use(key, true); },
    /** Something newer than what players have can be published. */
    async fresh(id: number, here: boolean, files: () => Promise<number>): Promise<boolean> { if (onlinePlace(game(id)) && !here) return (await newest(id))?.live === false; const { pushed, place } = this.from(id); return (place ?? await files()) > pushed; },
    /** When the game was last published from here, and the place saved in Studio, if that is what goes out. */
    from: (id: number) => { const g = game(id), f = studioPlace(g); return { pushed: saved(g).pushed?.at ?? 0, place: f ? statSync(f).mtimeMs : null }; },
    /** Publishes and waits until it arrived. A game the owner builds on Roblox goes out as last saved there, unless they chose the file here. was: players had that version already. */
    async publish(id: number, here = false): Promise<{ version: number; was: boolean }> {
      if (onlinePlace(game(id)) && !here) { let got: { version: number; was: boolean } | undefined; await this.pushSaved(id, (x) => { got = x; }); if (!got) throw new Error(problem.get(id) || 'It did not arrive on Roblox.'); return got; }
      const before = saved(game(id)).pushed?.at; await this.push(id, true); const p = saved(game(id)).pushed; if (!p || p.at === before) throw new Error(problem.get(id) || 'It did not arrive on Roblox.'); return { version: p.version, was: false };
    },
    /** Restarts the servers players are in. Nothing of the game changes. minutes 0: at once. */
    async restart(id: number, { all, minutes, message }: { all: boolean; minutes: number; /** For the players. Roblox passes it on only when they get time to finish. */ message?: string }) {
      const note = minutes ? restartNote(message) : '';
      const { universe, place } = saved(game(id)); if (!universe) throw new Error('This game is not on Roblox yet'); if (!key) throw new Error('Save a Roblox API key first'); if (!Number.isInteger(minutes) || minutes < 0 || minutes > 60) throw new Error('Choose between 1 and 60 minutes');
      // Only Roblox's newer request, still a beta, takes a message. The older one refuses everything when there is a field it does not know.
      if (note) await call('restart the servers', 'POST', `/server-management/v1/universes/${universe}/restarts`, { bleedOffDurationMinutes: minutes, ...(all === true ? {} : { places: { [place!]: { excludeCurrentVersion: true } } }), attributes: { message: note } });
      else await call('restart the servers', 'POST', `/cloud/v2/universes/${universe}:restartServers`, { closeAllVersions: all === true, bleedOffServers: minutes > 0, ...(minutes ? { bleedOffDurationMinutes: minutes } : {}) });
    },
    async page(id: number): Promise<RobloxPage> {
      const g = game(id), s = saved(g), from = studioPlace(g), mine = (x: string): Art => ({ id: x, url: x.startsWith('file:') ? `/art/${id}/${x.slice(5)}` : null });
      const off = away(id), out: RobloxPage = { linked: s.universe ? { universe: s.universe, place: s.place! } : null, moved: !!s.moved, title: s.title ?? g.name, about: s.about ?? '', icon: s.icon ? mine(s.icon).url : null, iconWait: false, images: (s.images ?? []).map(mine), made: madeHere(g).map(({ file, ...x }) => x.page && off.has(mark(file)) ? { ...x, page: false, away: true } : x), info: null, visibility: null,
        place: { from: from ? 'studio' : 'files', saved: from ? statSync(from).mtimeMs : null, models: gameModels(g.path).length }, pushed: s.pushed ?? null, online: onlinePlace(g) && { possible: !g.imported || !!from, saved: null, may: mayFetch() }, key: keyInfo, busy: busy.get(id) ?? '', problem: problem.get(id) ?? '', group: s.group ?? null, animations: motions ? await motions.list(id).catch(() => []) : [], sounds: noises ? await noises.list(id).catch(() => []) : [], trailers: trailers?.(id) ?? [], unsent: !!s.universe && (s.title !== undefined || !!s.icon || !!s.images), known: !s.universe };
      if (!s.universe) return out;
      const u = s.universe, [info, icon, shown, own, order, last] = await Promise.all([look(`https://games.roblox.com/v1/games?universeIds=${u}`).then((r) => r.data?.[0]?.id === 0 ? null : r.data?.[0], () => null), look(iconUrl(u), s.sent ? 10_000 : undefined).then((r) => r.data?.[0], () => null),
        look(`https://thumbnails.roblox.com/v1/games/multiget/thumbnails?universeIds=${u}&countPerUniverse=10&defaults=false&size=768x432&format=Png&isCircular=false`).then((r) => r.data?.[0]?.thumbnails ?? [], () => []), key ? universeOf(u) : null, key ? previews(s.place!).catch(() => null) : null, key && out.online ? lastSave(id).catch(() => null) : null]);
      if (out.online) out.online.saved = last;
      if (info) out.info = { by: info.creator?.name ?? '', players: info.playing ?? 0, visits: info.visits ?? 0, favorites: info.favoritedCount ?? 0, updated: info.updated ?? '' };
      const live = own ? [own.displayName, own.description] : info ? [info.name, info.description] : null;
      out.known = !!live || s.title !== undefined; if (live && s.title === undefined) { out.title = live[0] ?? g.name; out.about = live[1] ?? ''; }
      out.visibility = own?.visibility === 'PUBLIC' ? 'public' : own?.visibility === 'PRIVATE' ? 'private' : null; if (!s.icon) { const i = iconNow(id, s, icon); out.icon = i.url; out.iconWait = i.wait; }
      const urls = new Map<string, string | null>(shown.map((t: any) => [String(t.targetId), t.state === 'Completed' ? t.imageUrl : null])), ids = s.images ?? (order ? order.map((p: any) => `asset:${String(p.asset).replace('assets/', '')}`) : [...urls.keys()].map((x) => `asset:${x}`));
      out.images = ids.map((x: string) => x.startsWith('file:') ? mine(x) : { id: x, url: urls.get(x.slice(6)) ?? null });
      if (!info && !own && !out.problem) out.problem = 'Roblox did not say anything about this game just now.';
      return out;
    },
    /** The square pictures of the games that are on Roblox. */
    async icons(): Promise<Record<number, string>> {
      const on = db.all<Game>('SELECT * FROM games WHERE roblox IS NOT NULL').flatMap((g) => { const u = saved(g).universe; return u ? [[g.id, u]] : []; }); if (!on.length) return {};
      const r = await look(`https://thumbnails.roblox.com/v1/games/icons?universeIds=${[...new Set(on.map(([, u]) => u))].join(',')}&size=150x150&format=Png`, 60_000).catch(() => ({ data: [] }));
      return Object.fromEntries(on.flatMap(([id, u]) => { const { url } = iconNow(id, saved(game(id)), r.data.find((x: any) => x.targetId === u)); return url ? [[id, url]] : []; }));
    },
    /** Who a new game can belong to: the owner of the key, and each group they are in with what Roblox says about publishing there. */
    async owners(fresh = false): Promise<Owners> {
      if (!key) throw new Error('Save a Roblox API key first'); if (fresh || !owner) await this.use(key, true); // a key can get more permissions without changing
      if (known) return known; const now = known = this.findOwners(); now.catch(() => { if (known === now) known = null; }); return now;
    },
    async findOwners(): Promise<Owners> {
      if (!owner) throw new Error('Roblox could not say whose key this is. Try again.');
      const may = (scope: string, op: string) => scopes.filter((s) => s.name === scope && s.operations?.includes(op)), id = owner;
      const [me, mine] = await Promise.all([look(`https://users.roblox.com/v1/users/${id}`).then((r) => String(r.name ?? ''), () => ''),
        look(`https://groups.roblox.com/v2/users/${id}/groups/roles`).then((r) => r.data ?? [], () => { throw new Error('Roblox could not list your groups just now. Try again.'); })]);
      // Somebody can have several roles in a group; the highest one says whether it is theirs.
      const top = new Map<number, any>(); for (const x of mine) if (!top.has(x.group.id) || top.get(x.group.id).role.rank < x.role.rank) top.set(x.group.id, x);
      // Roblox shows somebody what their own roles may do, and for other roles leaves that out.
      const can = new Map<number, 'yes' | 'no' | 'unknown'>(), ask1 = async ({ group: g, role }: any) => {
        if (role.rank === 255) return can.set(g.id, 'yes'); let answer: 'yes' | 'no' | 'unknown' = 'unknown', page = '';
        if (may('group', 'read').length) try { do {
          const r = await call('see your role in a group', 'GET', `/cloud/v2/groups/${g.id}/roles?maxPageSize=20${page && `&pageToken=${encodeURIComponent(page)}`}`); page = r.nextPageToken ?? '';
          for (const x of r.groupRoles ?? []) if (x.rank > 0 && x.permissions) { if (x.permissions.manageGroupUniverses === true) answer = 'yes'; else if (answer !== 'yes' && String(x.id) === String(role.id)) answer = 'no'; }
        } while (page && answer !== 'yes'); } catch { answer = 'unknown'; }
        can.set(g.id, answer);
      };
      const all = [...top.values()]; for (let i = 0; i < all.length; i += 10) await Promise.all(all.slice(i, i + 10).map(ask1));
      const icons = new Map<number, string>(); await Promise.all(Array.from({ length: Math.ceil(top.size / 100) }, (_, i) => look(`https://thumbnails.roblox.com/v1/groups/icons?groupIds=${[...top.keys()].slice(i * 100, i * 100 + 100).join(',')}&size=150x150&format=Png`).then((r) => { for (const t of r.data ?? []) if (t.state === 'Completed') icons.set(t.targetId, t.imageUrl); }, () => {})));
      const covered = may('asset', 'write').flatMap((s) => s.groupIds ?? []).map(String), order = { yes: 0, unknown: 1, no: 2 };
      const groups = [...top.values()].map(({ group: g, role }): GroupChoice => ({ id: g.id, name: g.name, role: role.name, icon: icons.get(g.id) ?? null, can: can.get(g.id)!, pictures: covered.includes('*') || covered.includes(String(g.id)) }));
      return { me, checked: may('group', 'read').length > 0, groups: groups.sort((a, b) => order[a.can] - order[b.can] || a.name.localeCompare(b.name)) };
    },
    /** Chooses who a game that is not on Roblox yet will belong to. */
    async owner(id: number, group: number | null) {
      if (saved(game(id)).universe) throw new Error('This game is already on Roblox'); if (busy.has(id)) throw new Error('This game is already being sent');
      const g = group === null ? undefined : (await this.owners()).groups.find((x) => x.id === group); if (group !== null && !g) throw new Error('You are not in that group');
      if (busy.has(id) || saved(game(id)).universe) throw new Error('This game is already being sent'); keep(id, { ...saved(game(id)), group: g && { id: g.id, name: g.name } });
    },
    /** Takes a link to the game, its page in the Creator Hub, or just the number of its place. */
    async link(id: number, text: string) {
      const t = text.trim(), hub = /experiences\/(\d+)/.exec(t)?.[1], place = /(?:games|places)\/(\d+)/.exec(t)?.[1] ?? /[?&]placeId=(\d+)/i.exec(t)?.[1] ?? /^(\d+)$/.exec(t)?.[1]; if (!hub && !place) throw new Error('Paste the link of the game on roblox.com');
      const universe = Number(hub ?? (await look(`${API}/universes/v1/places/${place}/universe`).catch(() => { throw new Error('Roblox could not be reached, or there is no such game'); })).universeId); if (!universe) throw new Error('Roblox has no game with that link');
      const start = (await look(`https://games.roblox.com/v1/games?universeIds=${universe}`).catch(() => null))?.data?.[0]?.rootPlaceId ?? Number(/\d+$/.exec((key && (await universeOf(universe))?.rootPlace) || '')?.[0]) ?? 0, root = start || Number(place);
      if (!root) throw new Error('Roblox did not say which place this game starts in. Use its roblox.com link.'); problem.delete(id); keep(id, { universe, place: root });
    },
    unlink(id: number) { if (busy.has(id)) throw new Error('This game is being sent right now'); const { title, about } = saved(game(id)); problem.delete(id); keep(id, { title, about }); },
    /** Where the owner builds a game that this app put on Roblox: in its place there, or in the file on this PC, which is then sent there. */
    buildOnline(id: number, on: boolean) {
      if (busy.has(id)) throw new Error('This game is being sent right now'); const { made, moved, ...s } = saved(game(id)); if (!s.universe || !s.place) throw new Error('This game is not on Roblox yet'); if (on ? !made : !moved) return;
      problem.delete(id); keep(id, { ...s, ...(on ? { moved: true } : { made: true }) });
    },
    addArt(id: number, path: string, square: boolean): Art {
      game(id); if (!/\.(png|jpe?g)$/i.test(path) || !statSync(path, { throwIfNoEntry: false })?.isFile()) throw new Error('Choose a .png or .jpg picture'); if (statSync(path).size > 20e6) throw new Error('That picture is over 20 MB');
      const size = imageSize(readFileSync(path)); if (!size) throw new Error('That picture could not be read'); if (square && size[0] !== size[1]) throw new Error(`The icon has to be square, best 512 by 512. This one is ${size[0]} by ${size[1]}.`);
      const name = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}${extname(path).toLowerCase()}`; mkdirSync(art(id), { recursive: true }); copyFileSync(path, join(art(id), name)); return { id: `file:${name}`, url: `/art/${id}/${name}` };
    },
    /** Takes pictures off "Made for this page", or puts them back. */
    putAway(id: number, names: string[], off: boolean) {
      const l = madeHere(game(id)).filter((x) => x.page && names.includes(x.name)), now = away(id); if (!l.length) throw new Error('That image is no longer there');
      for (const x of l) if (off) now.add(mark(x.file)); else now.delete(mark(x.file)); db.run('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', AWAY(id), JSON.stringify([...now])); changed();
    },
    addMade(id: number, name: string, square: boolean) { const g = game(id), m = gameImages(g.path).find((x) => x.name === name), path = m ? join(g.path, m.path) : drawnInChat(id).find((x) => x.name === name)?.file; if (!path) throw new Error('That image is no longer there'); return this.addArt(id, path, square); },
    art: file,
    /** What is in a picture of the page, by the address the page gives for it. */
    async picture(id: number, url: string): Promise<Buffer> {
      const own = /^\/art\/\d+\/([\w.-]+)$/.exec(url); if (own) return readFileSync(file(id, own[1]));
      const u = new URL(url); if (u.protocol !== 'https:' || !/\.rbxcdn\.com$/.test(u.hostname)) throw new Error('That is not a picture of the page');
      const r = await ask(url, { signal: AbortSignal.timeout(15_000) }); if (!r.ok) throw new Error(`Roblox answered ${r.status}`); const b = Buffer.from(await r.arrayBuffer()); if (b.length > 10e6) throw new Error('That picture is too large'); return b;
    },
    /** For a game that is not on Roblox this only saves; otherwise it goes to Roblox. */
    save(id: number, edit: PageEdit) {
      const e = clean(id, edit), s = saved(game(id)); if (!s.universe) { keep(id, { ...s, title: e.title, about: e.about, icon: e.icon ?? s.icon, images: e.images ?? s.images }); return; }
      if (!key) throw new Error('Save a Roblox API key first'); void work(id, () => sendPage(id, { ...e, icon: e.icon ?? s.icon, images: e.images ?? s.images, text: e.text || s.title !== undefined })); // also what did not arrive last time
    },
    /** Puts one approved animation on Roblox, for whoever owns the game there: it only plays in games of the same owner. */
    animate(id: number, name: string) { sendMade(id, 'animation', motions, [name]); },
    /** The same for sounds, also several at once. Each counts toward what Roblox lets an account upload in a month. */
    sound(id: number, names: string[]) { if (!names.length) throw new Error('Choose a sound first'); sendMade(id, 'sound', noises, [...new Set(names)]); },
    /** How the live game is doing. Kept for six hours, since Roblox itself counts by the day, and for a quarter of an hour when something is missing. whole: wait for all of it. */
    async numbers(id: number, fresh = false, whole = true): Promise<NumbersPage> {
      const { universe } = saved(game(id)), at = join(dataDir, 'roblox', String(id), 'numbers.json'); if (!universe) return { needs: 'link', numbers: null }; if (!key) return { needs: 'key', numbers: null };
      if (!fresh && !reading.has(id)) try { const old = JSON.parse(readFileSync(at, 'utf8')); if (old.universe === universe && old.form === 3 && Date.now() - old.numbers.at < (old.numbers.missing.length ? 900_000 : 6 * 3_600_000)) return { needs: null, numbers: old.numbers }; } catch { /* never read yet */ }
      if (!reading.has(id)) { let soon!: (n: Numbers) => void; const first = new Promise<Numbers>((ok) => { soon = ok; }), all = (async () => {
        const sale = await this.store(id).catch(() => null), names = new Map([...(sale?.passes ?? []), ...(sale?.products ?? [])].map((x) => [String(x.id), x.name])), numbers = await readNumbers({ ask: askNumbers, universe, names, wait, soon });
        mkdirSync(join(dataDir, 'roblox', String(id)), { recursive: true }); writeFileSync(at, JSON.stringify({ universe, form: 3, numbers })); return numbers;
      })().finally(() => reading.delete(id)); all.catch(() => {}); reading.set(id, { first, all }); }
      const now = reading.get(id)!; try { return whole ? { needs: null, numbers: await now.all } : { needs: null, numbers: await Promise.race([now.first, now.all]), ...(reading.has(id) && { more: true }) }; } catch (e: any) { if (e.needs) return { needs: 'permission', numbers: null }; throw e; }
    },
    /** New players before and after an update. Without a day it is the newest update that players have had for a full day. */
    async effect(id: number, day: number | null = null, fresh = false): Promise<UpdatePage> {
      const { universe, place, pushed } = saved(game(id)), today = Math.floor(Date.now() / 86_400_000); if (!universe) return { needs: 'link' }; if (!key) return { needs: 'key' }; if (day !== null && !(Number.isInteger(day) && day <= today && day > today - 1000)) throw new Error('Choose a day that has passed');
      let listed = true; const list = await hourly(`updates ${id} ${place}`, fresh, () => updates(id)).catch((): Update[] => { listed = false; return pushed ? [{ day: Math.floor(pushed.at / 86_400_000), at: pushed.at, times: 1 }] : []; });
      const of = day ?? (list.find((u) => u.day < today - 1) ?? list[0])?.day ?? null; if (of === null) return { needs: null, updates: list, listed, day: null, effect: null };
      try { return { needs: null, updates: list, listed, day: of, effect: await hourly(`effect ${id} ${universe} ${of} ${today}`, fresh, () => compareUpdate({ ask: askNumbers, universe, day: of, updates: list, wait })) }; } catch (e: any) { if (e.needs) return { needs: 'permission' }; throw e; }
    },
    /** The owner's own number on Roblox, or 0. */
    async me(): Promise<number> { if (key && !owner) await this.use(key, true); return Number(owner) || 0; },
    /** One entry of a data store of the published game. Only ever read. */
    async read(id: number, what: Where): Promise<unknown> { return (await this.entry(id, what))?.value; },
    /** All of one entry. For a change the key also has to be allowed to write it, which is checked before anything is offered to the owner. */
    async entry(id: number, { store, key: entry, scope }: Where, change = false): Promise<Entry | undefined> {
      const u = saved(game(id)).universe; const no = (needs: string, text: string) => Object.assign(new Error(text), { needs }); if (!u) throw no('link', 'This game is not on Roblox yet, so it has not saved anything.'); if (!key) throw no('key', 'The owner has not saved a Roblox API key yet. It is made on the Roblox page of the app.');
      const may = () => allows(DATA, 'read') && (!change || allows(DATA, 'update')); if (!may()) await this.use(key, true); // it may have been given more permissions
      if (!allows(DATA, 'read')) throw no('read', `The owner's Roblox API key may not read saved data. Tell them, with this link: in the Creator Hub, open [the API key](${KEYS}), add the API System universe-datastores, choose this game, and tick only "read" under universe-datastores.objects. Then ask again. Nothing has to be changed in the app.`);
      if (!may()) throw no('update', `The owner's Roblox API key may read saved data but not change it. Tell them, with this link: in the Creator Hub, open [the API key](${KEYS}) and tick "update" under universe-datastores.objects for this game. Then ask again. Nothing has to be changed in the app.`);
      try { const v = await call('read the saved data', 'GET', entryAt(u, store, scope, entry)); return { value: v.value, revision: String(v.revisionId ?? ''), etag: v.etag, users: v.users, attributes: v.attributes }; } catch (x: any) { if (x.status === 404) return undefined; throw x; }
    },
    /** The names of the entries that start the same way. */
    async keys(id: number, { store, scope, prefix }: { store: string; scope: string; prefix: string }, most: number): Promise<{ keys: string[]; more: boolean }> {
      const u = saved(game(id)).universe, no = (needs: string, text: string) => Object.assign(new Error(text), { needs }); if (!u) throw no('link', 'This game is not on Roblox yet, so it has not saved anything.'); if (!key) throw no('key', 'There is no Roblox API key yet.');
      const may = () => allows(DATA, 'read') && allows(DATA, 'list'); if (!may()) await this.use(key, true); if (!may()) throw no('list', 'The Roblox API key may not list saved data.');
      // Roblox answers a filtered list with nothing at all, and no error, when the address leaves the scope out (reported in July 2025, still so in 2026). So the scope is always named, and an empty list is asked for again without the filter.
      const list = async (filter: boolean) => {
        const keys: string[] = [], e = encodeURIComponent; let page = '', asked = 0;
        do {
          const v = await call('read the saved data', 'GET', `/cloud/v2/universes/${u}/data-stores/${e(store)}/scopes/${e(scope || 'global')}/entries?maxPageSize=256${filter ? `&filter=${e(`id.startsWith("${prefix}")`)}` : ''}${page ? `&pageToken=${e(page)}` : ''}`).catch((x) => { if (x.status === 404) return {}; throw x; });
          for (const x of v.dataStoreEntries ?? []) { const name = String(x.id ?? decodeURIComponent(String(x.path ?? '').split('/entries/')[1] ?? '')); if (name.startsWith(prefix)) keys.push(name); } page = String(v.nextPageToken ?? '');
        } while (page && keys.length < most && ++asked < 40);
        return { keys: keys.slice(0, most), more: !!page || keys.length > most };
      };
      const found = await list(true); return found.keys.length ? found : list(false);
    },
    /** A message to every running server. The game has to listen for it. */
    async broadcast(id: number, topic: string, message: string): Promise<void> {
      const u = saved(game(id)).universe, no = (needs: string, text: string) => Object.assign(new Error(text), { needs }); if (!u) throw no('link', 'This game is not on Roblox yet.'); if (!key) throw no('key', 'There is no Roblox API key yet.');
      if (!allows('universe-messaging-service', 'publish')) await this.use(key, true); if (!allows('universe-messaging-service', 'publish')) throw no('publish', 'The Roblox API key may not send messages to servers.');
      await call('reach the servers', 'POST', `/cloud/v2/universes/${u}:publishMessage`, { topic, message });
    },
    /** The number behind a player's name, or null when nobody has it. */
    async player(name: string): Promise<number | null> {
      const r = await ask('https://users.roblox.com/v1/usernames/users', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usernames: [name], excludeBannedUsers: false }), signal: AbortSignal.timeout(15_000) }).catch(() => null), v: any = await r?.json().catch(() => ({})); if (!r?.ok) throw new Error('Roblox could not look up that player just now. Try again.'); return Number(v.data?.[0]?.id) || null;
    },
    /** What players are called now. Anybody can see that, so no key goes along. */
    async names(ids: string[]): Promise<Record<string, string>> {
      const out: Record<string, string> = {}; for (let i = 0; i < ids.length; i += 100) { const r = await ask('https://users.roblox.com/v1/users', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userIds: ids.slice(i, i + 100).map(Number), excludeBannedUsers: false }), signal: AbortSignal.timeout(15_000) }), v: any = await r.json().catch(() => ({})); for (const x of r.ok ? v.data ?? [] : []) out[String(x.id)] = String(x.name); } return out;
    },
    /** Saves a new value, once, and only over the version it was made from. Roblox clears who and what an entry is marked with unless that is sent along. */
    async write(id: number, what: Where, was: Entry, value: unknown): Promise<{ revision: string }> {
      const now = await this.entry(id, what, true); if (!now) throw new Error('It is no longer there.'); if (!was.revision || now.revision !== was.revision) throw new Error('The game saved something newer there in the meantime.');
      const v = await call('change the saved data', 'PATCH', entryAt(saved(game(id)).universe!, what.store, what.scope, what.key), { value, ...(now.etag ? { etag: now.etag } : {}), ...(now.users ? { users: now.users } : {}), ...(now.attributes ? { attributes: now.attributes } : {}) }); return { revision: String(v.revisionId ?? '') };
    },
    /** What players can buy in the game. Passes are public; developer products only show to a key that may read them. */
    async store(id: number, fresh = false): Promise<Store> {
      const s = saved(game(id)); if (!s.universe) throw new Error('This game is not on Roblox yet'); if (fresh && key) await this.use(key, true); // it may have been given more permissions
      const u = s.universe, may = (scope: string) => allows(scope, 'read'), problems: string[] = [], age = fresh ? 0 : 60_000;
      const pages = async (get: (token: string) => Promise<any>, list: string) => { const all: any[] = []; let token = ''; for (let i = 0; i < 20; i++) { const r = await get(token); all.push(...(r[list] ?? [])); token = r.nextPageToken ?? ''; if (!token) break; } return all; };
      const q = (t: string) => `pageSize=50${t && `&pageToken=${encodeURIComponent(t)}`}`, own = (x: any, idOf: string, iconOf: string) => ({ id: x[idOf], name: x.name ?? '', about: x.description ?? '', price: x.priceInformation?.defaultPriceInRobux ?? null, onSale: x.isForSale === true, asset: x[iconOf], varies: x.isManagedPricingEnabled === true || (x.priceInformation?.enabledFeatures ?? []).some((f: string) => f === 'RegionalPricing' || f === 'PriceOptimization') });
      const open = () => pages((t) => look(`${API}/game-passes/v1/universes/${u}/game-passes?passView=Full&${q(t)}`, age), 'gamePasses').then((l) => l.map((x) => ({ id: x.id, name: x.displayName ?? x.name ?? '', about: x.displayDescription ?? '', price: x.price ?? null, onSale: x.isForSale === true, asset: x.displayIconImageAssetId, varies: false })));
      const mine = () => pages((t) => call('read the passes', 'GET', `/game-passes/v1/universes/${u}/game-passes/creator?${q(t)}`), 'gamePasses').then((l) => l.map((x) => own(x, 'gamePassId', 'iconAssetId')));
      const [passes, products] = await Promise.all([(may('game-pass') ? mine().catch(open) : open()).catch(() => { problems.push('Roblox could not list the passes just now.'); return []; }),
        may('developer-product') ? pages((t) => call('read the developer products', 'GET', `/developer-products/v2/universes/${u}/developer-products/creator?${q(t)}`), 'developerProducts').then((l) => l.map((x) => own(x, 'productId', 'iconImageAssetId')), (e) => { problems.push(e.message); return []; }) : []]);
      const assets = [...new Set([...passes, ...products].map((x) => x.asset).filter(Boolean))], icons = new Map<number, string>();
      await Promise.all(Array.from({ length: Math.ceil(assets.length / 100) }, (_, i) => look(`https://thumbnails.roblox.com/v1/assets?assetIds=${assets.slice(i * 100, i * 100 + 100).join(',')}&size=150x150&format=Png`).then((r) => { for (const t of r.data ?? []) if (t.state === 'Completed') icons.set(t.targetId, t.imageUrl); }, () => {})));
      const tidy = (l: ((typeof passes)[number])[]): ForSale[] => l.map(({ asset, ...x }) => ({ ...x, icon: icons.get(asset) ?? null })).sort((a, b) => Number(b.onSale) - Number(a.onSale) || (a.price ?? 1e9) - (b.price ?? 1e9) || a.name.localeCompare(b.name));
      return { passes: tidy(passes), products: tidy(products), needs: !may('developer-product'), can: { pass: allows('game-pass', 'write'), product: allows('developer-product', 'write') }, problems };
    },
    /** Makes something players can buy, or changes it. Only what the owner entered in the app, or agreed to on the orchestrator's card; nothing is ever tried twice, so nothing is made twice. */
    async sell(id: number, x: Sell): Promise<{ id: number }> {
      const u = saved(game(id)).universe, pass = x.kind === 'pass', fresh = x.item === undefined, form = new FormData(), what = `${fresh ? 'make' : 'change'} the ${pass ? 'pass' : 'product'}`; if (!u) throw new Error('This game is not on Roblox yet');
      if (x.kind !== 'pass' && x.kind !== 'product') throw new Error('Choose a pass or a product'); if (!fresh && !Number.isSafeInteger(x.item)) throw new Error('Unknown item');
      if (fresh || x.name !== undefined) { const name = typeof x.name === 'string' ? x.name.trim() : ''; if (!name) throw new Error('Give it a name'); form.set('name', name); }
      if (x.about !== undefined && (x.about || !fresh)) form.set('description', String(x.about).trim());
      if (x.price !== undefined) { if (!Number.isSafeInteger(x.price) || x.price < 1) throw new Error('The price has to be a whole number of Robux, 1 or more'); form.set('price', String(x.price)); }
      if (fresh && x.onSale === true && x.price === undefined) throw new Error('Give it a price'); if (fresh || x.onSale !== undefined) form.set('isForSale', String(x.onSale === true));
      if (x.icon) { if (!x.icon.startsWith('file:')) throw new Error('Unknown picture'); const f = file(id, x.icon.slice(5)); if (statSync(f).size > 5e6) throw new Error('Roblox takes icons of up to 5 MB here'); form.set('imageFile', new Blob([new Uint8Array(readFileSync(f))], { type: /\.png$/i.test(f) ? 'image/png' : 'image/jpeg' }), basename(f)); }
      if (![...form.keys()].length) throw new Error('Nothing was changed'); if (selling.has(id)) throw new Error('The last one is still being sent'); selling.add(id);
      try {
        const r = await call(what, fresh ? 'POST' : 'PATCH', `${pass ? '/game-passes/v1' : '/developer-products/v2'}/universes/${u}/${pass ? 'game-passes' : 'developer-products'}${fresh ? '' : `/${x.item}`}`, form).catch((e) => { throw new Error(e.unsure ? `${e.message} It may have worked anyway, so press Check again and look at the list before you retry.` : e.message); });
        const made = fresh ? Number(r[pass ? 'gamePassId' : 'productId']) : x.item!; if (!made) throw new Error('Roblox did not say which ID it got. Press Check again and look for it in the list.'); return { id: made };
      } finally { selling.delete(id); cache.clear(); }
    },
    /** Puts the game's place on Roblox. A game that is not there yet is made first. */
    push(id: number, replace: boolean) {
      const g = game(id), s0 = saved(g); if (!key) throw new Error('Save a Roblox API key first');
      if (s0.universe && !s0.pushed && !s0.made && !replace) throw new Error('This would replace what is on Roblox now. Confirm that first.'); if (busy.has(id)) throw new Error('This game is already being sent');
      return work(id, async () => {
        const no = noMap(g); if (no) throw new Error(no);
        line(id, 'Preparing the place'); const body = readFileSync(studioPlace(g) ?? await build(id)); // before anything is made on Roblox
        if (!saved(game(id)).universe) {
          line(id, 'Making the game on Roblox'); const to = saved(game(id)).group, r = await call(to ? `make a new game in ${to.name}` : 'make a new game', 'POST', `/universes/v1/universes/create${to ? `?groupId=${to.id}` : ''}`, { templatePlaceId: EMPTY_PLACE, isPublish: false }); if (!r.universeId || !r.rootPlaceId) throw new Error('Could not make a new game: Roblox did not say where it is. Look in the Creator Hub.');
          keep(id, { ...saved(game(id)), universe: r.universeId, place: r.rootPlaceId, made: true });
        }
        const s = saved(game(id)); line(id, 'Uploading the place'); const v = await call('upload the game', 'POST', `/universes/v1/${s.universe}/places/${s.place}/versions?versionType=Published`, body);
        keep(id, { ...saved(game(id)), pushed: { at: Date.now(), version: v.versionNumber ?? 0 } });
        return s.made && !s.pushed || s.title !== undefined ? sendPage(id, { title: (s.title ?? g.name).slice(0, 50), about: s.about ?? '', icon: s.icon, images: s.images }) : [];
      });
    },
    /** Publishes what the owner last saved in the place on Roblox: that very version, fetched and sent back as published. Nothing from this PC is in it. */
    pushSaved(id: number, tell: (x: { version: number; was: boolean }) => void = () => {}) {
      const g = game(id), at = onlinePlace(g); if (!key) throw new Error('Save a Roblox API key first'); if (!at) throw new Error('This game is not built in its place on Roblox'); if (busy.has(id)) throw new Error('This game is already being sent');
      return work(id, async () => {
        line(id, 'Looking at what you saved on Roblox'); await this.recheck(id); if (!mayFetch()) throw new Error(FETCH);
        let v = await newest(id), body: Buffer | undefined; seen.clear(); if (!v) throw new Error('Roblox has no saved version of this game yet. Save it to Roblox in Studio first.');
        for (let i = 0; !v.live; i++) { // what goes out becomes the newest version, so nothing saved meanwhile may end up behind it
          line(id, `Fetching version ${v.version}`); body = await placeFile(at.place, v.version); const now: SavedPlace | null = await newest(id); if (!now || now.version === v.version) break;
          if (i >= 2) throw new Error('Somebody keeps saving the game in Studio, so it was not published. Close it there, then try again.'); v = now;
        }
        if (v.live || !body) { tell({ version: v.version, was: true }); return []; }
        line(id, 'Publishing it'); const r = await call('publish the game', 'POST', `/universes/v1/${at.universe}/places/${at.place}/versions?versionType=Published`, body), version = Number(r.versionNumber) || 0;
        seen.clear(); keep(id, { ...saved(game(id)), pushed: { at: Date.now(), version } }); tell({ version, was: false });
        return version > v.version + 1 ? [`The game was saved in Studio while version ${v.version} was being published. That newer save is in Studio's Version History, just before version ${version}.`] : [];
      });
    },
    // ------------------------------------------------------------ key
    async use(next: string, stored = false): Promise<string> {
      next = next.trim(); if (!/^[\w+/=.-]{20,4000}$/.test(next)) return 'That is not a Roblox API key.';
      let r: Response; try { r = await ask(`${API}/api-keys/v1/introspect`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apiKey: next }), signal: AbortSignal.timeout(15_000) }); } catch { if (stored) { key = next; keyInfo = { state: 'unknown', name: '', missing: [] }; changed(); } return 'Could not reach Roblox to check the key. Try again.'; }
      const v: any = await r.json().catch(() => ({})), good = r.ok && v.enabled !== false && !v.expired;
      if (!good) { if (stored) { key = next; keyInfo = { state: r.status >= 500 || r.status === 429 ? 'unknown' : 'bad', name: '', missing: [] }; changed(); } return v.expired ? 'This key has expired. Make a new one.' : v.enabled === false ? 'This key is switched off on Roblox.' : r.status >= 500 || r.status === 429 ? 'Roblox could not check the key just now. Try again.' : 'Roblox does not accept this key. Copy it again, or make a new one.'; }
      const has = new Set((v.scopes ?? []).flatMap((s: any) => (s.operations ?? []).map((o: string) => `${s.name}:${o}`))); key = next; owner = String(v.authorizedUserId ?? ''); scopes = v.scopes ?? []; known = null;
      keyInfo = { state: 'ok', name: String(v.name ?? ''), missing: NEEDS.filter(([s]) => !has.has(s)).map(([s, what]) => `${s.replace(':', ' (')}), to ${what}`) }; cache.clear(); changed(); return '';
    },
    async restore(k: string) { if (k) await this.use(k, true); }, forget() { key = owner = ''; scopes = []; known = null; cache.clear(); keyInfo = { state: 'none', name: '', missing: [] }; changed(); },
  };
  return api;
}
export type Roblox = ReturnType<typeof roblox>;
