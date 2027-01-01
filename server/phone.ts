// The owner's phone: which phones may use this app, and the connection to them over the sharing service.
// The app opens the connection itself, so nothing on this PC can be reached from outside. What goes over it is locked between the phone and here (tunnel.ts),
// and what a linked phone may ask for is the short list in phoneapp.ts.
import type { Db } from './db.ts';
import { makeSender, push, senderOf, subOf, type Say, type Sub } from './push.ts';
import { digits, keepKey, line, loadKey, makeKey, MOST, piece, plain, promise, randomText, read, unplain, VERSION, words, type Hello, type Line, type Own } from './tunnel.ts';

export interface Phone { id: string; name: string; added: number; seen: number }
type Kept = Phone & { /** The phone's own lasting key. Only who has the other half gets a line. */ key: string; /** Where its notifications go, if it wants them. */ sub?: Sub };
/** Something that waits for the owner. key: stays the same for as long as it is the same thing. */
export interface Waiting { key: string; game: number; name: string; kind: 'question' | 'review'; text: string; go: string }
export interface PhoneInfo {
  /** The signed-in account may use it. */ may: boolean; on: boolean; url: string; state: 'off' | 'connecting' | 'ready' | 'lost' | 'elsewhere';
  phones: (Phone & { here: boolean; /** It gets notifications. */ told: boolean })[]; /** Until when a new phone can be linked. */ linking: number | null; /** A phone shows its code and waits. */ waiting: string | null; error: string;
}
/** What a phone asks: words come back, or a file. */
export type Ask = (what: string, body: any) => Promise<unknown | AsyncIterable<Uint8Array>>;
interface Conn { id: number; line: Line | null; promise?: { commit: string; name: string; mine: Own; n: string }; /** Not linked yet: the code it shows. */ code?: string; key?: string; name?: string; phone?: string; todo: Promise<unknown>; asked: number; /** When the page was last looked at. */ looked: number; /** When it started to, so that one that never finishes is let go. */ since: number }

const LINK_FOR = 10 * 60_000, TRIES = 3, UNUSED = 60 * 86_400_000, AT_ONCE = 12, LOOKING = 45_000, SOON = 20_000;

export function phones(d: { db: Db; url: () => string; may: () => boolean; /** Opens the connection to the sharing service. */ open: () => WebSocket; ask: Ask; keep: (saved: string) => void; changed: () => void; note: (title: string, body: string) => void; /** What waits for the owner now. */ waiting?: () => Waiting[]; /** The owner has the app in front of them. */ atPc?: () => Promise<boolean>; get?: typeof fetch; /** How long something waits before the phone hears of it. */ soon?: number; /** Shorter for tests. */ wait?: number; now?: () => number }) {
  const now = d.now ?? Date.now, kept = <T>(key: string, other: T): T => { const r = d.db.get<{ value: string }>('SELECT value FROM settings WHERE key=?', key); return r ? JSON.parse(r.value) : other; };
  const save = (key: string, v: unknown) => d.db.run('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, JSON.stringify(v));
  let on = kept('phone-on', false), list = kept<Kept[]>('phones', []).filter((p) => p.seen > now() - UNUSED), own: Own | null = null, sender: ReturnType<typeof makeSender> | null = null, making: Promise<Own> | null = null;
  let ws: WebSocket | null = null, state: PhoneInfo['state'] = 'off', error = '', linking: { until: number; tries: number; late: NodeJS.Timeout } | null = null, again: NodeJS.Timeout | null = null, beat: NodeJS.Timeout | null = null, fails = 0, heard = 0, stopped = false, known = false; const conns = new Map<number, Conn>();
  const key = () => own ? Promise.resolve(own) : making ??= makeKey(true).then(async (k) => { own = k; await keepAll(); return k; }).finally(() => { making = null; });
  const keepAll = async () => { if (own) d.keep(JSON.stringify({ ...JSON.parse(await keepKey(own)), ...(sender ? { sender } : {}) })); };
  const keepList = () => save('phones', list), set = (s: PhoneInfo['state'], why = '') => { state = s; error = why; d.changed(); };
  const packed = (id: number, data: Uint8Array) => { const out = new Uint8Array(4 + data.length); new DataView(out.buffer).setUint32(0, id); out.set(data, 4); return out; };
  const say = (c: Conn, data: Uint8Array) => { if (ws?.readyState === 1 && conns.get(c.id) === c) ws.send(packed(c.id, data)); };
  const end = (c: Conn) => { if (conns.get(c.id) !== c) return; conns.delete(c.id); if (ws?.readyState === 1) ws.send(JSON.stringify({ close: c.id })); d.changed(); };
  const fresh = (): Conn[] => linking ? [...conns.values()].filter((c) => c.code) : [];
  const shut = () => { if (linking) clearTimeout(linking.late); linking = null; for (const c of [...conns.values()]) if (c.promise || c.code) end(c); };

  /** What a phone sends. Until there is a line it says who it is; after that, everything has to open. */
  async function hear(c: Conn, data: Uint8Array) {
    if (c.line) {
      if (c.code) throw new Error('not linked yet'); const m = read(await c.line.open(data));
      if (!c.phone) { const p = list.find((x) => x.key === c.key); if (!p) throw new Error('removed'); c.phone = p.id; p.seen = now(); keepList(); d.changed(); } // it opened, so this is that phone
      if (m.kind !== 'words' || !Number.isInteger(m.value?.id) || typeof m.value.ask !== 'string') throw new Error('not understood'); if (c.asked >= AT_ONCE) throw new Error('too much at once'); void answer(c, m.value.id, m.value.ask, m.value.body); return;
    }
    const m = unplain(data), me = await key();
    if (c.promise) {
      const { commit, name, mine, n } = c.promise, phone: Hello = { s: m.s, e: m.e, n: m.n }; if (!linking || await promise(phone) !== commit) throw new Error('does not fit');
      c.line = await line('pc', { s: me, e: mine }, phone, (x) => say(c, x)); c.code = await digits(phone, { s: me.pub, e: mine.pub, n }); c.key = phone.s; c.name = name; c.promise = undefined; d.changed(); return;
    }
    if (m.v !== VERSION) { say(c, plain({ no: 'version' })); return end(c); }
    if (typeof m.commit === 'string') {
      if (!linking || fresh().length >= 2) { say(c, plain({ no: 'closed' })); return end(c); }
      const mine = await makeKey(), n = randomText(); c.promise = { commit: m.commit, name: (String(m.name ?? '').replace(/[^\p{L}\p{N} ().-]/gu, '').trim() || 'Phone').slice(0, 40), mine, n }; return say(c, plain({ s: me.pub, e: mine.pub, n }));
    }
    if (!list.some((p) => p.key === m.s)) { say(c, plain({ no: 'unknown' })); return end(c); }
    const mine = await makeKey(); c.line = await line('pc', { s: me, e: mine }, { s: m.s, e: m.e }, (x) => say(c, x)); c.key = m.s; say(c, plain({ s: me.pub, e: mine.pub }));
  }
  /** What is about the phone itself, and not about the games. */
  async function mine(c: Conn, what: string, b: any) {
    const p = list.find((x) => x.id === c.phone); if (!p) throw new Error('This phone was removed.'); if (what === 'here') { c.looked = b.on === true ? now() : 0; return null; }
    if (!sender) { await key(); sender = makeSender(); await keepAll(); }
    if (b.off === true) { delete p.sub; keepList(); d.changed(); } else if (b.sub) {
      const sub = subOf(b.sub), fresh = p.sub?.endpoint !== sub.endpoint; if (fresh && b.test === true && !await push(sender, sub, { title: 'Notifications are on', body: 'You hear from Brick Foreman when a question or finished work waits.', tag: 'on', go: 'waiting' }, d.get, d.wait)) throw new Error('The notification service did not accept this phone. Try again.');
      if (!list.includes(p)) throw new Error('This phone was removed.'); p.sub = sub; keepList(); d.changed();
    }
    return { key: senderOf(sender), on: !!p.sub };
  }
  // Each thing that waits is told once. What already waits when the app starts is not news.
  let told: Set<string> | null = null, soon: NodeJS.Timeout | null = null; const waiting = () => d.waiting?.() ?? [];
  async function tellNew() {
    soon = null; if (stopped) return; const all = waiting().filter((w) => !told!.has(w.key)); if (!all.length) return; for (const w of all) told!.add(w.key); if (!on || !d.may() || !sender) return;
    const to = list.filter((p) => p.sub && ![...conns.values()].some((c) => c.phone === p.id && now() - c.looked < LOOKING)); if (!to.length || await d.atPc?.()) return;
    for (const game of new Set(all.map((w) => w.game))) {
      const l = all.filter((w) => w.game === game), q = l.filter((w) => w.kind === 'question').length, r = l.length - q, cut = (s: string) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > 160 ? `${t.slice(0, 157)}...` : t; };
      const say: Say = l.length === 1 ? { title: l[0].name, body: cut(`${q ? 'A question' : 'Ready for review'}: ${l[0].text}`), tag: l[0].key, go: `go/${game}/${l[0].go}` } : { title: l[0].name, body: `${[q && `${q} ${q === 1 ? 'question' : 'questions'}`, r && `${r} finished ${r === 1 ? 'job' : 'jobs'}`].filter(Boolean).join(' and ')} waiting for you.`, tag: `game ${game}`, go: `go/${game}/waiting` };
      await Promise.all(to.map(async (p) => { const sub = p.sub!; if (!await push(sender!, sub, say, d.get, d.wait).catch(() => true) && p.sub === sub) { delete p.sub; keepList(); d.changed(); } }));
    }
  }
  const room = async () => { while (ws && ws.bufferedAmount > 2e6) await new Promise((r) => setTimeout(r, 30)); };
  async function answer(c: Conn, id: number, what: string, body: unknown) {
    const there = () => conns.get(c.id) === c; c.asked++;
    try {
      if (what !== 'here') c.looked = now(); const v = what === 'here' || what === 'push' ? await mine(c, what, body ?? {}) : await d.ask(what, body ?? {});
      if (v && typeof v === 'object' && Symbol.asyncIterator in v) { for await (const part of v as AsyncIterable<Uint8Array>) for (let i = 0; i < part.length; i += MOST) { if (!there()) return; await c.line!.send(piece(id, false, part.subarray(i, i + MOST))); await room(); } if (there()) await c.line!.send(piece(id, true, new Uint8Array())); }
      else { const text = words({ id, ok: v ?? null }); if (text.length <= MOST) { if (there()) await c.line!.send(text); } else { for (let i = 0; i < text.length; i += MOST) if (there()) await c.line!.send(piece(id, false, text.subarray(i, i + MOST))); if (there()) await c.line!.send(piece(id, true, new Uint8Array())); } } // long answers go in pieces too, and the phone knows what it asked for
    } catch (e: any) { if (there()) await c.line!.send(words({ id, error: String(e?.message ?? 'Something went wrong').slice(0, 500) })).catch(() => {}); } finally { c.asked--; }
  }

  const later = () => { if (again || !on || stopped) return; again = setTimeout(() => { again = null; connect(); }, Math.min(60_000, (d.wait ?? 2000) * 2 ** Math.min(6, fails++)) * (0.7 + Math.random() * 0.6)); again.unref(); };
  const drop = () => { const old = ws; ws = null; if (beat) clearInterval(beat); beat = null; conns.clear(); try { old?.close(); } catch { /* gone */ } };
  function connect() {
    if (again) { clearTimeout(again); again = null; } if (ws || stopped || !known) return; if (!on || !d.may()) return set('off', on ? 'Sign in under Sharing with others first.' : '');
    set('connecting'); let mine: WebSocket; try { mine = d.open(); } catch { set('lost', 'The connection could not be opened.'); return later(); } ws = mine; mine.binaryType = 'arraybuffer'; heard = now();
    mine.onopen = () => { if (ws !== mine) return; fails = 0; heard = now(); set('ready'); beat = setInterval(() => { if (now() - heard > 80_000) { drop(); set('lost', 'No connection to the internet or the sharing service.'); return later(); } mine.send('ping'); for (const c of [...conns.values()]) if (!c.phone && now() - c.since > LINK_FOR) end(c); }, 30_000); beat.unref(); };
    mine.onmessage = (e) => {
      if (ws !== mine) return; heard = now();
      if (typeof e.data === 'string') { if (e.data === 'pong') return; let m: any; try { m = JSON.parse(e.data); } catch { return; } if (Number.isInteger(m.joined)) conns.set(m.joined, { id: m.joined, line: null, todo: Promise.resolve(), asked: 0, looked: 0, since: now() }); if (Number.isInteger(m.left)) { conns.delete(m.left); d.changed(); } return; }
      const data = new Uint8Array(e.data as ArrayBuffer); if (data.length < 5) return; const c = conns.get(new DataView(data.buffer).getUint32(0)); if (c) c.todo = c.todo.then(() => conns.get(c.id) === c ? hear(c, data.subarray(4)) : undefined).catch(() => end(c)); // one thing that does not open ends the connection
    };
    mine.onclose = (e) => { if (ws !== mine) return; drop(); if (e.code === 4001) { on = false; save('phone-on', false); return set('elsewhere', 'Another PC with this account took over.'); } set('lost', 'No connection to the internet or the sharing service.'); later(); };
    mine.onerror = () => { /* closes too */ };
  }
  const api = {
    info: (): PhoneInfo => ({ may: d.may(), on, url: d.url(), state, error, linking: linking?.until ?? null, waiting: fresh().at(-1)?.name ?? null, phones: list.map(({ key: _, sub, ...p }) => ({ ...p, told: !!sub, here: [...conns.values()].some((c) => c.phone === p.id) })) }),
    /** The key comes from the desktop app, which keeps it locked by Windows. Without the old one, linked phones have to be linked again. */
    async restore(saved: string) { try { own = await loadKey(saved); sender = JSON.parse(saved).sender ?? null; } catch { if (!own && list.length) { list = []; keepList(); } } known = true; connect(); },
    /** The sign-in for sharing changed. */
    check() { if (!on || stopped) return; if (!d.may()) { drop(); set('off', 'Sign in under Sharing with others first.'); } else if (!ws) connect(); },
    switch(v: boolean) { if (v && !d.may()) throw new Error('Sign in under Sharing with others first.'); on = v; save('phone-on', v); fails = 0; if (v) connect(); else { shut(); if (again) clearTimeout(again); again = null; drop(); set('off'); } },
    link() { if (state !== 'ready') throw new Error('There is no connection yet. Try again in a moment.'); shut(); const late = setTimeout(() => { shut(); d.changed(); }, LINK_FOR); late.unref(); linking = { until: now() + LINK_FOR, tries: 0, late }; d.changed(); },
    cancel() { shut(); d.changed(); },
    /** The owner types what the phone shows. Typing it, and not pressing Yes, makes sure that somebody compared it. */
    async code(typed: string) {
      const say = String(typed).replace(/\D/g, ''); if (!linking) throw new Error('That took too long. Start again.'); if (say.length !== 6) throw new Error('Type the six digits that your phone shows.'); if (!fresh().length) throw new Error('No phone is waiting. Open the page on your phone and press "Link this phone" there.');
      const c = fresh().find((x) => x.code === say); if (!c) { if (++linking.tries >= TRIES) { shut(); d.changed(); throw new Error('That was not the code. Start again here and on your phone.'); } throw new Error('That is not the code your phone shows. Check it and try again.'); }
      const p: Kept = { id: randomText().slice(0, 12), name: c.name!, key: c.key!, added: now(), seen: now() }; list = [...list.filter((x) => x.key !== p.key), p]; keepList(); c.code = undefined; c.phone = p.id; clearTimeout(linking.late); linking = null; for (const x of [...conns.values()]) if (x.promise || x.code) end(x);
      await c.line!.send(words({ linked: true })); d.changed(); d.note('A phone was linked', `${p.name} can use Brick Foreman now. You can remove it under Settings > Phone.`);
    },
    remove(id: string) { if (!list.some((p) => p.id === id)) throw new Error('This phone is not in the list any more.'); list = list.filter((p) => p.id !== id); keepList(); for (const c of [...conns.values()]) if (c.phone === id || (!c.phone && !c.code && !c.promise)) end(c); d.changed(); },
    /** Something changed: is there anything new for the owner? It waits a little, because many things are answered at once on the PC. */
    look() { if (!told) { told = new Set(waiting().map((w) => w.key)); return; } if (soon || stopped || !list.some((p) => p.sub)) { if (!soon) for (const w of waiting()) told.add(w.key); return; } if (waiting().some((w) => !told!.has(w.key))) { soon = setTimeout(() => void tellNew().catch(() => {}), d.soon ?? SOON); soon.unref(); } },
    /** Something for every linked phone that is connected. */
    tell(v: object) { const data = words(v); if (data.length <= MOST) for (const c of conns.values()) if (c.phone && c.line) void c.line.send(data).catch(() => end(c)); },
    any: () => [...conns.values()].some((c) => c.phone),
    stop() { stopped = true; if (soon) clearTimeout(soon); shut(); if (again) clearTimeout(again); drop(); },
  };
  return api;
}
