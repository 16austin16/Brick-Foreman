// The controls on the Admin page. The orchestrator says which there are and what their dialogs hold, a script in the game does what they say, and only the owner uses them.
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Db } from './db.ts';
import { worded } from './notes.ts';

export const KINDS = ['text', 'long_text', 'number', 'slider', 'choice', 'choices', 'yes_no', 'player', 'time', 'color', 'heading', 'note'] as const;
export type Value = string | number | boolean | string[];
export interface Option { value: string; label: string }
export interface Field { id: string; kind: typeof KINDS[number]; /** For a heading or a note, what it says. */ label: string; hint?: string; placeholder?: string; start?: Value; optional?: boolean; options?: Option[]; /** A choice as buttons next to each other instead of a menu. */ buttons?: boolean; min?: number; max?: number; step?: number; /** Two of these stand next to each other. */ half?: boolean; /** Only there while another field has one of these values. */ when?: { field: string; is: (string | number | boolean)[] } }
export interface Press { id: string; label: string; tone: 'main' | 'plain' | 'danger'; /** Asked before it goes out. */ confirm?: string }
export interface Control { id: string; name: string; about: string; /** Controls with the same one stand together under it. */ group: string; /** On the page itself instead of in a dialog. */ inline: boolean; open: string; fields: Field[]; buttons: Press[]; /** When the owner used it last. */ used: number | null }
export interface AdminPage { controls: (Control & { /** A script in the game listens for it. */ ready: boolean })[] }

/** What the game subscribes to. */
export const TOPIC = 'BrickForeman';
const MOST = 40, ROOM = 1000, ID = /^[a-z][a-z0-9_]{1,30}$/, PART = /^[a-z][a-z0-9_]{0,30}$/, COLOR = /^#[0-9a-f]{6}$/i, SAYS = ['heading', 'note'];
const line = (v: unknown, what: string, most: number, need = true) => { const t = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : ''; if ((need && !t) || t.length > most) throw new Error(`${what} needs ${need ? '1' : '0'} to ${most} characters`); return t; };
/** How the game gets it. The orchestrator hands this to whoever writes the script. */
export const CONTRACT = `When the owner uses a control, every running server gets a message on the MessagingService topic "${TOPIC}". Its Data is a text with JSON: {"action": "<id of the control>", "button": "<id of the button that was pressed>", "values": {"<id of a field>": <value>}, "id": "<different every time>", "at": <Unix seconds>}. Values: text, long_text, choice and color ("#RRGGBB") are texts, choices is a list of texts, number and slider are numbers, yes_no is true or false, player is the player's UserId, time is in Unix seconds. An optional field that was left empty, or one that was not shown, is missing. One server script subscribes to that topic, decodes it in a pcall, does nothing for an unknown action or a wrong value, skips an id it has seen, and names every action it knows by its id in that same script, because the app looks there. Every server gets it, so what may happen only once, such as changing the save of a player, is done only by the server that player is on. Use the code the game's own admin menu already has for the same thing. A text in it is as the owner typed it and NOT filtered: before players see it, run it through TextService:FilterStringAsync for each player with that player's own UserId, and show nothing when that fails. Studio does not get these messages, so make what the script does one function that can be tried there.`;

function readField(f: any, seen: Field[]): Field {
  const id = String(f?.id ?? ''), at = `Field "${id}"`; if (!PART.test(id) || seen.some((x) => x.id === id)) throw new Error(`${at} needs an id of its own: 1 to 31 small letters, numbers or _`); if (!KINDS.includes(f.kind)) throw new Error(`${at}: the kind is one of ${KINDS.join(', ')}`);
  const says = SAYS.includes(f.kind), out: Field = { id, kind: f.kind, label: line(f.label, `The label of ${id}`, says ? 300 : 80) }, extra = (k: 'hint' | 'placeholder', most: number) => { const t = line(f[k], `The ${k} of ${id}`, most, false); if (t) out[k] = t; };
  if (f.half === true) out.half = true;
  if (f.when) { const on = seen.find((x) => x.id === f.when.field); if (!on || SAYS.includes(on.kind)) throw new Error(`${at}: "when" needs a field that stands before it`); const is = (Array.isArray(f.when.is) ? f.when.is : [f.when.is]).filter((x: unknown) => ['string', 'number', 'boolean'].includes(typeof x)); if (!is.length || is.length > 50) throw new Error(`${at}: say in "when" for which values it is there`); out.when = { field: on.id, is }; }
  if (says) return out; extra('hint', 200); if (['text', 'long_text', 'number', 'player'].includes(out.kind)) extra('placeholder', 80); if (f.optional === true) out.optional = true;
  if (out.kind === 'choice' || out.kind === 'choices') {
    out.options = (Array.isArray(f.options) ? f.options : []).map((o: any) => typeof o === 'string' ? { value: line(o, `An option of ${id}`, 80), label: line(o, `An option of ${id}`, 80) } : { value: line(o?.value, `An option of ${id}`, 80), label: line(o?.label ?? o?.value, `An option of ${id}`, 80) });
    if (out.options!.length < 2 || out.options!.length > 100 || new Set(out.options!.map((o) => o.value)).size !== out.options!.length) throw new Error(`${at} needs 2 to 100 different options`); if (f.buttons === true && out.options!.length <= 8) out.buttons = true;
  }
  for (const k of ['min', 'max', 'step'] as const) if (typeof f[k] === 'number' && Number.isFinite(f[k])) out[k] = f[k]; if (out.min !== undefined && out.max !== undefined && out.min >= out.max) throw new Error(`${at}: min has to be less than max`); if (out.step !== undefined && out.step <= 0) throw new Error(`${at}: step has to be more than 0`);
  if (out.kind === 'text' || out.kind === 'long_text') { out.max = Math.min(800, Math.max(1, Math.round(out.max ?? 200))); delete out.min; delete out.step; }
  if (out.kind === 'slider' && (out.min === undefined || out.max === undefined)) throw new Error(`${at}: a slider needs min and max`);
  if (f.start !== undefined && f.start !== null && f.start !== '') { if (out.kind === 'player' || out.kind === 'time') throw new Error(`${at} cannot have a start value`); out.start = oneValue(out, f.start); } return out;
}
/** One field as it goes to the game. */
function oneValue(f: Field, v: any): Value {
  if (f.kind === 'yes_no') return v === true;
  if (f.kind === 'number' || f.kind === 'slider') { const n = Number(v); if (!Number.isFinite(n) || n < (f.min ?? -Infinity) || n > (f.max ?? Infinity)) throw new Error(`"${f.label}" has to be a number${f.min !== undefined ? ` from ${f.min}` : ''}${f.max !== undefined ? ` up to ${f.max}` : ''}`); return n; }
  if (f.kind === 'choice') { if (!f.options!.some((o) => o.value === v)) throw new Error(`Choose one for "${f.label}"`); return v; }
  if (f.kind === 'choices') { const l = Array.isArray(v) ? [...new Set(v)] : []; if (!l.every((x) => f.options!.some((o) => o.value === x))) throw new Error(`Choose from the list for "${f.label}"`); return l; }
  if (f.kind === 'color') { if (!COLOR.test(String(v))) throw new Error(`"${f.label}" has to be a color like #FF8800`); return String(v).toUpperCase(); }
  if (f.kind === 'time') { const t = typeof v === 'number' ? v : NaN; if (!Number.isInteger(t) || t < 1e9 || t > 1e11) throw new Error(`Choose a day and a time for "${f.label}"`); return t; }
  const t = String(v).replace(/\r\n?/g, '\n').replace(f.kind === 'long_text' ? /[\u0000-\u0009\u000b-\u001f\u007f]/g : /[\u0000-\u001f\u007f]/g, ' ').trim(); if ([...t].length > (f.max ?? 50)) throw new Error(`"${f.label}" can have up to ${f.max ?? 50} letters`); return t;
}
export function readControl(v: any): Omit<Control, 'used'> {
  const id = String(v?.id ?? ''); if (!ID.test(id)) throw new Error('The id is 2 to 31 small letters, numbers or _, starting with a letter');
  const list: any[] = v.fields ?? [], press: any[] = v.buttons ?? []; if (list.length > 25) throw new Error('A control can have up to 25 fields'); if (press.length > 6) throw new Error('A control can have up to 6 buttons');
  const fields: Field[] = []; for (const f of list) fields.push(readField(f, fields)); const buttons: Press[] = [];
  for (const b of press) { const bid = String(b?.id ?? ''); if (!PART.test(bid) || buttons.some((x) => x.id === bid)) throw new Error(`Button "${bid}" needs an id of its own: 1 to 31 small letters, numbers or _`); const confirm = line(b.confirm, `The question of ${bid}`, 200, false); buttons.push({ id: bid, label: line(b.label, `The label of ${bid}`, 40), tone: ['main', 'plain', 'danger'].includes(b.tone) ? b.tone : buttons.length ? 'plain' : 'main', ...(confirm ? { confirm } : {}) }); }
  if (!buttons.length) buttons.push({ id: 'send', label: 'Send to all servers', tone: 'main' });
  return { id, name: line(v.name, 'The name', 40), about: line(v.about, 'What it does', 200, false), group: line(v.group, 'The group', 40, false), inline: v.inline === true, open: line(v.open, 'The label that opens it', 30, false) || 'Open', fields, buttons };
}
/** A field is there while the one it depends on is there and has a fitting value. */
export function isThere(f: Field, all: Field[], given: Record<string, any>): boolean { const w = f.when; if (!w) return true; const on = all.find((x) => x.id === w.field)!, v = given[on.id]; return isThere(on, all, given) && (Array.isArray(v) ? v : [v]).some((x) => w.is.some((i) => String(i) === String(x))); }
/** What goes to the game, checked against the fields. */
export function valuesOf(c: Pick<Control, 'fields'>, given: any): Record<string, Value> {
  const out: Record<string, Value> = {}, all = given && typeof given === 'object' ? given : {};
  for (const f of c.fields) {
    if (SAYS.includes(f.kind) || !isThere(f, c.fields, all)) continue; const v = all[f.id]; if (f.kind !== 'yes_no' && (v === undefined || v === null || (Array.isArray(v) ? !v.length : String(v).trim() === ''))) { if (f.optional) continue; throw new Error(`Fill in "${f.label}"`); } out[f.id] = oneValue(f, v);
  }
  return out;
}
/** The scripts that listen for controls. */
function listeners(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name.startsWith('.') || e.name === 'node_modules') return []; const at = join(dir, e.name); if (e.isDirectory()) return listeners(at); if (!/\.luau?$/i.test(e.name)) return [];
    const s = readFileSync(at, 'utf8'); return new RegExp(`["']${TOPIC}["']`).test(s) ? [s] : [];
  });
}

interface Deps { db: Db; folder: (game: number) => string; /** To every running server of the published game. */ publish: (game: number, topic: string, message: string) => Promise<void>; /** The number behind a player's name, or null. */ player: (name: string) => Promise<number | null>; changed: (game: number) => void }
export function adminControls({ db, folder, publish, player, changed }: Deps) {
  const all = (id: number): Control[] => { const r = db.get<{ value: string }>('SELECT value FROM settings WHERE key=?', `controls-${id}`); return r ? JSON.parse(r.value) : []; };
  const put = (id: number, l: Control[]) => { db.run('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', `controls-${id}`, JSON.stringify(l)); changed(id); };
  const look = (id: number): AdminPage => { const l = all(id), code = l.length ? listeners(folder(id)) : []; return { controls: l.map((c) => ({ ...c, ready: code.some((s) => new RegExp(`\\b${c.id}\\b`).test(s)) })) }; };
  return {
    look,
    /** Adds one, or changes the one with the same id. */
    set(id: number, v: unknown): 'added' | 'changed' { const c = readControl(v), l = all(id), was = l.findIndex((x) => x.id === c.id); if (was < 0 && l.length >= MOST) throw new Error(`There are ${MOST} controls already. Remove one first`); if (was < 0) l.push({ ...c, used: null }); else l[was] = { ...c, used: l[was].used }; put(id, l); return was < 0 ? 'added' : 'changed'; },
    remove(id: number, control: string) { const l = all(id), rest = l.filter((c) => c.id !== control); if (rest.length === l.length) throw new Error(`There is no control "${control}". There are: ${l.map((c) => c.id).join(', ') || 'none'}`); put(id, rest); },
    /** Only ever called when the owner presses its button. */
    async use(id: number, control: unknown, button: unknown, given: unknown): Promise<void> {
      const c = look(id).controls.find((x) => x.id === control), b = c?.buttons.find((x) => x.id === button); if (!c || !b) throw new Error('This is not there any more. Look at the page again.'); if (!c.ready) throw new Error('No script in your game listens for this yet');
      const values = valuesOf(c, given); for (const f of c.fields) if (f.kind === 'player' && typeof values[f.id] === 'string') { const n = await player(String(values[f.id]).replace(/^@/, '')); if (!n) throw new Error(`Roblox does not know a player called "${values[f.id]}"`); values[f.id] = n; }
      const message = JSON.stringify({ action: c.id, button: b.id, values, id: randomUUID(), at: Math.floor(Date.now() / 1000) }); if (Buffer.byteLength(message) > ROOM) throw new Error('That is too much text for one message to the servers. Make it shorter.');
      try { await publish(id, TOPIC, message); } catch (e) { throw worded(e); } put(id, all(id).map((x) => x.id === c.id ? { ...x, used: Date.now() } : x));
    },
  };
}
export type AdminControls = ReturnType<typeof adminControls>;
