// The locked line to the owner's phone, who gets one, and what it may do. The sharing service is a stand-in that can also cheat.
import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openDb } from '../server/db.ts';
import { phones, type Waiting } from '../server/phone.ts';
import { lock, makeSender, push, senderOf, subOf } from '../server/push.ts';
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
function setup(ask: any = async (what: string, body: any) => ({ what, body }), more: object = {}) {
  const root = mkdtempSync(join(tmpdir(), 'phone-')), db = openDb(join(root, 't.db')), notes: string[] = []; let pc: any = null, kept = '', may = true, n = 0; const ends = new Map<number, (m: any) => void>(), closed: number[] = [];
  class Socket { readyState = 1; bufferedAmount = 0; binaryType = ''; onopen: any; onmessage: any; onclose: any; constructor() { pc = this; setTimeout(() => this.onopen?.(), 1); } send(d: any) { if (typeof d === 'string') { if (d === 'ping') return; const id = JSON.parse(d).close; closed.push(id); ends.get(id)?.(null); return; } const u = new Uint8Array(d); ends.get(new DataView(u.buffer).getUint32(0))?.(u.slice(4)); } close() { this.readyState = 3; } }
  const p = phones({ db, url: () => 'https://x/brickforeman', may: () => may, open: () => new Socket() as any, ask, keep: (s) => { kept = s; }, changed: () => {}, note: (t) => notes.push(t), wait: 5, ...more });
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

test('a notification is locked the way the standard says, and goes only to real services', async () => {
  // The example in RFC 8291, section 5.
  assert.equal(lock('When I grow up, I want to be a watermelon', { endpoint: '', p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' }, { key: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', salt: 'DGv6ra1nlYgDCS1FRnbzlw' }).toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
  const k = createECDH('prime256v1').generateKeys().toString('base64url'), auth = randomBytes(16).toString('base64url'); for (const endpoint of ['https://web.push.apple.com/abc', 'https://fcm.googleapis.com/fcm/send/x:y', 'https://updates.push.services.mozilla.com/wpush/v2/x']) assert.equal(subOf({ endpoint, p256dh: k, auth }).endpoint, endpoint);
  for (const endpoint of ['http://web.push.apple.com/a', 'https://127.0.0.1/a', 'https://localhost/a', 'https://web.push.apple.com:8443/a', 'https://web.push.apple.com@evil.example/a', 'https://push.apple.com.evil.example/a', 'https://evilpush.apple.com.example/a', 'https://evilpush.apple.com/a', 'file:///c:/x', 'x', 5]) assert.throws(() => subOf({ endpoint, p256dh: k, auth }), undefined as any, String(endpoint)); assert.throws(() => subOf({ endpoint: 'https://web.push.apple.com/a', p256dh: 'AA', auth }), /usable/);
  const me = makeSender(), asked: any[] = [], answers = [500, 201], say = { title: 'a', body: 'b', tag: 'c', go: 'waiting' }, sub = { endpoint: 'https://web.push.apple.com/abc', p256dh: k, auth }, get: any = async (url: string, o: any) => { asked.push({ url, ...o }); return new Response(null, { status: answers.shift() ?? 410 }); };
  assert.equal(await push(me, sub, say, get, 1), true); assert.equal(asked.length, 2, 'asks again'); assert.equal(await push(me, sub, say, get, 1), false, 'gone'); assert.equal(asked[0].redirect, 'error'); await assert.rejects(push(me, sub, say, (async () => { throw new Error('offline'); }) as any, 1), /could not be reached/);
  const [, head, claims, proof, pub] = asked[0].headers.Authorization.match(/^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/), { aud, exp, sub: who } = JSON.parse(Buffer.from(claims, 'base64url').toString()); assert.equal(pub, senderOf(me)); assert.equal(aud, 'https://web.push.apple.com'); assert.ok(exp * 1000 - Date.now() < 86_400_000); assert.doesNotMatch(who, /@/, 'no address of the owner'); assert.ok(verify('sha256', Buffer.from(`${head}.${claims}`), { key: createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: me.x, y: me.y }, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(proof, 'base64url')));
});

test('the phone hears once of each question and finished job, and not while the owner is looking', async () => {
  const dh = createECDH('prime256v1'), p256dh = dh.generateKeys().toString('base64url'), auth = randomBytes(16), sub = { endpoint: 'https://web.push.apple.com/abc', p256dh, auth: auth.toString('base64url') }, sent: any[] = []; let list: Waiting[] = [{ key: 'question 1', game: 1, name: 'Boats', kind: 'question', text: 'Old?', go: 'waiting' }], front = false, status = 201, t = Date.now();
  const unlock = (b: Buffer) => { const pub = b.subarray(21, 86), h = (k: any, s: any, i: any, n: number) => Buffer.from(hkdfSync('sha256', k, s, i, n)), ikm = h(dh.computeSecret(pub), auth, Buffer.concat([Buffer.from('WebPush: info\0'), dh.getPublicKey(), pub]), 32), c = createDecipheriv('aes-128-gcm', h(ikm, b.subarray(0, 16), 'Content-Encoding: aes128gcm\0', 16), h(ikm, b.subarray(0, 16), 'Content-Encoding: nonce\0', 12)); c.setAuthTag(b.subarray(-16)); return JSON.parse(Buffer.concat([c.update(b.subarray(86, -16)), c.final()]).subarray(0, -1).toString()); };
  const x = setup(undefined, { waiting: () => list, atPc: async () => front, soon: 10, now: () => t, get: async (_: string, o: any) => { sent.push(unlock(Buffer.from(o.body))); return new Response(null, { status }); } }), quiet = () => new Promise((r) => setTimeout(r, 60)); try {
    x.p.look(); await x.ready(); x.p.link(); const m = await x.meet(); await until(() => x.p.info().waiting); await x.p.code(m.code); await m.l.open(await m.next()); let id = 0; const ask = async (what: string, body: object) => { await m.l.send(words({ id: ++id, ask: what, body })); return (read(await m.l.open(await m.next())) as any).value; };
    const q = (n: number, game = 1) => list.push({ key: `question ${n}`, game, name: game === 1 ? 'Boats' : 'Hills', kind: 'question', text: `Keep ${n}?`, go: 'waiting' }); q(2); x.p.look(); await quiet(); assert.equal(sent.length, 0, 'nobody asked for them');
    assert.match((await ask('push', { sub: { ...sub, endpoint: 'https://127.0.0.1/x' } })).error, /not supported/); assert.equal(x.p.info().phones[0].told, false); const on = (await ask('push', { sub, test: true })).ok; assert.deepEqual([on.on, on.key.length, sent.shift().title], [true, 87, 'Notifications are on']); assert.equal(x.p.info().phones[0].told, true); assert.doesNotMatch(JSON.stringify(x.p.info()), /apple/); assert.match(x.kept(), /"sender":/); assert.doesNotMatch(JSON.stringify(x.db.all('SELECT * FROM settings')), /"d":/);
    await ask('here', { on: true }); q(3); x.p.look(); await quiet(); assert.equal(sent.length, 0, 'the page is open'); await ask('here', { on: false }); q(4); x.p.look(); x.p.look(); await quiet(); assert.deepEqual(sent, [{ title: 'Boats', body: 'A question: Keep 4?', tag: 'question 4', go: 'go/1/waiting' }], 'only the new one'); x.p.look(); await quiet(); assert.equal(sent.length, 1, 'once');
    await ask('here', { on: true }); t += 60_000; sent.length = 0; q(5); q(6, 2); list.push({ key: 'review 9 0', game: 1, name: 'Boats', kind: 'review', text: 'The dock', go: 'review/12' }); x.p.look(); await quiet(); assert.deepEqual(sent.map((s) => [s.title, s.body, s.go]), [['Boats', '1 question and 1 finished job waiting for you.', 'go/1/waiting'], ['Hills', 'A question: Keep 6?', 'go/2/waiting']], 'a phone that fell asleep hears again');
    sent.length = 0; front = true; q(7); x.p.look(); await quiet(); front = false; q(8); x.p.look(); list = list.filter((w) => w.key !== 'question 8'); await quiet(); assert.equal(sent.length, 0, 'seen on the PC, or answered at once'); status = 410; q(10); x.p.look(); await quiet(); assert.equal(x.p.info().phones[0].told, false, 'an address that is gone is not used again');
    status = 201; await ask('push', { sub }); x.p.switch(false); sent.length = 0; q(11); x.p.look(); await quiet(); assert.equal(sent.length, 0, 'nothing when it is off');
  } finally { x.done(); }
});

test('the part of the phone page that runs while it is closed shows every notification, and opens only its own pages', async () => {
  const on: Record<string, (e: any) => void> = {}, shown: any[] = [], opened: string[] = []; let todo: Promise<unknown> = Promise.resolve(); const self = { addEventListener: (k: string, f: any) => { on[k] = f; }, registration: { showNotification: async (...a: any[]) => { shown.push(a); } }, clients: { matchAll: async () => [], openWindow: async (u: string) => { opened.push(u); } } };
  new Function('self', readFileSync(join(import.meta.dirname, '..', 'web', 'phone', 'public', 'sw.js'), 'utf8'))(self); const wait = (p: Promise<unknown>) => { todo = p; };
  on.push({ data: { json: () => ({ title: 'Boats', body: 'A question: Keep them?', tag: 'question 4', go: 'go/1/waiting' }) }, waitUntil: wait }); await todo; on.push({ data: null, waitUntil: wait }); await todo; assert.deepEqual(shown.map((s) => [s[0], s[1].body, s[1].tag]), [['Boats', 'A question: Keep them?', 'question 4'], ['Brick Foreman', 'Something waits for you.', 'waits']]);
  for (const go of ['go/1/review/12', 'https://evil.example', '//evil.example', undefined]) { on.notificationclick({ notification: { close() {}, data: { go } }, waitUntil: wait }); await todo; } assert.deepEqual(opened, ['./#go/1/review/12', './#waiting', './#waiting', './#waiting']);
});

test('usage and numbers come to the phone only to look at, and a slow Roblox does not hold it up', async () => {
  const root = mkdtempSync(join(tmpdir(), 'phonelook-')), db = openDb(join(root, 't.db')); db.run("INSERT INTO games(name, path, created) VALUES('Boats', 'x', 1)"); let answer: (v: any) => void = () => {}, asked = 0; const row = { name: 'Scripter', model: 'm-1', provider: 'claude', runs: 2, cost: 3, input: 10, output: 5, id: null }, credit: any = { how: 'beside', month: 100, keep: 20, left: 50, spent: 30, since: 1, again: 2, empty: false };
  const engine: any = { usage: () => ({ total: { cost: 3, input: 10, output: 5, runs: 2, unpriced: 0 }, agents: [row], games: [{ ...row, name: 'Boats' }], tasks: [] }), credit: () => credit }, ask = phoneApp({ db, engine, dataDir: root, patience: 20, model: (m) => `Name of ${m}`, plans: async () => ({ paid: false, list: [{ name: 'Claude', list: [{ name: 'This week', percent: 40, resets: null }], error: '' }] }), numbers: () => { asked++; return new Promise((ok) => { answer = ok; }); } }); try {
    const u = await ask('usage', { days: 7 }) as any; assert.deepEqual(u.credit, { left: 50, may: 80, spent: 30, since: 1, again: 2, empty: false }); assert.deepEqual(u.agents, [{ name: 'Scripter', model: 'Name of m-1', cost: 3, tokens: 15, runs: 2 }]); assert.equal(u.plans[0].list[0].percent, 40); credit.how = null; assert.equal((await ask('usage', { days: 'x' }) as any).credit, null);
    assert.deepEqual(await ask('numbers', { game: 1 }), { wait: true }); const p = ask('numbers', { game: 1 }); answer({ needs: null, numbers: { lines: [], fix: [{ id: 'a', title: 'b', why: 'c', ask: 'do it' }] } }); assert.deepEqual(await p, { wait: false, needs: null, numbers: { lines: [], fix: [{ id: 'a', title: 'b', why: 'c' }] } }); await assert.rejects(ask('numbers', { game: 9 }), /not there/); assert.equal(asked, 1); // asking again waits for the same answer
  } finally { db.close(); rmSync(root, { recursive: true, force: true }); }
});

test('the Roblox page comes to the phone without anything about the key, and only pictures it showed can be fetched', async () => {
  const root = mkdtempSync(join(tmpdir(), 'phoneshop-')), db = openDb(join(root, 't.db')); db.run("INSERT INTO games(name, path, created) VALUES('Boats', 'x', 1)"); const fetched: [number, string][] = [], icon = 'https://tr.rbxcdn.com/icon';
  const page: any = { linked: { universe: 5, place: 7 }, title: 'Boats', about: 'Sail!', icon, iconWait: false, images: [{ id: 'asset:1', url: 'https://tr.rbxcdn.com/one' }, { id: 'asset:2', url: null }], info: { by: 'Ada', players: 3, visits: 9, favorites: 1, updated: '' }, visibility: 'public', key: { state: 'ok', name: 'my secret key', missing: [] }, busy: '', problem: '', group: null, pushed: null, online: { saved: { at: 4, version: 6, live: false, more: 1 } }, unsent: false, animations: [{ name: 'Wave', state: 'new' }, { name: 'Sit', state: 'on' }], sounds: [] };
  const roblox = { page: async () => page, store: async () => { throw new Error('Roblox is busy'); }, picture: async (game: number, url: string) => { fetched.push([game, url]); return Buffer.from('picture'); }, plan: () => ({ plan: { at: 8, publish: true, restart: 'old', minutes: 5, every: 7, message: 'bye' }, last: null }) } as any, ask = phoneApp({ db, engine: {} as any, dataDir: root, roblox }); try {
    const p = await ask('roblox', { game: 1 }) as any; assert.equal(JSON.stringify(p).includes('secret'), false); assert.equal(JSON.stringify(p).includes('rbxcdn'), false); assert.equal(p.link, 'https://www.roblox.com/games/7'); assert.deepEqual(p.saved, { at: 4, version: 6, live: false }); assert.deepEqual(p.plan, { at: 8, publish: true, restart: 'old', every: 7 }); assert.deepEqual(p.todo, { animations: ['Wave'], sounds: [] }); assert.equal(p.images[1].shown, null);
    const got: Buffer[] = []; for await (const x of await ask('file', { path: p.icon })) got.push(x); assert.equal(Buffer.concat(got).toString(), 'picture'); assert.deepEqual(fetched, [[1, icon]]);
    for (const path of [`/onroblox/${'0'.repeat(24)}.png`, '/onroblox/https://example.com/x.png', `/onroblox/../${p.icon.slice(10)}`]) await assert.rejects(ask('file', { path })); assert.equal(fetched.length, 1);
    await assert.rejects(ask('store', { game: 1 }), /Roblox is busy/); await assert.rejects(ask('roblox', { game: 2 }), /not there/); for (const what of ['publish', 'push', 'save', 'sell', 'link']) await assert.rejects(ask(what, { game: 1 }), /only possible on your PC/);
  } finally { db.close(); rmSync(root, { recursive: true, force: true }); }
});
