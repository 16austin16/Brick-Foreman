// The phone's end of the locked line to the app on the PC (server/tunnel.ts).
import { digits, line, makeKey, plain, promise, randomText, read, unplain, VERSION, words, type Line, type Own } from '../../server/tunnel.ts';

export type Now =
  | { at: 'starting' } | { at: 'out'; why: string } | { at: 'offline' } | { at: 'nopc' }
  | { at: 'new'; why: string } | { at: 'code'; code: string } | { at: 'stranger' } | { at: 'on' };
interface Kept { me: Own; pc: string }
const WAIT = 30_000;

/** The keys stay in this browser. The private half cannot be read, not even by this page. */
const store = async <T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
  const db = await new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open('brick-foreman', 1); r.onupgradeneeded = () => r.result.createObjectStore('keys'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  try { return await new Promise<T>((ok, no) => { const t = db.transaction('keys', mode), r = f(t.objectStore('keys')); t.oncomplete = () => ok(r.result); t.onerror = () => no(t.error); }); } finally { db.close(); }
};
const kept = () => store<Kept | undefined>('readonly', (s) => s.get('link')), keep = (k: Kept) => store('readwrite', (s) => s.put(k, 'link'));
export const forget = () => store('readwrite', (s) => s.delete('link'));
const device = () => /iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) ? 'iPad' : /Android/.test(navigator.userAgent) ? 'Android phone' : 'Browser';

export function connect(d: { now: (n: Now) => void; told: (m: any) => void }) {
  let ws: WebSocket | null = null, lock: Line | null = null, state: Now = { at: 'starting' }, next = 1, again = 0, fails = 0, beat = 0, heard = 0, over = false;
  let step: null | ((m: any) => Promise<void>) = null, todo: Promise<unknown> = Promise.resolve();
  const asked = new Map<number, { file: boolean; /** How many bytes are here so far. */ got?: (n: number) => void; parts: Uint8Array<ArrayBuffer>[]; ok: (v: any) => void; no: (e: Error) => void; late: number }>();
  const set = (n: Now) => { state = n; d.now(n); };
  const lose = (why: string) => { for (const a of asked.values()) { clearTimeout(a.late); a.no(new Error(why)); } asked.clear(); };
  const drop = () => { const old = ws; ws = null; lock = null; step = null; todo = Promise.resolve(); clearInterval(beat); lose('The connection was lost. Try again.'); try { old?.close(); } catch { /* gone */ } };
  const later = () => { clearTimeout(again); if (!over) again = window.setTimeout(open, Math.min(30_000, 1000 * 2 ** Math.min(5, fails++))); };
  const late = (id: number) => window.setTimeout(() => { const a = asked.get(id); asked.delete(id); a?.no(new Error('Your PC did not answer. Try again.')); }, WAIT);

  async function open() {
    clearTimeout(again); if (ws || over) return; if (document.hidden) return; // it opens again when the page is looked at
    const who = await fetch('api/me', { credentials: 'same-origin' }).catch(() => null); if (ws || over) return;
    if (!who) { set({ at: 'offline' }); return later(); } if (who.status === 401) return set({ at: 'out', why: '' }); if (!who.ok) { set({ at: 'offline' }); return later(); }
    const mine = ws = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/brickforeman/api/line`); mine.binaryType = 'arraybuffer'; heard = Date.now();
    mine.onmessage = (e) => { if (ws !== mine) return; heard = Date.now(); if (typeof e.data === 'string') { if (e.data !== 'pong') void first(JSON.parse(e.data)); return; } const data = new Uint8Array(e.data as ArrayBuffer); todo = todo.then(() => ws === mine ? hear(data) : undefined).catch(() => { if (ws === mine) { drop(); if (state.at !== 'stranger') set({ at: 'offline' }); later(); } }); };
    mine.onclose = (e) => { if (ws !== mine) return; const was = state.at; drop(); if (e.code === 4003 && was === 'code') return fresh('Your PC did not link this phone.'); if (e.code === 4003 && was === 'new') return later(); if (e.code === 4003) { set({ at: 'starting' }); return later(); } set(e.code === 4004 ? { at: 'nopc' } : { at: 'offline' }); if (e.code === 4002) fails = 0; later(); };
    beat = window.setInterval(() => { if (Date.now() - heard > 75_000) { drop(); set({ at: 'offline' }); return later(); } if (ws?.readyState === 1) { ws.send('ping'); here(); } }, 30_000);
  }
  const fresh = (why: string) => { set({ at: 'new', why }); later(); };
  const send = (v: unknown) => ws!.send(plain(v) as Uint8Array<ArrayBuffer>);
  /** The service says whether the PC is there. */
  async function first(m: { pc: boolean }) {
    if (!m.pc) return set({ at: 'nopc' }); const k = await kept().catch(() => undefined); if (!k) return set({ at: 'new', why: state.at === 'new' ? state.why : '' });
    const mine = ws, e = await makeKey(); step = async (a) => {
      if (a.no) { await forget(); drop(); return fresh(a.no === 'version' ? 'This page and the app do not fit together. Update Brick Foreman on your PC.' : 'This phone was removed on your PC. You can link it again.'); }
      if (a.s !== k.pc) { drop(); over = true; return set({ at: 'stranger' }); }
      lock = await line('phone', { s: k.me, e }, a, (x) => mine!.send(x as Uint8Array<ArrayBuffer>)); void ask('games').then((g) => { fails = 0; d.told({ games: g }); set({ at: 'on' }); }, () => {});
    };
    if (ws === mine) send({ v: VERSION, s: k.me.pub, e: e.pub });
  }
  async function hear(data: Uint8Array) {
    if (!lock) return step?.(unplain(data)); const m = read(await lock.open(data));
    if (m.kind === 'piece') { const a = asked.get(m.id); if (!a) return; a.parts.push(m.data); clearTimeout(a.late); a.got?.(a.parts.reduce((n, x) => n + x.length, 0)); if (!m.last) { a.late = late(m.id); return; } asked.delete(m.id); const all = new Blob(a.parts); if (a.file) a.ok(all); else { const v = read(new Uint8Array(await all.arrayBuffer())); if (v.kind === 'words') a.ok(v.value.ok); } return; }
    const v = m.value; if (v.linked) return step?.(v); const a = asked.get(v.id); if (!a) return d.told(v); asked.delete(v.id); clearTimeout(a.late); if ('error' in v) a.no(new Error(v.error)); else a.ok(v.ok);
  }
  function ask<T = any>(what: string, body: object = {}, got?: (n: number) => void): Promise<T> {
    return new Promise<T>((ok, no) => { if (!lock) return no(new Error('There is no connection to your PC right now.')); const id = next++; asked.set(id, { file: what === 'file', got, parts: [], ok, no, late: late(id) }); lock.send(words({ id, ask: what, body })).catch(no); });
  }
  /** While the page is looked at, the PC sends no notifications to this phone. */
  const here = () => { if (lock && state.at === 'on') void ask('here', { on: !document.hidden }).catch(() => {}); };
  const seen = () => { here(); if (!document.hidden && !ws) { fails = 0; void open(); } }; document.addEventListener('visibilitychange', seen); addEventListener('online', seen); void open();
  return {
    ask,
    /** Shows a code, which the owner types on the PC. */
    async link() {
      if (!ws || ws.readyState !== 1) throw new Error('There is no connection yet. Try again in a moment.'); const mine = ws, s = await makeKey(), e = await makeKey(), me = { s: s.pub, e: e.pub, n: randomText() };
      step = async (a) => {
        if (a.no) { drop(); return fresh(a.no === 'closed' ? 'On your PC, open Settings, Phone and press "Link a phone" first. Then try again here.' : 'This page and the app do not fit together. Update Brick Foreman on your PC.'); }
        send(me); lock = await line('phone', { s, e }, a, (x) => mine.send(x as Uint8Array<ArrayBuffer>)); const code = await digits(me, a); step = async () => { await keep({ me: s, pc: a.s }); step = null; fails = 0; void ask('games').then((g) => { d.told({ games: g }); set({ at: 'on' }); }, () => {}); }; set({ at: 'code', code });
      };
      send({ v: VERSION, commit: await promise(me), name: device() });
    },
    async signOut(alsoForget: boolean) { over = true; drop(); if (alsoForget) await forget(); await fetch('api/signout', { method: 'POST' }).catch(() => {}); location.reload(); },
    retry() { over = false; fails = 0; if (!ws) void open(); },
    stop() { over = true; drop(); document.removeEventListener('visibilitychange', seen); removeEventListener('online', seen); },
  };
}
