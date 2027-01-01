// The locked line to the owner's phone, who gets one, and what it may do. The sharing service is a stand-in that can also cheat.
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openDb } from '../server/db.ts';
import { phones } from '../server/phone.ts';
import { onlyOnPc, phoneApp } from '../server/phoneapp.ts';
import { digits, keepKey, line, loadKey, makeKey, plain, promise, randomText, read, unplain, VERSION, words, type Hello, type Own } from '../server/tunnel.ts';

const until = async (f: () => unknown, why = 'never happened') => { for (let i = 0; i < 300; i++) { if (f()) return; await new Promise((r) => setTimeout(r, 10)); } assert.fail(why); };
const pair = async () => { const [ps, pe, cs, ce] = await Promise.all([makeKey(), makeKey(), makeKey(), makeKey()]), a: Uint8Array[] = [], b: Uint8Array[] = []; return { a, b, ps, pe, cs, ce, phone: await line('phone', { s: ps, e: pe }, { s: cs.pub, e: ce.pub }, (x) => a.push(x)), pc: await line('pc', { s: cs, e: ce }, { s: ps.pub, e: pe.pub }, (x) => b.push(x)) }; };

test('what goes over the line opens once, in order, unchanged, and only between the two', async () => {
  const x = await pair(); await Promise.all([x.phone.send(words({ n: 1 })), x.phone.send(words({ n: 2 })), x.pc.send(words('hi'))]);
  assert.deepEqual(read(await x.pc.open(x.a[0])), { kind: 'words', value: { n: 1 } }); await assert.rejects(x.pc.open(x.a[0]), 'not twice'); assert.deepEqual(read(await x.pc.open(x.a[1])), { kind: 'words', value: { n: 2 } });
  const bent = x.b[0].slice(); bent[3] ^= 1; await assert.rejects(x.phone.open(bent)); assert.equal((read(await x.phone.open(x.b[0])) as any).value, 'hi'); await assert.rejects(x.phone.open(x.a[0]), 'not its own words either'); assert.ok(!Buffer.from(x.a[0]).includes('"n"'));
  const y = await pair(); await y.phone.send(words({ n: 3 })); await y.phone.send(words({ n: 4 })); await assert.rejects(y.pc.open(y.a[1]), 'nothing may be left out');
  const other = await makeKey(), wrong: Uint8Array[] = [], fake = await line('phone', { s: other, e: y.pe }, { s: y.cs.pub, e: y.ce.pub }, (v) => wrong.push(v)); await fake.send(words('me')); await assert.rejects(y.pc.open(wrong[0]), 'the lasting key is needed');
  const again = await loadKey(await keepKey(await makeKey(true))); assert.equal(again.pub.length, 87); await assert.rejects(keepKey(await makeKey()), 'a phone key cannot be read');
});

/** The app's side with a service in between that passes things on, and phones that follow the real steps. */
function setup(ask: any = async (what: string, body: any) => ({ what, body })) {
  const root = mkdtempSync(join(tmpdir(), 'phone-')), db = openDb(join(root, 't.db')), notes: string[] = []; let pc: any = null, kept = '', may = true, n = 0; const ends = new Map<number, (m: any) => void>(), closed: number[] = [];
  class Socket { readyState = 1; bufferedAmount = 0; binaryType = ''; onopen: any; onmessage: any; onclose: any; constructor() { pc = this; setTimeout(() => this.onopen?.(), 1); } send(d: any) { if (typeof d === 'string') { if (d === 'ping') return; const id = JSON.parse(d).close; closed.push(id); ends.get(id)?.(null); return; } const u = new Uint8Array(d); ends.get(new DataView(u.buffer).getUint32(0))?.(u.slice(4)); } close() { this.readyState = 3; } }
  const p = phones({ db, url: () => 'https://x/brickforeman', may: () => may, open: () => new Socket() as any, ask, keep: (s) => { kept = s; }, changed: () => {}, note: (t) => notes.push(t), wait: 5 });
  const join2 = () => { const id = ++n, got: any[] = []; ends.set(id, (m) => got.push(m)); pc.onmessage({ data: JSON.stringify({ joined: id }) }); let at = 0; return { id, send: (d: Uint8Array) => { const o = new Uint8Array(4 + d.length); new DataView(o.buffer).setUint32(0, id); o.set(d, 4); pc.onmessage({ data: o.buffer }); }, next: async () => { await until(() => got.length > at); return got[at++]; }, got }; };
  /** First time: a phone asks to be linked. cheat: what somebody in between does to it. */
  async function meet(cheat?: { me?: Hello }) { const c = join2(), s = await makeKey(), e = await makeKey(), me = { s: s.pub, e: e.pub, n: randomText() }; c.send(plain({ v: VERSION, commit: await promise(me), name: 'iPhone <b>' })); const a = unplain(await c.next()); if (a.no) return { ...c, no: a.no as string, s, pcKey: '', code: '', l: null! }; c.send(plain(cheat?.me ?? me)); const l = await line('phone', { s, e }, a, c.send); return { ...c, no: '', s, pcKey: a.s as string, code: await digits(me, a), l }; }
  async function come(s: Own, pcKey: string, as = s.pub) { const c = join2(), e = await makeKey(); c.send(plain({ v: VERSION, s: as, e: e.pub })); const a = unplain(await c.next()); if (a.no) return { ...c, no: a.no as string, l: null! }; assert.equal(a.s, pcKey); return { ...c, no: '', l: await line('phone', { s, e }, a, c.send) }; }
  const ready = async () => { await p.restore(''); p.switch(true); await until(() => p.info().state === 'ready'); };
  return { p, db, notes, ready, meet, come, closed, kept: () => kept, pc: () => pc, set may(v: boolean) { may = v; }, done: () => { p.stop(); db.close(); rmSync(root, { recursive: true, force: true }); } };
}

test('a phone is linked with the code it shows, comes back by itself, and is gone when it is removed', async () => {
  const x = setup(); try {
    await x.p.restore(''); assert.equal(x.p.info().state, 'off', 'off until the owner turns it on'); assert.equal(x.pc(), null); await x.ready(); assert.equal((await x.meet()).no, 'closed', 'only while the owner links one'); x.p.link(); const m = await x.meet(); await until(() => x.p.info().waiting); assert.equal(x.p.info().waiting, 'iPhone b');
    await assert.rejects(x.p.code('12'), /six digits/); await assert.rejects(x.p.code(m.code === '000000' ? '000001' : '000000'), /not the code/); assert.equal(x.p.info().phones.length, 0); await x.p.code(`${m.code.slice(0, 3)} ${m.code.slice(3)}`);
    assert.deepEqual(read(await m.l.open(await m.next())), { kind: 'words', value: { linked: true } }); assert.equal(x.p.info().linking, null); assert.deepEqual(x.notes, ['A phone was linked']); assert.ok(!('key' in x.p.info().phones[0])); assert.equal((await x.meet()).no, 'closed');
    await m.l.send(words({ id: 1, ask: 'games', body: { a: 1 } })); assert.deepEqual((read(await m.l.open(await m.next())) as any).value, { id: 1, ok: { what: 'games', body: { a: 1 } } });
    const b = await x.come(m.s, m.pcKey); await b.l.send(words({ id: 2, ask: 'x' })); assert.equal((read(await b.l.open(await b.next())) as any).value.id, 2); x.p.tell({ changed: 2 }); assert.deepEqual((read(await b.l.open(await b.next())) as any).value, { changed: 2 }); assert.equal((await x.come(await makeKey(), m.pcKey)).no, 'unknown');
    const thief = await x.come(await makeKey(), m.pcKey, m.s.pub); await thief.l.send(words({ id: 1, ask: 'games' })); assert.equal(await thief.next(), null, 'knowing the public key is not enough'); assert.ok(x.p.info().phones[0].here);
    x.p.remove(x.p.info().phones[0].id); assert.equal(await b.next(), null, 'at once'); assert.equal((await x.come(m.s, m.pcKey)).no, 'unknown'); x.p.switch(false); assert.equal(x.pc().readyState, 3);
  } finally { x.done(); }
});

test('somebody in between, guessing, or talking too early gets nothing', async () => {
  const x = setup(); try {
    await x.ready(); x.p.link(); const s = await makeKey(), e = await makeKey(), other = await x.meet({ me: { s: s.pub, e: e.pub, n: randomText() } }); assert.equal(await other.next(), null, 'keys that were not promised'); assert.equal(x.p.info().waiting, null);
    const early = await x.meet(); await until(() => x.p.info().waiting); await early.l.send(words({ id: 1, ask: 'games' })); assert.equal(await early.next(), null, 'no asking before the code');
    const m = await x.meet(); await until(() => x.p.info().waiting); const wrong = m.code === '111111' ? '222222' : '111111'; await assert.rejects(x.p.code(wrong)); await assert.rejects(x.p.code(wrong)); await assert.rejects(x.p.code(wrong), /Start again/); assert.equal(await m.next(), null); await assert.rejects(x.p.code(m.code), /too long/); assert.equal(x.p.info().phones.length, 0);
    // With keys of their own on both sides, the two ends see different digits.
    const ph = { s: (await makeKey()).pub, e: (await makeKey()).pub, n: randomText() }, pc = { s: (await makeKey()).pub, e: (await makeKey()).pub, n: randomText() }, mid = { s: (await makeKey()).pub, e: (await makeKey()).pub, n: randomText() }; assert.notEqual(await digits(ph, mid), await digits(mid, pc)); assert.match(await digits(ph, pc), /^\d{6}$/);
    x.p.link(); const bad = await x.meet(); await until(() => x.p.info().waiting); await x.p.code(bad.code); await bad.next(); bad.send(new Uint8Array(60)); assert.equal(await bad.next(), null, 'what does not open ends the line');
    const junk = await x.meet(); assert.equal(junk.no, 'closed'); x.may = false; x.p.check(); assert.equal(x.p.info().state, 'off'); assert.throws(() => x.p.switch(true), /Sign in/);
  } finally { x.done(); }
});

test('the key and the linked phones outlive a restart, long answers and files arrive whole, and another PC takes over', async () => {
  const long = 'ü'.repeat(300_000), x = setup(async (what: string) => what === 'file' ? (async function* () { yield new Uint8Array(200_000).fill(7); yield new Uint8Array(5).fill(8); })() : what === 'bad' ? Promise.reject(new Error('No such thing')) : long); try {
    await x.ready(); x.p.link(); const m = await x.meet(); await until(() => x.p.info().waiting); await x.p.code(m.code); await m.next().then((d) => m.l.open(d));
    const whole = async (ask: string) => { await m.l.send(words({ id: 9, ask })); const parts: Uint8Array[] = []; for (;;) { const r = read(await m.l.open(await m.next())); if (r.kind === 'words') return r.value; parts.push(r.data); if (r.last) return Buffer.concat(parts); } };
    const file = await whole('file'); assert.deepEqual([file.length, file[0], file[200_004]], [200_005, 7, 8]); assert.equal((read(new Uint8Array(await whole('long'))) as any).value.ok, long); assert.deepEqual(await whole('bad'), { id: 9, error: 'No such thing' });
    assert.match(x.kept(), /"d":/); assert.doesNotMatch(JSON.stringify(x.db.all('SELECT * FROM settings')), /"d":/, 'the private key is not in the database'); const was = m.pcKey;
    const two = phones({ db: x.db, url: () => '', may: () => true, open: () => { throw new Error('offline'); }, ask: async () => null, keep: () => assert.fail('no new key'), changed: () => {}, note: () => {}, wait: 1e6 }); await two.restore(x.kept()); assert.equal(two.info().phones.length, 1); assert.equal(two.info().state, 'lost'); two.stop(); assert.equal((await loadKey(x.kept())).pub, was);
    const old = x.pc(); old.onclose({ code: 1006 }); await until(() => x.pc() !== old && x.p.info().state === 'ready', 'connects again'); x.pc().onclose({ code: 4001 }); assert.deepEqual([x.p.info().state, x.p.info().on], ['elsewhere', false]);
  } finally { x.done(); }
});

test('a phone can only do what is on its list', async () => {
  const root = mkdtempSync(join(tmpdir(), 'phoneapp-')), db = openDb(join(root, 't.db')), did: any[] = []; mkdirSync(join(root, 'shots')); mkdirSync(join(root, 'pasted', '1'), { recursive: true }); writeFileSync(join(root, 'shots', 'a.png'), 'pic'); writeFileSync(join(root, 'shots', 'notes.txt'), 'x'); writeFileSync(join(root, 'secret.png'), 'x');
  const card = (action: any) => db.run('INSERT INTO questions(game_id, question, options, action, created) VALUES(1,?,?,?,1)', 'Q', '[{"label":"Yes"}]', action && JSON.stringify(action)), engine: any = new Proxy({ pictureDir: (id: number) => join(root, 'pasted', String(id)) }, { get: (t: any, k: string) => t[k] ?? ((...a: any[]) => { did.push([k, ...a]); }) });
  const ask = phoneApp({ db, engine, dataDir: root }); try {
    for (const no of ['settings', 'publish', 'constructor', '__proto__', 'toString', 'admin', '']) await assert.rejects(ask(no, {}), /only possible on your PC/);
    const plainCard = card(null), notes = card({ notes: [], label: 'Change it' }), live = [card({ data: {}, label: 'Change it' }), card({ sell: [], label: 'Make them' }), card({ rules: {} }), card({ somethingNew: 1 })]; await ask('answer', { card: plainCard, text: 'Yes' }); await ask('answer', { card: notes, text: 'Change it' }); assert.equal(did.length, 2);
    for (const id of live) { await assert.rejects(ask('answer', { card: id, text: 'Change it' }), /only be answered on your PC/); await assert.rejects(ask('close', { card: id }), /on your PC/); } assert.equal(did.length, 2); assert.equal(onlyOnPc({ action: JSON.stringify({ read: 'Notes', label: 'x' }) }), false);
    const all = async (path: unknown) => { const l = []; for await (const c of await ask('file', { path }) as any) l.push(c); return Buffer.concat(l).toString(); }; assert.equal(await all('/shots/a.png'), 'pic');
    for (const bad of ['/shots/../secret.png', '/shots/..\\secret.png', '/shots/notes.txt', '/shots/%2e%2e/secret.png', 'C:/secret.png', '/pasted/1/../../secret.png', '/shots/.png', '/review/1/src/a.luau', '/api/settings', 5]) await assert.rejects(all(bad), (e: any) => !!e.message, String(bad));
    for (const [what, b] of [['chat', { game: 1, text: ' ' }], ['chat', { game: '1', text: 'x' }], ['chat', { game: 1, text: 'x'.repeat(20_001) }], ['write', { task: 1.5, text: 'x' }], ['stop', {}], ['decide', { review: 77, action: 'approve' }]] as const) await assert.rejects(ask(what, b), (e: any) => !!e.message, what); assert.equal(did.length, 2); await ask('chat', { game: 1, text: 'Hi' }); assert.deepEqual(did[2], ['chat', 1, 'Hi']);
  } finally { db.close(); rmSync(root, { recursive: true, force: true }); }
});
