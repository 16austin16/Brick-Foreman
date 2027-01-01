// The notes a game's admins write in its own menu. They stay in the game's saved data: this reads that list, adds to it and ticks things off, always in the layout the game made.
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Db } from './db.ts';
import type { Entry, Where } from './savedata.ts';

/** What the fields of a note are called in this game. Empty when it has none. */
export interface Layout { /** The list is under this name in what is saved. */ inside: string; text: string; /** What other admins see of it, after Roblox's filter. */ shown: string; id: string; time: string; by: string; done: string; /** Fields every note has that this app does not understand. */ other: string[] }
export interface GameNote { /** Tells it apart from the others. */ key: string; text: string; at: number | null; mine: boolean; done: boolean; place: string; /** When it went to the orchestrator. */ sent: number | null }
export interface NotesPage { /** Where the game keeps them, once the owner said so. */ at: Where | null; guess: Where | null; notes: GameNote[]; /** Why nothing can be added, if so. */ noAdd: string; canTick: boolean; /** Other admins see a stand-in for the text of a note from here. */ hides: boolean; /** Why there is nothing to see. */ problem: string }
type Note = Record<string, unknown>;

export const LONGEST = 500, MOST = 200, AT_ONCE = 40;
/** Other people may only see text that went through Roblox's filter, and only a running game can ask for that. */
export const STAND_IN = 'A note from outside the game. Only its writer can read it here.';
const isMap = (v: unknown): v is Note => !!v && typeof v === 'object' && !Array.isArray(v);
const NAMES: Record<Exclude<keyof Layout, 'inside' | 'other'>, [string[], (v: unknown) => boolean]> = {
  text: [['text', 'note', 'message', 'msg', 'body', 'content'], (v) => typeof v === 'string'], shown: [['shown', 'filtered', 'display'], (v) => typeof v === 'string'],
  id: [['id', 'guid', 'uid', 'key'], (v) => typeof v === 'string' || typeof v === 'number'], time: [['t', 'time', 'at', 'created', 'timestamp', 'date'], (v) => typeof v === 'number' && v > 1e9],
  by: [['by', 'author', 'userid', 'user', 'writer', 'creator'], (v) => typeof v === 'number' || typeof v === 'string'], done: [['done', 'fixed', 'resolved', 'closed', 'completed', 'finished'], (v) => typeof v === 'boolean'],
};
const SPOTS = ['spot', 'place', 'position', 'pos', 'location', 'where'];
const listIn = (v: unknown, inside: string): Note[] | null => { const l = inside ? isMap(v) ? v[inside] : null : v; return Array.isArray(l) && l.every(isMap) ? l : isMap(l) && !Object.keys(l).length ? [] : null; };
/** Works out from the notes that are there what a note looks like in this game. */
export function layoutOf(value: unknown): Layout | null {
  const inside = Array.isArray(value) ? '' : isMap(value) ? Object.keys(value).find((k) => { const l = value[k]; return Array.isArray(l) && l.length > 0 && l.every(isMap); }) : undefined; if (inside === undefined) return null;
  const list = listIn(value, inside); if (!list?.length) return null;
  const all = [...new Set(list.flatMap((n) => Object.keys(n)))], out: Layout = { inside, text: '', shown: '', id: '', time: '', by: '', done: '', other: [] };
  for (const [what, [names, fits]] of Object.entries(NAMES) as [keyof typeof NAMES, (typeof NAMES)['text']][]) {
    const always = what === 'text' || what === 'id' || what === 'shown'; // the others may be missing in notes from an older version of the game
    out[what] = names.map((n) => all.find((k) => k.toLowerCase() === n)).find((k) => k !== undefined && list.every((n) => n[k] === undefined ? !always : fits(n[k]))) ?? '';
  }
  if (!out.text) return null; const known = Object.values(out).filter((v) => typeof v === 'string');
  out.other = all.filter((k) => !known.includes(k) && !SPOTS.includes(k.toLowerCase()) && list.every((n) => n[k] !== undefined)); return out;
}
const keyOf = (n: Note, l: Layout) => l.id ? String(n[l.id]) : `${l.time ? n[l.time] : ''}|${n[l.text]}`;
const placeOf = (n: Note) => { for (const k of Object.keys(n)) if (SPOTS.includes(k.toLowerCase())) { const v = n[k], s = isMap(v) ? v.place ?? v.name : v; if (typeof s === 'string') return s.slice(0, 80); } return ''; };
/** As the game would take it from its own text box. */
export function cleaned(v: unknown): string {
  if (typeof v !== 'string') throw new Error('Write something first'); const t = v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim(); if (!t) throw new Error('Write something first');
  const long = Buffer.byteLength(t); if (long > LONGEST) throw new Error(`That is too long for a note in your game: ${long} of ${LONGEST} letters.`); return t;
}
/** A new note, exactly like the ones the game made. */
export function noteLike(list: Note[], l: Layout, text: string, by: number, now = Date.now()): Note {
  const last = (k: string) => list.findLast((n) => n[k] !== undefined)?.[k], n: Note = { [l.text]: text };
  if (l.id) n[l.id] = typeof last(l.id) === 'number' ? Math.max(0, ...list.map((x) => Number(x[l.id]) || 0)) + 1 : randomUUID().toUpperCase();
  if (l.time) n[l.time] = Number(last(l.time) ?? 0) > 1e11 ? now : Math.floor(now / 1000); if (l.by) n[l.by] = typeof last(l.by) === 'string' ? String(by) : by;
  if (l.shown) n[l.shown] = STAND_IN; if (l.done) n[l.done] = false; return n;
}
/** Where the game's code seems to keep its notes. The owner sees it before anything is read. */
export function guessWhere(dir: string): Where | null {
  let best: { points: number; at: Where } | null = null;
  const look = (d: string) => { for (const e of readdirSync(d, { withFileTypes: true })) {
    if (e.name.startsWith('.') || e.name === 'node_modules') continue; const at = join(d, e.name); if (e.isDirectory()) { look(at); continue; } if (!/\.luau?$/i.test(e.name)) continue;
    const s = readFileSync(at, 'utf8'), store = /GetDataStore\(\s*["']([^"']+)["']/.exec(s)?.[1]; if (!store) continue;
    const points = (/note/i.test(store) ? 2 : 0) + (/notes?\b/i.test(e.name.replace(/\..*$/, '')) ? 1 : 0) + (/admin/i.test(store + e.name) ? 1 : 0); if (!/note/i.test(store + e.name) || (best && best.points >= points)) continue;
    const key = /:\s*(?:Get|Set|Update)Async\(\s*["']([^"']+)["']/.exec(s)?.[1] ?? /\b\w*KEY\w*\s*(?::\s*string\s*)?=\s*["']([^"']+)["']/i.exec(s)?.[1]; if (key) best = { points, at: { store, key, scope: '' } };
  } };
  look(dir); return (best as { at: Where } | null)?.at ?? null;
}

/** What Roblox said, in words for the owner. The same trouble is worded for the orchestrator elsewhere. */
export const worded = (e: any): Error => e.needs === 'read' || e.needs === 'update' || e.needs === 'list' ? new Error(`Your Roblox API key may not ${e.needs === 'read' ? 'read' : e.needs === 'list' ? 'list' : 'change'} saved data. In the Creator Hub, open the key, add universe-datastores for this game, tick "read"${e.needs === 'list' ? ', "list"' : ''} and "update" under universe-datastores.objects, and save. Then try again.`)
  : e.needs === 'publish' ? new Error('Your Roblox API key may not send messages to servers. In the Creator Hub, open the key, search Access Permissions for messaging-service and add it, choose this game, tick universe-messaging-service:publish, and save. Then try again.')
  : e.needs === 'key' ? new Error('Save a Roblox API key on the Roblox page first.') : e.needs === 'link' ? new Error('This game is not connected to Roblox yet. That is done on the Roblox page.') : e;

interface Deps { db: Db; folder: (game: number) => string; entry: (game: number, what: Where, change: boolean) => Promise<Entry | undefined>; write: (game: number, what: Where, was: Entry, value: unknown) => Promise<unknown>; /** The owner's own number on Roblox. */ me: () => Promise<number>; tell: (game: number, text: string) => void }
export function gameNotes({ db, folder, entry, write, me, tell }: Deps) {
  const get = <T>(k: string): T | null => { const r = db.get<{ value: string }>('SELECT value FROM settings WHERE key=?', k); return r ? JSON.parse(r.value) : null; };
  const put = (k: string, v: unknown) => db.run('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, JSON.stringify(v));
  type Kept = { at: Where; /** As it was seen last, for when every note is gone. */ layout: Layout | null }; const kept = (id: number) => get<Kept>(`notes-${id}`), lines = new Map<number, Promise<unknown>>();
  const said = worded;
  const NONE = 'Nothing is saved there yet. Write a first note in your game, then look again.', ODD = 'What is saved there does not look like a list of notes, so the app leaves it alone.';
  function understood(k: Kept, was: Entry | undefined) {
    if (!was) throw new Error(NONE); const layout = layoutOf(was.value) ?? k.layout, list = layout && listIn(was.value, layout.inside);
    if (!layout) throw new Error((Array.isArray(was.value) || isMap(was.value)) && !Object.keys(was.value as object).length ? NONE : ODD); if (!list) throw new Error(ODD); return { layout, list };
  }
  const cannot = (l: Layout) => l.other.length ? `The app cannot add notes here: every note in your game also has ${l.other.map((o) => `"${o}"`).join(' and ')}, and it does not know what belongs there.` : '';
  async function look(id: number): Promise<NotesPage> {
    const k = kept(id), page: NotesPage = { at: k?.at ?? null, guess: null, notes: [], noAdd: '', canTick: false, hides: false, problem: '' }; if (!k) return { ...page, guess: guessWhere(folder(id)) };
    try {
      const was = await entry(id, k.at, false), { layout: l, list } = understood(k, was), mine = await me(), sent = get<Record<string, number>>(`notes-sent-${id}`) ?? {}; put(`notes-${id}`, { ...k, layout: l });
      const notes = list.map((n): GameNote => { const own = !l.by || String(n[l.by]) === String(mine), t = l.time ? Number(n[l.time]) || 0 : 0, key = keyOf(n, l); return { key, text: String((!own && l.shown && n[l.shown]) || n[l.text]), at: t ? t > 1e11 ? t : t * 1000 : null, mine: own, done: !!l.done && n[l.done] === true, place: placeOf(n), sent: sent[key] ?? null }; });
      return { ...page, notes: notes.reverse(), noAdd: cannot(l), canTick: !!l.done, hides: !!l.shown };
    } catch (e: any) { return { ...page, problem: said(e).message }; }
  }
  /** Changes the list over exactly the version that was read. When the game saved a newer one in between, it starts again from that. */
  function edit(id: number, change: (list: Note[], l: Layout) => void, there: (list: Note[], l: Layout) => boolean) {
    const run = async () => {
      const k = kept(id); if (!k) throw new Error('Say first where your game keeps its notes');
      for (let i = 0; ; i++) try {
        const was = await entry(id, k.at, true), { layout } = understood(k, was), value = structuredClone(was!.value), list = listIn(value, layout.inside)!;
        // An empty table comes back from Roblox as a table without a kind, which has to be a list to add to it.
        const full = Array.isArray(layout.inside ? (value as Note)[layout.inside] : value) ? value : layout.inside ? { ...(value as Note), [layout.inside]: list } : list;
        change(list, layout); await write(id, k.at, was!, full); return;
      } catch (e: any) {
        if (e.unsure) { const now = await entry(id, k.at, false).catch(() => undefined); try { const { layout, list } = understood(k, now); if (there(list, layout)) return; } catch { /* then it stays unsure */ } throw new Error(`It is not certain whether that worked: ${e.message} Look at the list again before you repeat it.`); }
        if (i < 3 && /something newer/.test(e.message)) continue; throw said(e);
      }
    };
    const next = (lines.get(id) ?? Promise.resolve()).then(run, run); lines.set(id, next.catch(() => {})); return next;
  }
  return {
    look,
    /** Only kept when there really are notes. Nothing at all forgets the place, and leaves the notes in the game. */
    async connect(id: number, at: Where | null): Promise<NotesPage> {
      if (!at) { db.run('DELETE FROM settings WHERE key IN (?, ?)', `notes-${id}`, `notes-sent-${id}`); return look(id); }
      const clean = Object.fromEntries((['store', 'key', 'scope'] as const).map((k) => [k, String(at[k] ?? '').trim()])) as unknown as Where; if (!clean.store || !clean.key || [clean.store, clean.key, clean.scope].some((s) => s.length > 50)) throw new Error('Give the name of the data store and the key, up to 50 letters each');
      const k: Kept = { at: clean, layout: null }; let l: Layout; try { l = understood(k, await entry(id, clean, false)).layout; } catch (e) { throw said(e); } put(`notes-${id}`, { at: clean, layout: l }); return look(id);
    },
    async add(id: number, text: unknown) {
      const t = cleaned(text), by = await me(); if (!by) throw new Error('Roblox could not say who you are just now. Try again.'); let made: Note | null = null;
      await edit(id, (list, l) => { const no = cannot(l); if (no) throw new Error(no); if (list.length >= MOST) throw new Error(`There are already ${MOST} notes. Delete some finished ones in the game first.`); made = { ...noteLike(list, l, t, by), ...(made && l.id && typeof made[l.id] === 'string' ? { [l.id]: made[l.id] } : {}) }; list.push(made); }, (list, l) => list.some((n) => keyOf(n, l) === keyOf(made!, l)));
    },
    /** Several at once, as one change. Says which ones are gone. */
    async tick(id: number, keys: string[], done: boolean): Promise<Record<string, string>> {
      let gone: string[] = []; const right = (list: Note[], l: Layout) => keys.every((k) => { const n = list.find((x) => keyOf(x, l) === k); return !n || n[l.done] === done; });
      await edit(id, (list, l) => { if (!l.done) throw new Error('Notes in this game cannot be ticked off'); gone = keys.filter((k) => !list.some((n) => keyOf(n, l) === k)); if (gone.length === keys.length) throw new Error('They are not there any more'); for (const n of list) if (keys.includes(keyOf(n, l))) n[l.done] = done; }, right);
      return Object.fromEntries(gone.map((k) => [k, 'It is not there any more']));
    },
    /** Hands notes to the orchestrator, as a message from the owner. */
    async send(id: number, keys: string[]): Promise<Record<string, string>> {
      if (keys.length > AT_ONCE) throw new Error(`Send up to ${AT_ONCE} notes at once`); const now = await look(id); if (now.problem) throw new Error(now.problem);
      const list = now.notes.filter((n) => keys.includes(n.key)); if (!list.length) throw new Error('They are not there any more');
      tell(id, `Please take care of ${list.length === 1 ? 'this note' : 'these notes'} from the admin menu of my game. Make tasks where something has to be done, put together what belongs together, and ask me when a note is not clear. I tick them off myself on the Notes page.\n\n${list.map((n, i) => `${i + 1}. ${n.text.replace(/\n+/g, ' / ')}${n.place ? ` (written at: ${n.place})` : ''}${n.mine ? '' : ' (from another admin)'}`).join('\n')}`);
      const there = new Set(now.notes.map((n) => n.key)), sent = Object.entries(get<Record<string, number>>(`notes-sent-${id}`) ?? {}).filter(([k]) => there.has(k)); put(`notes-sent-${id}`, { ...Object.fromEntries(sent), ...Object.fromEntries(list.map((n) => [n.key, Date.now()])) });
      return Object.fromEntries(keys.filter((k) => !list.some((n) => n.key === k)).map((k) => [k, 'It is not there any more']));
    },
  };
}
export type GameNotes = ReturnType<typeof gameNotes>;
