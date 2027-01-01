// Friends who linked their apps: who they are, which games of this owner each of them may look at, and the line to each friend's app.
// Both apps open a connection to the sharing service, which passes on what they send. It is locked between the two (tunnel.ts), and every request
// of a friend goes through the short list in friendapp.ts, which only looks. Nothing that comes from a friend can change anything here.
import { createHash } from 'node:crypto';
import type { Db } from './db.ts';
import { keepKey, line, loadKey, makeKey, MOST, piece, plain, read, unplain, VERSION, words, type Line, type Own } from './tunnel.ts';

export interface Friend {
  /** The number of the link. */ id: number; name: string; handle: string | null; way: 'github' | 'discord';
  /** asked: they have not answered yet. asks: the owner has not. */ state: 'asked' | 'asks' | 'linked';
  /** Their app is open and answers. */ here: boolean; /** Games of the owner they may look at, and whether the chat with the orchestrator is part of it. */ games: number[]; chat: boolean;
  /** The same on both sides when nobody sits in between. */ code: string; /** Why there is no line, when it is more than the other app being closed. */ problem: string;
}
export interface FriendsInfo { /** The signed-in account may link with friends. */ may: boolean; error: string; friends: Friend[] }
/** What one friend may look at, asked again for every request. */
export interface Seen { link: number; games: () => number[]; chat: () => boolean }
/** The friend's app said no. Its words were written by somebody else. */
export class TheySaid extends Error {}
export type FriendAsk = (who: Seen, what: string, body: any) => Promise<unknown | AsyncIterable<Uint8Array>>;
interface Known { id: number; name: string; handle: string | null; way: 'github' | 'discord'; side: 'a' | 'b'; state: Friend['state']; mine: string | null; theirs: string | null }
interface Mine { /** Their key as it was when the two were linked. Another one later is not accepted. */ key?: string; games: number[]; chat: boolean; /** The owner ended it, but the service has not heard yet. */ ended?: true }
interface Wait { ok: (v: any) => void; no: (e: Error) => void; file: boolean; parts: Uint8Array[]; size: number; late: NodeJS.Timeout; /** However slowly it arrives, not longer than this. */ last: number }
interface Conn { id: number; side: 'a' | 'b'; theirs: string; ws: WebSocket | null; round: string; e: Own | null; line: Line | null; /** Something they locked opened, so it is them. */ sure: boolean; todo: Promise<unknown>; again: NodeJS.Timeout | null; beat: NodeJS.Timeout | null; heard: number; fails: number; next: number; waits: Map<number, Wait>; asked: number; /** Requests under way, and the ones that wait for a place. */ out: number; queue: (() => void)[]; over: boolean; problem: string }

const AT_ONCE = 16, BIGGEST = 16e6, GONE = 'Their PC is off, or Brick Foreman is closed there.';
const CHANGED = 'Their app has another key than when you were linked. End the link and make a new one.', FOREIGN = 'This link was not made with this app. End it and make a new one.', ENDED = 'You ended this, but the sharing service has not heard it yet. Neither of you sees the other\'s games. The app tries again by itself.';
const oneLine = (v: unknown, most: number) => String(v ?? '').replace(/[\s\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').trim().slice(0, most), isKey = (v: unknown) => v === null || (typeof v === 'string' && /^[\w-]{87}$/.test(v));
/** What the service says about one link, or nothing when it makes no sense. The number becomes the name of a folder here. */
function right(x: any): Known | [] {
  if (!x || !Number.isSafeInteger(x.id) || x.id < 1 || typeof x.name !== 'string' || !['github', 'discord'].includes(x.way) || !['a', 'b'].includes(x.side) || !['asked', 'asks', 'linked'].includes(x.state) || !isKey(x.mine) || !isKey(x.theirs)) return [];
  return { id: x.id, name: oneLine(x.name, 60) || 'Somebody', handle: typeof x.handle === 'string' ? oneLine(x.handle, 60) : null, way: x.way, side: x.side, state: x.state, mine: x.mine, theirs: x.theirs };
}
/** Long enough that nobody can find other keys that give the same one. */
const codeOf = (a: string, b: string) => { const d = createHash('sha256').update(`brick-foreman friends\n${[a, b].sort().join('\n')}`).digest(); return [0, 1, 2, 3, 4].map((i) => String(d.readUIntBE(i * 6, 6) % 100_000).padStart(5, '0')).join(' '); };

export function friendLines(d: { db: Db; may: () => boolean; /** A request to the sharing service, with the owner's pass. */ ask: (path: string, o?: RequestInit) => Promise<Response>; open: (id: number) => WebSocket; answer: FriendAsk; keep: (saved: string) => void; changed: () => void; note: (title: string, body: string) => void; /** They are not linked any more. */ gone?: (id: number) => void; wait?: number; patience?: number; every?: number }) {
  const kept = <T>(key: string, other: T): T => { const r = d.db.get<{ value: string }>('SELECT value FROM settings WHERE key=?', key); return r ? JSON.parse(r.value) : other; };
  const save = (key: string, v: unknown) => d.db.run('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, JSON.stringify(v));
  let own: Own | null = null, making: Promise<Own> | null = null, known = false, stopped = false, error = '', list = kept<Known[]>('friends', []), mine = kept<Record<string, Mine>>('friend-sees', {}), looked = 0, looking: Promise<void> | null = null, told = new Set(list.map((f) => f.id));
  const conns = new Map<number, Conn>(), key = () => own ? Promise.resolve(own) : making ??= makeKey(true).then(async (k) => { d.keep(await keepKey(k)); return own = k; }).finally(() => { making = null; });
  const mineOf = (id: number): Mine => mine[id] ?? { games: [], chat: false }, put = (id: number, m: Mine) => { mine = { ...mine, [id]: m }; save('friend-sees', mine); };
  const there = (games: unknown) => { const l = Array.isArray(games) ? games : []; return d.db.all<{ id: number }>('SELECT id FROM games').map((g) => g.id).filter((id) => l.includes(id)); };
  const seen = (id: number): Seen => ({ link: id, games: () => list.some((f) => f.id === id && f.state === 'linked') && !mineOf(id).ended ? there(mineOf(id).games) : [], chat: () => mineOf(id).chat });

  // ---------------------------------------------------------------- the line to one friend
  const post = (c: Conn, round: string, kind: 0 | 1, data: Uint8Array) => { if (c.ws?.readyState !== 1 || c.round !== round) return; const out = new Uint8Array(1 + data.length); out[0] = kind; out.set(data, 1); c.ws.send(out); };
  const lose = (c: Conn) => { c.line = null; c.e = null; c.round = ''; const was = c.sure; c.sure = false; for (const w of c.waits.values()) { clearTimeout(w.late); w.no(new Error(GONE)); } c.waits.clear(); if (was) d.changed(); };
  const drop = (c: Conn) => { const old = c.ws; c.ws = null; if (c.beat) clearInterval(c.beat); c.beat = null; lose(c); try { old?.close(); } catch { /* gone */ } };
  const end = (c: Conn) => { c.over = true; conns.delete(c.id); if (c.again) clearTimeout(c.again); c.again = null; drop(c); };
  const later = (c: Conn) => { if (c.again || c.over || stopped) return; c.again = setTimeout(() => { c.again = null; connect(c); }, Math.min(60_000, (d.wait ?? 2000) * 2 ** Math.min(6, c.fails++)) * (0.7 + Math.random() * 0.6)); c.again.unref(); };
  const wrong = (c: Conn, why: string) => { if (c.problem !== why) { c.problem = why; d.changed(); } };
  function connect(c: Conn) {
    if (c.ws || c.over || stopped) return; let ws: WebSocket; try { ws = d.open(c.id); } catch { return later(c); } c.ws = ws; ws.binaryType = 'arraybuffer'; c.heard = Date.now();
    const step = (f: () => unknown) => { c.todo = c.todo.then(() => c.ws === ws ? f() : undefined).catch(() => { if (c.ws === ws) { drop(c); later(c); } }); }; // one thing that does not open ends the connection
    ws.onopen = () => { if (c.ws !== ws) return; c.beat = setInterval(() => { if (Date.now() - c.heard > 80_000) { drop(c); return later(c); } ws.send('ping'); }, 30_000); c.beat.unref(); };
    ws.onmessage = (ev) => {
      if (c.ws !== ws) return; c.heard = Date.now(); if (typeof ev.data !== 'string') { const u = new Uint8Array(ev.data as ArrayBuffer); return step(() => hear(c, u)); } if (ev.data === 'pong') return;
      let m: any; try { m = JSON.parse(ev.data); } catch { return; } if (m.here === false) return step(() => lose(c)); if (m.here !== true || typeof m.round !== 'string') return;
      step(async () => { lose(c); const me = await key(), e = await makeKey(); if (c.ws !== ws) return; c.round = m.round; c.e = e; post(c, c.round, 0, plain({ v: VERSION, r: c.round.slice(0, 8), s: me.pub, e: e.pub })); });
    };
    ws.onclose = (ev) => { if (c.ws !== ws) return; drop(c); if (ev.code === 4005) void look(true).catch(() => {}); later(c); }; ws.onerror = () => { /* closes too */ };
  }
  async function hear(c: Conn, u: Uint8Array) {
    const data = u.subarray(1);
    if (u[0] === 0) {
      if (!c.e || c.line) return; const m = unplain(data); if (m.r !== c.round.slice(0, 8)) return; if (m.v !== VERSION) return wrong(c, 'One of you has an older Brick Foreman. Update it.'); if (m.s !== c.theirs) return wrong(c, CHANGED);
      const round = c.round; c.line = await line(c.side === 'a' ? 'phone' : 'pc', { s: await key(), e: c.e }, { s: m.s, e: m.e }, (x) => post(c, round, 1, x)); return c.line.send(words({ hi: true }));
    }
    if (!c.line) return; const m = read(await c.line.open(data)); if (!c.sure) { c.sure = true; c.fails = 0; c.problem = ''; d.changed(); }
    if (m.kind === 'piece') {
      const w = c.waits.get(m.id); if (!w) return; if (!m.last && !m.data.length) return settle(c, m.id, new Error('That did not arrive in one piece. Try again.')); w.size += m.data.length; if (w.size > (w.file ? PART : BIGGEST)) return settle(c, m.id, new Error('That is too big'));
      w.parts.push(m.data); if (Date.now() > w.last) return settle(c, m.id, new Error('The connection is too slow for this.')); w.late.refresh(); if (!m.last) return; const all = Buffer.concat(w.parts); if (w.file) return settle(c, m.id, null, all); const v = read(all); return v.kind === 'words' ? settle(c, m.id, said(c, v.value), v.value?.ok) : settle(c, m.id, new Error('That did not arrive in one piece. Try again.'));
    }
    const v = m.value; if (v?.hi || !Number.isInteger(v?.id)) return;
    if (typeof v.ask === 'string') { if (c.asked >= AT_ONCE * 2) throw new Error('too much at once'); void reply(c, c.line, v.id, v.ask, v.body); return; }
    settle(c, v.id, said(c, v) ?? (c.waits.get(v.id)?.file ? new Error('That did not arrive in one piece. Try again.') : null), v.ok);
  }
  const said = (c: Conn, v: any) => v?.error ? new TheySaid(`${list.find((f) => f.id === c.id)?.name ?? 'Your friend'}'s app said: ${oneLine(v.error, 200)}`) : null;
  function settle(c: Conn, id: number, e: Error | null, v?: unknown) { const w = c.waits.get(id); if (!w) return; c.waits.delete(id); clearTimeout(w.late); if (e) w.no(e); else w.ok(v); }
  const room = async (c: Conn) => { while (c.ws && c.ws.bufferedAmount > 1e6) await new Promise((r) => setTimeout(r, 30)); };
  /** Answers a friend's app. */
  async function reply(c: Conn, l: Line, id: number, what: string, body: unknown) {
    const on = () => c.line === l; c.asked++;
    try {
      const v = await d.answer(seen(c.id), what, body && typeof body === 'object' ? body : {}), parts = async function* () { if (v && typeof v === 'object' && Symbol.asyncIterator in v) yield* v as AsyncIterable<Uint8Array>; else yield words({ id, ok: v ?? null }); };
      let whole = true; for await (const part of parts()) { if (whole && part.length <= MOST && !(v && typeof v === 'object' && Symbol.asyncIterator in v)) { if (on()) await l.send(part); return; } whole = false; for (let i = 0; i < part.length; i += MOST) { if (!on()) return; await l.send(piece(id, false, part.subarray(i, i + MOST))); await room(c); } }
      if (on()) await l.send(piece(id, true, new Uint8Array()));
    } catch (e: any) { if (on()) await l.send(words({ id, error: String(e?.message ?? 'Something went wrong').slice(0, 500) })).catch(() => {}); } finally { c.asked--; }
  }
  async function request(id: number, what: string, body: object, file: boolean): Promise<any> {
    const c = conns.get(id), f = list.find((x) => x.id === id); if (!f || f.state !== 'linked') throw new Error('You are not linked with this friend.'); if (!c?.line || !c.sure) throw new Error(c?.problem || GONE);
    // Not more than a few at the same time for each friend; the rest waits here, so that a page full of pictures does not flood the other app.
    if (c.out >= AT_ONCE) await new Promise<void>((go) => c.queue.push(go)); else c.out++;
    try {
      if (!c.line || !c.sure) throw new Error(c.problem || GONE);
      return await new Promise((ok, no) => { const n = c.next++, late = setTimeout(() => settle(c, n, new Error(`${f.name}'s app did not answer in time. Try again.`)), d.patience ?? 60_000); late.unref(); c.waits.set(n, { ok, no, file, parts: [], size: 0, late, last: Date.now() + 5 * (d.patience ?? 60_000) }); c.line!.send(words({ id: n, ask: what, body })).catch((e) => settle(c, n, e)); });
    } finally { const go = c.queue.shift(); if (go) go(); else c.out--; }
  }

  // ---------------------------------------------------------------- who is linked
  /** Has the lines there should be, and no other. */
  function match() {
    const on = known && !stopped && d.may(), want = on && own ? list.filter((f) => f.state === 'linked' && f.theirs && f.mine === own!.pub && mineOf(f.id).key === f.theirs && !mineOf(f.id).ended) : [];
    for (const c of [...conns.values()]) if (!want.some((f) => f.id === c.id)) end(c);
    for (const f of want) if (!conns.has(f.id)) { const c: Conn = { id: f.id, side: f.side, theirs: f.theirs!, ws: null, round: '', e: null, line: null, sure: false, todo: Promise.resolve(), again: null, beat: null, heard: 0, fails: 0, next: 1, waits: new Map(), asked: 0, out: 0, queue: [], over: false, problem: '' }; conns.set(f.id, c); connect(c); }
  }
  const forget = (id: number) => { const { [id]: _, ...rest } = mine; mine = rest; save('friend-sees', mine); }, tell = (id: number) => d.ask(`/friends/${id}`, { method: 'DELETE' }).catch(() => null).then((r) => { if (!r?.ok && r?.status !== 404) throw new Error('The sharing service cannot be reached. Check your internet and try again.'); });
  async function call(path: string, o?: RequestInit) { const r = await d.ask(path, o).catch(() => null); if (!r) throw new Error('The sharing service cannot be reached. Check your internet and try again.'); const v: any = await r.json().catch(() => null); if (!r.ok) throw new Error(v?.error ?? 'The sharing service had a problem. Try again in a moment.'); return v; }
  /** Asks the service who is linked. fresh: also when that was asked a moment ago. */
  async function look(fresh = false) {
    if (!known || stopped || !d.may()) return; if (looking) { if (!fresh) return looking; await looking.catch(() => {}); if (looking) return looking; } if (!fresh && Date.now() - looked < 8000) return;
    return looking = (async () => {
      try {
        const all = (await call('/friends'))?.friends, ids = new Set<number>(); let now = (Array.isArray(all) ? all : []).slice(0, 200).flatMap(right).filter((f) => !ids.has(f.id) && !!ids.add(f.id));
        for (const f of now) if (mineOf(f.id).ended) await tell(f.id).then(() => { now = now.filter((x) => x !== f); forget(f.id); }, () => {});
        const gone = list.filter((f) => !now.some((x) => x.id === f.id)); looked = Date.now(); error = '';
        for (const f of now) { if (f.state === 'linked' && f.theirs && mine[f.id] && !mine[f.id].key) put(f.id, { ...mineOf(f.id), key: f.theirs }); // only for a link this app asked for itself
          if (f.state === 'asks' && !told.has(f.id)) d.note(`${f.name} wants to link with you`, 'Open Settings, Friends in Brick Foreman to say yes or no.'); if (f.state === 'linked' && list.some((x) => x.id === f.id && x.state === 'asked')) d.note(`${f.name} said yes`, 'Their games are in your list of games now.'); told.add(f.id); }
        for (const f of gone) { if (mine[f.id] && !mine[f.id].key) forget(f.id); else if (mine[f.id]) put(f.id, { ...mineOf(f.id), games: [], chat: false }); d.gone?.(f.id); } // their key stays noted, in case the link comes back with another one
        const other = JSON.stringify(list) !== JSON.stringify(now); list = now; save('friends', list); match(); if (other) d.changed();
      } catch (e: any) { if (error !== e.message) { error = e.message; d.changed(); } throw e; }
    })().finally(() => { looking = null; });
  }
  const every = setInterval(() => void look().catch(() => {}), d.every ?? 5 * 60_000); every.unref(); const find = (id: number) => { const f = list.find((x) => x.id === id); if (!f) throw new Error('This friend is not in the list any more.'); return f; };
  return {
    info(): FriendsInfo {
      if (!d.may()) return { may: false, error: '', friends: [] };
      return { may: true, error, friends: list.map((f) => { const c = conns.get(f.id), m = mineOf(f.id), linked = f.state === 'linked', k = own && f.mine === own.pub; return { id: f.id, name: f.name, handle: f.handle, way: f.way, state: f.state, here: !!c?.sure, games: there(m.games), chat: m.chat, code: linked && own && f.theirs ? codeOf(own.pub, f.theirs) : '', problem: m.ended ? ENDED : !linked || !known ? '' : !own || !k ? 'You were linked on another PC, or this one was set up again. End the link and make a new one.' : !m.key ? FOREIGN : m.key !== f.theirs ? CHANGED : c?.problem ?? '' }; }) };
    },
    look,
    /** The key comes from the desktop app, which keeps it locked by Windows. */
    async restore(saved: string) { try { own = await loadKey(saved); } catch { /* none yet: links from before have to be made again */ } if (!own && list.length) await key(); known = true; match(); await look(true).catch(() => {}); },
    /** The sign-in for sharing changed. */
    check() { if (!d.may()) { looked = 0; return match(); } void look().catch(() => {}); match(); },
    async invite(person: number, games: unknown) { const { id } = await call('/friends', { method: 'POST', body: JSON.stringify({ person, key: (await key()).pub }) }); put(id, { games: there(games), chat: false }); await look(true); },
    async accept(id: number, games: unknown) { const f = find(id); if (f.state !== 'asks' || !f.theirs) throw new Error('Nobody waits for this any more.'); await call(`/friends/${id}`, { method: 'POST', body: JSON.stringify({ key: (await key()).pub }) }); put(id, { key: f.theirs, games: there(games), chat: false }); await look(true); },
    allow(id: number, games: unknown, chat: boolean) { find(id); put(id, { ...mineOf(id), games: there(games), chat }); d.changed(); },
    /** Here it ends at once, whether or not the service can be reached. */
    async remove(id: number) { const f = find(id), was = mineOf(id); if (f.state === 'linked') { put(id, { ...was, games: [], chat: false, ended: true }); match(); d.gone?.(id); d.changed(); } try { await tell(id); } catch (e) { if (f.state === 'linked') return; throw e; } list = list.filter((f) => f.id !== id); save('friends', list); forget(id); match(); d.gone?.(id); d.changed(); },
    ask: <T = any>(id: number, what: string, body: object = {}): Promise<T> => request(id, what, body, false),
    /** A file in parts, one after the other, so a slow connection never has much of it under way. */
    async *file(id: number, path: string): AsyncGenerator<Buffer> { for (let from = 0; ;) { const b: Buffer = await request(id, 'file', { path, from }, true); if (b.length) yield b; from += b.length; if (b.length < PART) return; if (from > MOST_FILE) throw new Error('That is too big'); } },
    stop() { stopped = true; clearInterval(every); for (const c of [...conns.values()]) end(c); },
  };
}
/** How much of a file goes out for one request. */
export const PART = 2 * 1024 * 1024; const MOST_FILE = 300e6;
export type Friends = ReturnType<typeof friendLines>;
