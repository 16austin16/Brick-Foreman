// What the app of a linked friend may ask for, and nothing else: how the work on a game is going, what was made for it, and its approved code.
// Only for games the owner ticked for this friend, checked again for every request, and only to look. There is no way here to the settings, accounts, keys,
// usage, saved data of players or anything else on this PC, and nothing here changes anything. The one thing a friend can leave behind is a message (friendtalk.ts).
import { createReadStream, existsSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, extname, join } from 'node:path';
import type { Db, Task } from './db.ts';
import type { Engine, GameItem } from './engine.ts';
import { UserError } from './engine.ts';
import { PART, type FriendAsk, type Seen } from './friends.ts';
import { blobsOf, head, treeOf } from './git.ts';
import { never } from './importing.ts';
import { gameModels, SOURCES } from './models.ts';
import { phoneApp, type PhoneGame, type PhoneMessage, type PhoneReview, type PhoneTask } from './phoneapp.ts';
import type { HeardSound } from './sounds.ts';
import { texturesOf } from './uploads.ts';

export interface FriendGame { id: number; name: string; working: number; ready: number; /** Its place on Roblox, to play it. */ place?: number | null }
/** One version of finished work. */
export interface FriendVersion { id: number; task: number; version: number; status: string; created: number }
export interface FriendWork { id: number; name: string; now: number; /** What the orchestrator does now. */ line: string | null; busy: boolean; tasks: (PhoneTask & { role?: 'scripter' | 'modeler' })[]; /** Missing from an app that is older. */ reviews?: FriendVersion[]; settled: string[]; /** Null: this stays with the owner of the game. */ messages: PhoneMessage[] | null }
export type FriendReview = Omit<PhoneReview, 'open'>;
export interface FriendTask { brief: string; review: number | null; events: { id: number; kind: string; text: string; image: string | null; pictures: string[]; created: number }[] }
export interface FriendModel { id: string; name: string; about: string; guide: string; tags: string[]; pictures: string[]; /** To turn it in 3D. */ glb: string; size: number; /** With everything that belongs to it. */ bytes: number; /** It can be worked on with Vertex Forge or Blender. */ editable: boolean; /** What it is called in the game. */ file: string; /** Another version has another one. */ key?: string; /** Here only: it is in this owner's library already, under this name. */ saved?: string }
export interface FriendSound { name: string; about: string; says: string; loop: boolean; seconds: number; bars: number[]; key: string }
export interface FriendAssets { models: FriendModel[]; sounds: FriendSound[]; problem: string }
/** Everything of one model. kind: what it is to the library. */
export interface FriendPack { name: string; about: string; how: string; tags: string[]; file: string; key: string; files: { kind: 'glb' | 'texture' | 'source' | 'picture'; as: string; path: string; size: number }[] }
export interface FriendCode { commit: string; files: { path: string; id: string; size: number }[] }

export const CODE = /\.(luau|lua|json|toml|md|txt|csv|ya?ml)$/i, ONE_FILE = 2e6, ALL_CODE = 80e6, MOST_FILES = 8000;
/** Instructions for AI programs stay where they are, and so does what sounds like it holds a key. */
export const noCode = (path: string) => never(path) || !CODE.test(path) || /(^|\/)(claude(\.local)?|agents|gemini)\.md$/i.test(path) || /(^|\/)\./.test(path) || (!/\.luau?$/i.test(path) && /secret|credential|password|passwd|private[-_ ]?key|api[-_ ]?key|webhook|token/i.test(basename(path)));
const KEYS = /(?:https?:\/\/)?[\w.:-]+\/api\/(?:v\d+\/)?webhooks\/[^\s"'`)]+|\b(?:sk-[\w-]{20,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|AKIA[0-9A-Z]{16}|xox[abprs]-[\w-]{10,}|AIza[\w-]{30,})|-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)|_\|WARNING:-DO-NOT-SHARE-THIS[^\s"'`]*/g;
const NAMED = /((?:api[-_ ]?key|secret|password|passwd|token|x-api-key|authorization)["'\]]*\s*[:=]\s*["'`](?:Bearer )?)([A-Za-z0-9+/_=.-]{20,})(?=["'`])/gi;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function friendApp(d: { db: Db; engine: Engine; dataDir: string; libraryDir: string; /** Keeps what a friend writes. */ hear?: (who: Seen, b: any) => object }): FriendAsk {
  const { db, engine } = d, inner = phoneApp({ db, engine, dataDir: d.dataDir }), home = homedir();
  /** Paths of this PC and anything that looks like a key are taken out of every text that leaves. */
  const away: [RegExp, string][] = []; const folder = (path: string, as: string): [RegExp, string] => [new RegExp(path.split(/[\\/]+/).filter(Boolean).map(esc).join('[\\\\/]+'), 'gi'), as];
  away.push(folder(d.dataDir, '(app folder)'), folder(home, '~'));
  const clean = (s: string, game?: string) => { let t = s; if (game) t = t.replace(...folder(game, '(game folder)')); for (const x of away) t = t.replace(...x); return t.replace(/(?:\b[A-Za-z]:[\\/]+Users[\\/]+|(?<![\w.~-])\/(?:Users|home)\/)[^\\/\s"'`<>|:*?]+/g, '~').replace(KEYS, '(hidden)').replace(NAMED, '$1(hidden)').replaceAll('(The rest is on your PC.)', '(There is more.)'); };
  /** Files can only be fetched once an answer named them in a place where the app puts addresses, never in a text somebody wrote, and only as long as their game (and the chat) may be seen. */
  const shown = new Map<number, Map<string, { game: number; chat: boolean }>>(), FILE = /^\/(?:shots|pasted|review|sounds|models|model)\/./, PLACES = new Set(['shot', 'image', 'pictures', 'glb', 'before', 'after', 'video', 'path']);
  const filesFor = (who: Seen) => shown.get(who.link) ?? shown.set(who.link, new Map()).get(who.link)!;
  /** The game an address itself speaks of, if it does. */
  const gameIn = (path: string) => { const m = /^\/(model|pasted|review)\/(\d+)\//.exec(path); return !m ? null : m[1] === 'review' ? db.get<{ game_id: number }>('SELECT t.game_id FROM reviews r JOIN tasks t ON t.id=r.task_id WHERE r.id=?', Number(m[2]))?.game_id ?? 0 : Number(m[2]); };
  const name = (who: Seen, game: number, path: string, chat = false) => { const files = filesFor(who), was = files.get(path), own = gameIn(path); if (own !== null && own !== game) return; files.delete(path); files.set(path, { game, chat: chat && (!was || was.game !== game || was.chat) }); while (files.size > 20_000) files.delete(files.keys().next().value!); };
  const stillMay = (who: Seen, game: number) => { if (!who.games().includes(game)) throw new UserError('Your friend does not show this game.'); };
  /** Everything that leaves goes through here, at the last moment: an owner who unticked the game meanwhile is heard. */
  function out<T>(who: Seen, game: number, v: T, chat = false): T {
    stillMay(who, game); const path = db.get<{ path: string }>('SELECT path FROM games WHERE id=?', game)?.path;
    const go = (x: any, at: string): any => typeof x === 'string' ? PLACES.has(at) && FILE.test(x) && x.length < 600 ? (name(who, game, x, chat), x) : clean(x, path) : Array.isArray(x) ? x.map((y) => go(y, at)) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, y]) => [k, go(y, k)])) : x;
    return go(v, '');
  }
  const may = (who: Seen, game: unknown): number => { if (!Number.isInteger(game) || !who.games().includes(game as number)) throw new UserError('Your friend does not show this game.'); return game as number; };
  const ofTask = (who: Seen, id: unknown) => { const t = Number.isInteger(id) ? db.get<Task>('SELECT * FROM tasks WHERE id=?', id) : undefined; if (!t || !who.games().includes(t.game_id)) throw new UserError('That is not there any more.'); return t; };
  const ofReview = (who: Seen, id: unknown) => { const r = Number.isInteger(id) ? db.get<{ id: number; task_id: number }>('SELECT id, task_id FROM reviews WHERE id=?', id) : undefined; if (!r) throw new UserError('That is not there any more.'); return { id: r.id, t: ofTask(who, r.task_id) }; };

  /** The files of one model, by the name it has in the game. */
  function filesOf(game: number, name: string, all = gameModels(engine.game(game).path)) {
    const root = engine.game(game).path, m = all.find((x) => x.name === name); if (!m) throw new UserError('That model is not in the game any more.'); let tex: string[] = []; try { tex = texturesOf(m.path); } catch { /* cannot be read, so it goes alone */ }
    const one = (kind: FriendPack['files'][number]['kind'], as: string, at: string) => existsSync(at) && statSync(at).isFile() ? [{ kind, as, at, size: statSync(at).size, path: `/model/${game}/${encodeURIComponent(name)}/${encodeURIComponent(as)}` }] : [];
    return { m, files: [...one('glb', 'model.glb', m.path), ...tex.filter((t) => basename(t) === t && /\.(png|jpe?g)$/i.test(t)).flatMap((t) => one('texture', t, join(dirname(m.path), t))), ...SOURCES.flatMap((s) => one('source', `source.${s}`, join(root, 'Assets', 'Source', `${name}.${s}`)))] };
  }
  const items = async (game: number) => (await engine.gameLibrary(game)).filter((x) => x.kind === 'model');
  const sum = (l: { size: number }[]) => l.reduce((n, f) => n + f.size, 0), PIC = /\.(png|jpe?g|webp)$/i;
  const picture = (path: string) => { const m = /^\/models\/([a-z0-9-]+)\/([\w][\w.-]*)$/.exec(path); return m && PIC.test(m[2]) ? join(d.libraryDir, 'models', m[1], 'pictures', m[2]) : null; };

  const can: Record<string, (who: Seen, b: any) => unknown> = {
    games: (who): FriendGame[] => who.games().map((id) => { const g = engine.game(id), s = engine.state(id); let place: number | null = null; try { const p = JSON.parse(g.roblox ?? '{}').place; if (Number.isSafeInteger(p)) place = p; } catch { /* not on Roblox */ } return { id, name: clean(g.name), place, working: s.tasks.filter((t) => t.busy).length, ready: s.tasks.filter((t) => t.status === 'review' && !t.busy).length }; }),
    async game(who, b): Promise<FriendWork> {
      const id = may(who, b.game), g: PhoneGame = await inner('game', { game: id }), chat = who.chat(), s = engine.state(id), role = new Map(s.tasks.map((t) => [t.id, t.role])), on = new Set(g.tasks.map((t) => t.id)), reviews = s.reviews.filter((r) => on.has(r.task_id)).slice(-800).map((r): FriendVersion => ({ id: r.id, task: r.task_id, version: r.version, status: r.status, created: r.created }));
      return { ...out(who, id, { id, name: g.name, now: g.now, line: chat ? g.line : null, busy: g.busy, /* How much of the plan is used stays here. */ tasks: g.tasks.map((t) => ({ ...t, line: t.status === 'queued' && !t.line.startsWith('Starts ') ? '' : t.status === 'checking' && !t.busy ? '' : t.line, role: role.get(t.id) })), reviews, settled: (s.decisions as { text: string }[]).map((r) => r.text) }), messages: chat ? out(who, id, g.messages, true) : null };
    },
    async task(who, b): Promise<FriendTask> { const t = ofTask(who, b.task), v = await inner('task', { task: t.id }); return out(who, t.game_id, { ...v, review: db.get<{ id: number }>('SELECT id FROM reviews WHERE task_id=? ORDER BY id DESC LIMIT 1', t.id)?.id ?? null }); },
    async review(who, b): Promise<FriendReview> { const { id, t } = ofReview(who, b.review), { open: _, ...v }: PhoneReview = await inner('review', { review: id }); for (const f of v.files) if (f.status !== 'D' && PIC.test(f.path)) name(who, t.game_id, `/review/${id}/${f.path}`); return out(who, t.game_id, v); }, // also the textures beside a model
    async diff(who, b) { const { id, t } = ofReview(who, b.review), path = String(b.path ?? ''); if (noCode(path)) throw new UserError('This file stays with your friend.'); return out(who, t.game_id, await inner('code', { review: id, path })); },
    /** A message, also about one piece of work. */
    say(who, b) { if (!d.hear) throw new UserError('Messages are turned off here.'); return d.hear(who, b); },
    /** To listen to, before they are approved. */
    async sounds(who, b): Promise<HeardSound[]> { const { id, t } = ofReview(who, b.review), l: HeardSound[] = await inner('sounds', { review: id }); for (const s of l) for (const x of s.takes) name(who, t.game_id, `/sounds/${x.key}.wav`); return out(who, t.game_id, l); },
    async assets(who, b): Promise<FriendAssets> {
      const game = may(who, b.game); let sounds: FriendSound[] = [], problem = ''; try { sounds = (await engine.soundList(game)).map(({ name, about, says, loop, seconds, bars, key }) => ({ name, about, says, loop, seconds, bars, key })); } catch { problem = 'The sounds of this game could not be made ready on your friend\'s PC.'; }
      const list = await items(game), there = gameModels(engine.game(game).path), models = list.flatMap((x): FriendModel[] => { try { const { m, files } = filesOf(game, x.id.slice(6), there); for (const f of files) if (f.kind === 'texture') name(who, game, f.path); return [{ id: x.id, name: x.name, about: x.about, guide: x.guide, tags: x.tags ?? [], pictures: x.pictures.slice(0, 8), glb: files[0].path, size: files[0].size, bytes: sum(files), editable: files.some((f) => f.kind === 'source'), file: m.name, key: m.key }]; } catch { return []; } });
      for (const s of sounds) name(who, game, `/sounds/${s.key}.wav`); return out(who, game, { models, sounds, problem });
    },
    async pack(who, b): Promise<FriendPack> {
      const game = may(who, b.game), x = (await items(game)).find((i) => i.id === b.item); if (!x) throw new UserError('That model is not in the game any more.'); const { m, files } = filesOf(game, x.id.slice(6));
      const pictures = x.pictures.slice(0, 8).flatMap((path, i) => { const at = picture(path) ?? (path.startsWith('/shots/') ? join(d.dataDir, 'shots', basename(path)) : ''), s = at && statSync(at, { throwIfNoEntry: false }); return s ? [{ kind: 'picture' as const, as: `picture-${i + 1}${extname(path)}`, path, size: s.size }] : []; });
      return out(who, game, { name: x.name, about: x.about, how: x.guide, tags: x.tags ?? [], file: m.name, key: m.key, files: [...files.map(({ kind, as, path, size }) => ({ kind, as, path, size })), ...pictures] });
    },
    /** The approved code and notes: first the list, and then what the other app does not have yet. */
    async code(who, b): Promise<FriendCode> { const game = may(who, b.game), root = engine.game(game).path, commit = await head(root), tree = await treeOf(root); let all = 0; stillMay(who, game); return { commit, files: tree.filter((f) => !noCode(f.path) && f.size <= ONE_FILE).slice(0, MOST_FILES).filter((f) => (all += f.size) <= ALL_CODE) }; },
    async texts(who, b): Promise<string[]> {
      const game = may(who, b.game), root = engine.game(game).path, ids = Array.isArray(b.ids) ? b.ids : [], known = new Map((await treeOf(root)).filter((f) => !noCode(f.path) && f.size <= ONE_FILE).map((f) => [f.id, f.size])); let all = 0;
      if (!ids.length || ids.length > 500 || !ids.every((x: unknown) => typeof x === 'string' && known.has(x))) throw new UserError('The code changed a moment ago. Try again.'); for (const x of ids) all += known.get(x)!; if (all > 2 * ONE_FILE) throw new UserError('That is too much at once.');
      const got = await blobsOf(root, ids); stillMay(who, game); return got.map((t) => clean(t.toString('utf8'), root));
    },
    async file(who, b) {
      const path = typeof b.path === 'string' ? b.path : '', seen = shown.get(who.link)?.get(path), game = seen?.game, from = Number.isInteger(b.from) && b.from >= 0 ? b.from as number : 0; if (!game || !who.games().includes(game) || (seen!.chat && !who.chat())) throw new UserError('This is not there any more.');
      const m = /^\/model\/(\d+)\/([^/]+)\/([^/]+)$/.exec(path), at = m ? filesOf(Number(m[1]), decodeURIComponent(m[2])).files.find((f) => f.as === decodeURIComponent(m[3]))?.at : picture(path);
      if (m || path.startsWith('/models/')) { if (!at || !existsSync(at)) throw new UserError('This is not there any more.'); return createReadStream(at, { start: from, end: from + PART - 1, highWaterMark: 128 * 1024 }); }
      return slice(await inner('file', { path }) as AsyncIterable<Uint8Array>, from);
    },
  };
  /** These make git or the disk work. Two at a time for each friend, and the same question twice at once gets one answer. */
  const HEAVY = new Set(['review', 'diff', 'sounds', 'assets', 'pack', 'code', 'texts']), running = new Map<string, Promise<unknown>>(), places = new Map<number, { on: number; wait: (() => void)[] }>();
  async function oneOfTwo<T>(link: number, f: () => Promise<T>): Promise<T> {
    const p = places.get(link) ?? places.set(link, { on: 0, wait: [] }).get(link)!; if (p.on >= 2) await new Promise<void>((go) => p.wait.push(go)); else p.on++;
    try { return await f(); } finally { const go = p.wait.shift(); if (go) go(); else p.on--; }
  }
  /** What the friend may read when something goes wrong: the app's own sentences. Other errors can hold paths of this PC. */
  const told = (e: unknown) => e instanceof UserError ? new UserError(clean(e.message)) : new UserError('That did not work on your friend\'s PC. Try again.');
  return async (who, what, body) => {
    if (!Object.hasOwn(can, what)) throw new UserError('Your friend has another version of Brick Foreman. Update it on both PCs.'); const ask = async () => await can[what](who, body);
    try {
      if (!HEAVY.has(what)) { const v: any = await ask(); return v && typeof v === 'object' && Symbol.asyncIterator in v ? guarded(v) : v; }
      const k = JSON.stringify([who.link, what, body]); let p = running.get(k); if (!p) { p = oneOfTwo(who.link, ask).finally(() => running.delete(k)); running.set(k, p); } return await p;
    } catch (e) { throw told(e); }
  };
  async function* guarded(s: AsyncIterable<Uint8Array>) { try { yield* s; } catch (e) { throw told(e); } }
}
/** The part of a file that was asked for. */
async function* slice(s: AsyncIterable<Uint8Array>, from: number) { let at = 0; for await (const x of s) { const a = Math.max(0, from - at), z = Math.min(x.length, from + PART - at); if (z > a) yield x.subarray(a, z); at += x.length; if (at >= from + PART) return; } }
