// The whole sign-in: the app's side and the real sharing service, run on this PC by Cloudflare's own tool. GitHub and Discord are stand-ins.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { openModels } from '../server/models.ts';
import { shareAccount, type Way } from '../server/share.ts';
import { openDb } from '../server/db.ts';
import { openStyles } from '../server/styles.ts';
import { trends } from '../server/trends.ts';
import { uploads } from '../server/uploads.ts';
import { friendLines } from '../server/friends.ts';
import { phones } from '../server/phone.ts';
import { digits, line, makeKey, plain, promise, randomText, read, unplain, VERSION, words } from '../server/tunnel.ts';

const share = join(import.meta.dirname, '..', 'share'), wrangler = join(share, 'node_modules', 'wrangler', 'bin', 'wrangler.js'), skip = !existsSync(wrangler) && 'run npm install in share/ first';
const root = mkdtempSync(join(tmpdir(), 'share-')), env = { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' };
let at = '', out = '', worker: ReturnType<typeof spawn>, person = { id: 42 as unknown, name: 'Ada' }; const challenges = new Map<string, string>(), tokenCalls: any[] = []; /** How often the site turns the next calls away, for the code and for the name. */ const busy = { token: 0, who: 0 };
const sha = (s: string) => createHash('sha256').update(s).digest('base64url');
const charts = { asked: 0, fail: false, games: [] as { universeId: number; playerCount: number }[] };
/** GitHub and Discord in one: says yes to everybody, but checks what the service sends. */
const site = createServer(async (q, r) => {
  const u = new URL(q.url!, 'http://x'); let body = ''; for await (const c of q) body += c; const send = (o: object, code = 200) => { r.writeHead(code, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(o)); };
  if (/get-sorts$/.test(u.pathname)) { charts.asked++; return charts.fail ? send({}, 503) : send({ sorts: [{ contentType: 'Filters' }, { contentType: 'Games', games: charts.games }, { contentType: 'Games', games: [...charts.games.slice(0, 1), { universeId: 'x', playerCount: 5 }] }] }); }
  if (/access_token$|\/token$/.test(u.pathname) && busy.token > 0) { busy.token--; r.writeHead(429, { 'Content-Type': 'text/html' }); return r.end('<h1>Slow down</h1>'); } if (/\/user$|@me$/.test(u.pathname) && busy.who > 0) { busy.who--; return send({ message: 'You are being rate limited.' }, 429); }
  if (/access_token$|\/token$/.test(u.pathname)) { const f = Object.fromEntries(new URLSearchParams(body)); tokenCalls.push(f); return send(f.client_secret === 'shh' && sha(f.code_verifier) === challenges.get(f.code) ? { access_token: `for-${f.code}` } : { error: 'bad' }); }
  if (/\/user$|@me$/.test(u.pathname)) return q.headers.authorization?.startsWith('Bearer for-') && q.headers['user-agent'] ? send({ id: person.id, login: person.name, username: person.name.toLowerCase(), global_name: person.name, email: 'private@example.com' }) : send({}, 401);
  send({}, 404);
});
before(async () => {
  if (skip) return; await new Promise<void>((ok) => site.listen(0, '127.0.0.1', ok)); const s = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
  const free = createServer(); await new Promise<void>((ok) => free.listen(0, '127.0.0.1', ok)); const port = (free.address() as AddressInfo).port; await new Promise((ok) => free.close(ok));
  const run = ['--config', join(share, 'wrangler.jsonc')], keep = ['--persist-to', join(root, 'state')]; writeFileSync(join(root, 'vars'), `GITHUB_CLIENT_ID=gh\nGITHUB_CLIENT_SECRET=shh\nDISCORD_CLIENT_ID=dc\nDISCORD_CLIENT_SECRET=shh\nGITHUB_SITE=${s}\nGITHUB_API=${s}\nDISCORD_SITE=${s}\nROBLOX=${s}\nADMINS="github:7, discord:42"\nPHONES="discord:161 discord:162"\n`);
  execFileSync(process.execPath, [join(share, '..', 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--config', 'vite.phone.config.js', '--logLevel', 'error'], { cwd: join(share, '..'), stdio: 'pipe' });
  execFileSync(process.execPath, [wrangler, 'd1', 'migrations', 'apply', 'brick-foreman', '--local', ...run, ...keep], { env, stdio: 'pipe' });
  worker = spawn(process.execPath, [wrangler, 'dev', '--local', '--ip', '127.0.0.1', '--port', String(port), '--env-file', join(root, 'vars'), '--show-interactive-dev-session=false', ...run, ...keep], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  for (const p of [worker.stdout!, worker.stderr!]) p.on('data', (d) => { out += d; }); at = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 160; i++) { if (await fetch(`${at}/ways`).then((r) => r.ok, () => false)) return; await new Promise((ok) => setTimeout(ok, 250)); } throw new Error(`the service did not start\n${out}`);
}, { timeout: 60_000 });
after(async () => { site.close(); if (worker) { if (process.platform === 'win32') try { execFileSync('taskkill', ['/PID', String(worker.pid), '/T', '/F'], { stdio: 'pipe' }); } catch { /* gone */ } else worker.kill(); } await new Promise((ok) => setTimeout(ok, 300)); try { rmSync(root, { recursive: true, force: true }); } catch { /* still in use */ } });

/** What the owner's browser does with the page the app opens. */
async function browse(url: string, o: { code?: string; cookie?: string; state?: string } = {}) {
  const a = await fetch(url, { redirect: 'manual' }); assert.equal(a.status, 302, await a.text()); const to = new URL(a.headers.get('location')!), cookie = a.headers.get('set-cookie')!; assert.match(cookie, /^__Host-.*HttpOnly; Secure; SameSite=Lax/);
  const code = o.code ?? `c${challenges.size}`; challenges.set(code, to.searchParams.get('code_challenge')!); const back = new URL(to.searchParams.get('redirect_uri')!); back.searchParams.set('state', o.state ?? to.searchParams.get('state')!); if (code) back.searchParams.set('code', code); else back.searchParams.set('error', 'access_denied');
  const b = await fetch(back, { redirect: 'manual', headers: { Cookie: o.cookie ?? cookie.split(';')[0] } }); return { to, status: b.status, home: b.headers.get('location') ?? '', text: await b.text() };
}
const account = (saved: (string | null)[] = []) => shareAccount({ url: at, keep: (s) => saved.push(s), changed: () => {} });

test('signs in with GitHub and with Discord, stays signed in, and signs out', { skip, timeout: 60_000 }, async () => {
  for (const [way, admin] of [['github', false], ['discord', true]] as [Way, boolean][]) {
    const saved: (string | null)[] = [], a = account(saved); await a.check(); assert.deepEqual(a.info().ways, ['github', 'discord']); assert.equal(a.info().state, 'out');
    const url = await a.start(way); assert.equal(a.info().state, 'waiting'); const b = await browse(url); assert.equal(b.to.searchParams.get('scope'), way === 'discord' ? 'identify' : null); assert.match(b.home, /^http:\/\/127\.0\.0\.1:\d+\/signed-in\?/);
    assert.match(await (await fetch(b.home)).text(), /You are signed in/); assert.deepEqual(a.info(), { online: true, ready: true, ways: ['github', 'discord'], state: 'in', user: { name: 'Ada', handle: way === 'github' ? 'Ada' : 'ada', provider: way, account: `${way}:42`, admin, ...(admin && { phone: true }) }, error: '' });
    await assert.rejects(fetch(b.home), 'the door is closed again');
    const again = account(); await again.restore(saved.at(-1)!); assert.equal(again.info().state, 'in'); await again.signOut(); assert.equal(again.info().state, 'out');
    await a.check(); assert.equal(a.info().state, 'out', 'signed out on the service too'); assert.match(a.info().error, /signed out/); assert.equal(saved.at(-1), null);
  }
  assert.doesNotMatch(out, /private@example|for-c\d/);
});

test('a sign-in cannot be taken over, used twice, or sent elsewhere', { skip, timeout: 60_000 }, async () => {
  const a = account(), url = await a.start('github');
  assert.equal((await browse(url, { cookie: '' })).status, 400, 'another browser'); assert.equal((await browse(url, { state: 'x'.repeat(43) })).status, 400, 'another sign-in');
  const good = await browse(url), code = new URL(good.home).searchParams.get('code')!, trade = (verifier: string) => fetch(`${at}/token`, { method: 'POST', body: JSON.stringify({ code, verifier }) }).then((r) => r.status);
  assert.equal(await trade('y'.repeat(43)), 400, 'the code alone is not enough'); assert.match(await (await fetch(good.home)).text(), /Not signed in/, 'and it is used up'); assert.equal(a.info().state, 'out');
  const door = await a.start('github'), port = new URL(door).searchParams.get('port'); assert.equal((await fetch(`http://127.0.0.1:${port}/signed-in?code=${'z'.repeat(43)}&state=${'z'.repeat(43)}`)).status, 404); assert.equal(a.info().state, 'waiting'); a.cancel(); assert.equal(a.info().state, 'out');
  for (const bad of ['port=80', 'port=5000@evil.com', 'port=x']) assert.equal((await fetch(`${at}/signin/github?${bad}&challenge=${'a'.repeat(43)}&state=${'a'.repeat(43)}`, { redirect: 'manual' })).status, 400);
  for (const [path, code] of [['/me', 401], ['/signin/google', 404], ['/nothing', 404]] as const) assert.equal((await fetch(at + path)).status, code);
  assert.throws(() => shareAccount({ url: 'http://example.com', keep: () => {}, changed: () => {} }), /https/);
});

test('cancelling, a banned account and a strange answer are said plainly; no internet keeps the sign-in', { skip, timeout: 60_000 }, async () => {
  const a = account(); await (await fetch((await browse(await a.start('discord'), { code: '' })).home)).text(); assert.match(a.info().error, /cancelled/);
  person = { id: 'drop table', name: 'Bob' }; await (await fetch((await browse(await a.start('github'))).home)).text(); assert.match(a.info().error, /could not be used/);
  person = { id: 666, name: 'Bad' }; const saved: (string | null)[] = [], b = account(saved); await (await fetch((await browse(await b.start('github'))).home)).text(); assert.equal(b.info().state, 'in');
  const off = shareAccount({ url: 'http://127.0.0.1:9', keep: () => assert.fail('the pass is kept as it was'), changed: () => {} }); await off.restore(saved.at(-1)!); assert.equal(off.info().state, 'in');
  execFileSync(process.execPath, [wrangler, 'd1', 'execute', 'brick-foreman', '--local', '--command', "UPDATE users SET banned=1 WHERE provider_id='666'", '--config', join(share, 'wrangler.jsonc'), '--persist-to', join(root, 'state')], { env, stdio: 'pipe' });
  await b.check(); assert.equal(b.info().state, 'out'); await (await fetch((await browse(await b.start('github'))).home)).text(); assert.match(b.info().error, /may not share/);
});

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
function glb(uri: string) { let j = JSON.stringify({ asset: { version: '2.0' }, images: [{ uri }] }); j += ' '.repeat((4 - j.length % 4) % 4); const h = Buffer.alloc(20); h.write('glTF'); h.writeUInt32LE(2, 4); h.writeUInt32LE(20 + j.length, 8); h.writeUInt32LE(j.length, 12); h.writeUInt32LE(0x4e4f534a, 16); return Buffer.concat([h, Buffer.from(j)]); }
/** Somebody with the app: signed in, and with a crate and a style in the library. */
async function maker(way: Way, id: number, name: string) {
  person = { id, name }; const a = account(), lib = join(root, `${way}-${id}`), m = join(lib, 'models', 'crate'); await (await fetch((await browse(await a.start(way))).home)).text(); assert.equal(a.info().state, 'in');
  for (const d of ['files', 'pictures']) mkdirSync(join(m, d), { recursive: true }); writeFileSync(join(m, 'files', 'Crate.glb'), glb('Wood%20Color.png')); writeFileSync(join(m, 'files', 'Wood Color.png'), PNG); writeFileSync(join(m, 'files', 'private.txt'), 'mine'); writeFileSync(join(m, 'pictures', '01.png'), PNG);
  writeFileSync(join(m, 'source.vforge'), '{"format":"vertex-forge","version":1}'); writeFileSync(join(m, 'model.json'), JSON.stringify({ name: 'Crate', about: 'A crate for the Ölfass', how: 'From D:\\My Games\\Mine to here', tags: ['wooden box', 'storage'], file: 'Crate', key: 'k', game: 'Secret game', created: 5 }));
  const models = openModels(lib), styles = openStyles(lib), up = uploads({ ask: a.ask, user: () => a.info().user, models, styles, dir: join(lib, 'theirs'), changed: () => {} }); if (!styles.list().length) styles.save(null, { name: 'Low poly', guide: 'Few faces' }); return { a, up, m };
}
const send = async (x: Awaited<ReturnType<typeof maker>>, item: string) => { await (await x.up.share(item)).done; const l = await x.up.list(); assert.equal(l.sending?.error ?? '', ''); return l.mine[0]; };

test('something shared is seen by an admin only, who approves it or denies it with a reason the maker can read', { skip, timeout: 60_000 }, async () => {
  const bob = await maker('github', 100, 'Bob'), eve = await maker('github', 101, 'Eve'), admin = await maker('discord', 42, 'Ada');
  const parcel = bob.up.parcel('model-crate'); assert.deepEqual(parcel.files.map((f) => f.label), ['The model', 'Texture Wood Color.png', 'Editable Vertex Forge file', 'Picture 1']); assert.deepEqual(parcel.personal, ['D:\\My Games\\Mine']);
  // The picture its owner chose goes first, which is the one on its card.
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200)]), lib = openModels(join(bob.m, '..', '..')); writeFileSync(join(bob.m, 'pictures', '02.jpg'), jpg); assert.deepEqual(lib.get('crate').pictures, ['01.png', '02.jpg']);
  assert.throws(() => lib.cover('crate', '../model.json'), /no longer there/); lib.cover('crate', '02.jpg'); assert.deepEqual(lib.change('crate', { name: 'Crate', about: 'A crate' }).pictures, ['02.jpg', '01.png'], 'also after an edit');
  const chosen = await send(bob, 'model-crate'); assert.deepEqual(chosen.files.filter((f) => /^picture/.test(f.name)).map((f) => f.name), ['picture-1.jpg', 'picture-2.png']); await bob.up.takeBack(chosen.id); rmSync(join(bob.m, 'pictures', '02.jpg'));
  const mine = await send(bob, 'model-crate'); assert.equal(mine.status, 'pending'); assert.doesNotMatch(JSON.stringify(mine), /private\.txt|Secret game/);
  await assert.rejects(bob.up.share('model-crate'), /already shared/);
  // One of several: whoever sends them hears what went wrong, and the next one can go.
  const late = await bob.up.share('style-low-poly', undefined, true); await assert.rejects(bob.up.share('style-low-poly'), /being shared already/); assert.equal(await late.done, ''); await bob.up.takeBack((await bob.up.list()).mine.find((x) => x.kind === 'style')!.id);
  assert.match(await (await bob.up.share('style-low-poly', { id: 999999, name: 'Nobody' }, true)).done, /./); assert.equal((await bob.up.list()).sending, null); assert.deepEqual((await eve.up.list()).waiting, []); assert.equal((await eve.a.ask('/shares/waiting')).status, 403);
  for (const [path, o] of [[`/shares/${mine.id}/files/model.glb`, {}], [`/shares/${mine.id}`, { method: 'DELETE' }], [`/shares/${mine.id}/done`, { method: 'POST' }]] as [string, RequestInit][]) assert.equal((await eve.a.ask(path, o)).status, 404);
  assert.equal((await fetch(`${at}/shares/${mine.id}/files/model.glb`)).status, 401); for (const x of [bob, eve]) assert.equal((await x.a.ask(`/shares/${mine.id}/verdict`, { method: 'POST', body: '{"verdict":"approve"}' })).status, 403);
  assert.equal((await bob.a.ask(`/shares/${mine.id}/files/model.glb`, { method: 'PUT', body: new Uint8Array(PNG) })).status, 404, 'nothing can be swapped once it waits');
  const w = (await admin.up.list()).waiting; assert.deepEqual(w.map((x) => [x.id, x.by, x.guide]), [[mine.id, 'Bob', 'From D:\\My Games\\Mine to here']]);
  assert.deepEqual(readFileSync(await admin.up.file(mine.id, 'Wood Color.png')), PNG, 'under the name the model asks for'); assert.match(readFileSync(await admin.up.source(mine.id), 'utf8'), /vertex-forge/); await assert.rejects(admin.up.file(mine.id, 'source.vforge'));
  await assert.rejects(admin.up.decide(mine.id, 'deny', ' '), /Say why/); assert.equal((await admin.a.ask(`/shares/${mine.id}/verdict`, { method: 'POST', body: '{"verdict":"deny","note":""}' })).status, 400);
  await admin.up.decide(mine.id, 'deny', 'The lid is missing.\nAdd it.'); const no = (await bob.up.list()).mine[0]; assert.deepEqual([no.status, no.note], ['denied', 'The lid is missing.\nAdd it.']); assert.equal((await bob.a.ask(`/shares/${mine.id}/files/model.glb`)).status, 404, 'its files are gone'); assert.deepEqual((await admin.up.list()).waiting, []);
  const second = await send(bob, 'model-crate'); await admin.up.list(); await admin.up.decide(second.id, 'approve', ''); const yes = (await bob.up.list()).mine; assert.deepEqual(yes.map((x) => x.status).sort(), ['approved', 'denied']); assert.equal((await bob.a.ask(`/shares/${second.id}/files/model.glb`)).status, 200, 'moved to the approved ones');
  assert.equal((await admin.a.ask(`/shares/${second.id}/verdict`, { method: 'POST', body: '{"verdict":"approve"}' })).status, 409); assert.equal((await eve.a.ask('/shares/approved')).status, 403); assert.deepEqual((await eve.up.list()).approved, []);
  assert.deepEqual((await admin.up.list()).approved.map((x) => [x.id, x.by]), [[second.id, 'Bob']]); await assert.rejects(admin.up.decide(second.id, 'deny', ''), /Say why/); await admin.up.decide(second.id, 'deny', 'It is a copy.'); const down = (await bob.up.list()).mine.find((x) => x.id === second.id)!;
  assert.deepEqual([down.status, down.note], ['removed', 'It is a copy.']); assert.deepEqual((await admin.up.list()).approved, []); assert.equal((await admin.a.ask(`/shares/${second.id}/files/model.glb`)).status, 404, 'taken down');
  const third = await send(bob, 'model-crate'); assert.equal((await bob.a.ask(`/shares/${third.id}/files/model.glb`)).status, 200); await bob.up.takeBack(third.id); assert.equal((await bob.a.ask(`/shares/${third.id}/files/model.glb`)).status, 404);
  const style = await send(eve, 'style-low-poly'); assert.deepEqual([style.kind, style.guide, style.roles], ['style', 'Few faces', ['modeler']]);
});

test('what is approved can be found, looked at and kept by everybody, without an account', { skip, timeout: 60_000 }, async () => {
  const cat = await maker('github', 120, 'Cat'), admin = await maker('discord', 42, 'Ada'), lib = join(root, 'nobody'), models = openModels(lib), styles = openStyles(lib), none = shareAccount({ url: at, keep: () => {}, changed: () => {} }), any = uploads({ ask: none.ask, user: () => null, models, styles, dir: join(lib, 'theirs'), changed: () => {} });
  const m = await send(cat, 'model-crate'), s = await send(cat, 'style-low-poly'); assert.ok(!(await any.everyone('', '', '')).items.some((x) => x.id === m.id), 'not before an admin looked'); assert.equal((await fetch(`${at}/shares/${m.id}/files/model.glb`)).status, 401);
  await admin.up.list(); await admin.up.decide(m.id, 'approve', ''); await admin.up.decide(s.id, 'approve', ''); const mine = async (find: string, kind = '') => (await any.everyone(find, kind, '')).items.map((x) => x.id);
  assert.deepEqual(await mine('CAT'), [s.id, m.id], 'newest first, also by maker'); assert.deepEqual(await mine('cat', 'model'), [m.id]); assert.deepEqual(await mine('Storage  crate BOX'), [m.id], 'by its tags, words in any order'); assert.deepEqual(await mine('Ölfass crate'), [m.id], 'with letters SQLite does not change'); assert.deepEqual(await mine('storage sofa'), []); assert.deepEqual(await mine("%' OR 1=1"), []); const got = (await any.everyone('crate', '', '')).items.find((x) => x.id === m.id)!; assert.deepEqual([got.by, got.note, got.ref, got.saved], ['Cat', '', undefined, undefined]);
  const kept = await any.keep(m.id); assert.equal(kept, 'model-crate'); const c = models.get('crate'); assert.deepEqual([c.name, c.by, c.share, c.game, c.pictures.length, c.how, c.tags], ['Crate', 'Cat (GitHub)', m.id, '', 1, 'From D:\\My Games\\Mine to here', ['wooden box', 'storage']]); assert.deepEqual(readFileSync(join(lib, 'models', 'crate', 'files', 'Wood Color.png')), PNG); assert.ok(existsSync(join(lib, 'models', 'crate', 'source.vforge')));
  assert.equal(await any.keep(m.id), kept, 'not twice'); assert.equal((await any.everyone('crate', '', '')).items.find((x) => x.id === m.id)!.saved, kept); assert.equal(await any.keep(s.id), 'style-low-poly'); assert.deepEqual([styles.get('low-poly').by, styles.get('low-poly').guide.trim()], ['Cat (GitHub)', 'Few faces']);
  // A name out of the internet never decides where something is written.
  const evil = models.add({ name: '../../x', about: '', how: '', file: '..\\..\\con', by: 'E', share: 'e' }, { glb: join(cat.m, 'files', 'Crate.glb'), textures: [], sources: [], pictures: [] }); assert.doesNotMatch(evil.id + evil.file, /[.\\/]/); assert.throws(() => models.add({ name: 'y', about: '', how: '', file: 'y', by: 'E', share: 'f' }, { glb: join(cat.m, 'files', 'Crate.glb'), textures: [{ as: '../y.png', path: join(cat.m, 'files', 'Wood Color.png') }], sources: [], pictures: [] }), /cannot be kept/);
  // Reported by somebody with an account, looked at by an admin.
  await assert.rejects(any.report(m.id, 'Mine'), /[Ss]ign in/); const eve = await maker('github', 101, 'Eve'); await eve.up.everyone('', '', ''); await assert.rejects(eve.up.report(m.id, ' '), /what is wrong/); await eve.up.report(m.id, 'It is mine'); await eve.up.report(m.id, 'It is my crate'); assert.equal((await eve.a.ask('/shares/reported')).status, 403);
  const r = (await admin.up.list()).reported; assert.deepEqual(r.map((x) => [x.id, x.reports]), [[m.id, [{ note: 'It is my crate', by: 'Eve' }]]]); await admin.up.decide(m.id, 'keep', ''); assert.deepEqual((await admin.up.list()).reported, []); assert.ok((await mine('cat')).includes(m.id));
  await eve.up.report(m.id, 'Still mine'); await admin.up.list(); await admin.up.decide(m.id, 'deny', 'A copy'); assert.deepEqual(await mine('cat'), [s.id]); assert.equal(models.get('crate').name, 'Crate', 'a copy stays'); assert.deepEqual((await admin.up.list()).reported, []);
  // Page by page, with nothing twice.
  const rows = Array.from({ length: 60 }, (_, i) => `('${String(i).padStart(24, 'a')}',(SELECT id FROM users WHERE provider_id='120'),'p${i}','style','Paged ${i}','','x','{}','[]',0,1,'approved',${1000 + (i >> 2)})`).join(','); execFileSync(process.execPath, [wrangler, 'd1', 'execute', 'brick-foreman', '--local', '--command', `INSERT INTO shares(id,user_id,ref,kind,name,about,guide,extra,files,bytes,created,status,decided) VALUES ${rows}`, '--config', join(share, 'wrangler.jsonc'), '--persist-to', join(root, 'state')], { env, stdio: 'pipe' });
  const one = await any.everyone('paged', '', ''), two = await any.everyone('paged', '', one.next!); assert.equal(one.items.length, 48); assert.equal(two.next, null); assert.equal(new Set([...one.items, ...two.items].map((x) => x.id)).size, 60);
});

test('something for a friend reaches only them, by their username, and either side can end it', { skip, timeout: 60_000 }, async () => {
  const flo = await maker('github', 130, 'Flo'), gus = await maker('discord', 131, 'Gus'), hal = await maker('github', 132, 'Hal'), admin = await maker('discord', 42, 'Ada'), sent = async () => (await flo.up.list()).mine.filter((x) => x.direct);
  assert.deepEqual(await flo.up.people('flo'), [], 'not yourself'); assert.deepEqual(await flo.up.people('gu'), [], 'only the whole name'); const [g] = await flo.up.people('@GUS'); assert.deepEqual([g.name, g.handle, g.way], ['Gus', 'gus', 'discord']); assert.equal((await fetch(`${at}/people?name=gus`)).status, 401);
  await (await flo.up.share('model-crate', g)).done; const [x] = await sent(); assert.deepEqual([x.status, x.to!.map((p) => p.name)], ['direct', ['Gus']]); assert.equal((await gus.up.list()).withMe[0].by, 'Flo'); for (const o of [hal, admin]) { const l = await o.up.list(); assert.ok(![...l.withMe, ...l.waiting, ...l.approved, ...l.reported].some((i) => i.id === x.id)); assert.equal((await o.a.ask(`/shares/${x.id}/files/model.glb`)).status, 404); }
  assert.ok(!(await flo.up.everyone('', '', '')).items.some((i) => i.id === x.id)); assert.equal((await admin.a.ask(`/shares/${x.id}/verdict`, { method: 'POST', body: '{"verdict":"approve"}' })).status, 409); assert.equal((await fetch(`${at}/shares/${x.id}/files/model.glb`)).status, 401);
  assert.equal(await gus.up.keep(x.id), 'model-crate-2', 'next to the one they have'); assert.equal((await gus.up.list()).withMe[0].saved, 'model-crate-2');
  // One more friend, without sending it again; and it can be public as well.
  const [h] = await flo.up.people('hal'); await (await flo.up.share('model-crate', h)).done; assert.deepEqual((await sent()).map((i) => [i.id, i.to!.length]), [[x.id, 2]]); const pub = await (await flo.up.share('model-crate')).done.then(() => flo.up.list()); assert.equal(pub.mine.filter((i) => i.status === 'pending').length, 1);
  await flo.up.stop(x.id, h.id); assert.deepEqual((await hal.up.list()).withMe, []); assert.equal((await hal.a.ask(`/shares/${x.id}/files/model.glb`)).status, 404); assert.equal((await hal.a.ask(`/shares/${x.id}/people`, { method: 'POST', body: JSON.stringify({ person: h.id }) })).status, 404, 'only the maker gives it away');
  // An admin sees it only after a report.
  await gus.up.report(x.id, 'Rude'); assert.deepEqual((await admin.up.list()).reported.map((i) => i.id), [x.id]); assert.equal((await admin.a.ask(`/shares/${x.id}/files/model.glb`)).status, 200); await admin.up.decide(x.id, 'deny', 'Not nice'); const [down] = await sent(); assert.deepEqual([down.status, down.note], ['removed', 'Not nice']); assert.deepEqual((await gus.up.list()).withMe, []);
  // Blocked: what is there goes, nothing new comes, and the maker only sees that nobody is found.
  await (await flo.up.share('style-low-poly', g)).done; const two = (await gus.up.list()).withMe[0]; await gus.up.letGo(two.id, true); const l = await gus.up.list(); assert.deepEqual([l.withMe, l.blocked.map((p) => p.name)], [[], ['Flo']]); assert.deepEqual((await sent()).filter((i) => i.status === 'direct'), []); assert.deepEqual(await flo.up.people('gus'), []); await (await flo.up.share('style-low-poly', g)).done; assert.match((await flo.up.list()).sending!.error, /not here any more/);
  await gus.up.unblock(l.blocked[0].id); assert.equal((await flo.up.people('gus')).length, 1); await (await flo.up.share('style-low-poly', g)).done; const three = (await gus.up.list()).withMe[0]; await gus.up.letGo(three.id, false); assert.deepEqual([(await gus.up.list()).withMe, (await sent()).filter((i) => i.status === 'direct')], [[], []]);
  // A name that somebody gave up belongs to the next one alone.
  await maker('github', 133, 'Hal'); assert.equal((await flo.up.people('hal')).length, 1);
});

test('files that are not what they say, or too much of them, are refused', { skip, timeout: 60_000 }, async () => {
  const x = await maker('github', 102, 'Mallory'), hash = (b: Buffer) => createHash('sha256').update(b).digest('hex'), post = (path: string, b: object) => x.a.ask(path, { method: 'POST', body: JSON.stringify(b) });
  const f = (name: string, b: Buffer, o = {}) => ({ name, size: b.length, sha256: hash(b), ...o }), V = Buffer.from('{"format":"vertex-forge"}'), G = glb('a.png'), base = { kind: 'model', ref: 'r', name: 'N', about: '', guide: '', file: 'N' };
  for (const [files, why] of [[[f('model.glb', G)], /editable/], [[f('model.glb', G), f('source.exe', V)], /cannot be shared/], [[f('model.glb', G), f('../source.vforge', V)], /cannot be shared/], [[f('model.glb', G), f('source.vforge', V, { size: 61 * 1024 * 1024 })], /At most 60 MB/], [[f('model.glb', G), f('source.vforge', V), f('texture-1.png', PNG, { as: '../x.png' })], /name/], [[f('model.glb', G), f('source.vforge', V), f('texture-1.png', PNG, { as: 'picture-1.png' })], /same name/]] as [object[], RegExp][]) { const r = await post('/shares', { ...base, files }); assert.equal(r.status, 400); assert.match(((await r.json()) as any).error, why); }
  const web = glb('https://example.com/track.png'), start = async (g: Buffer, v = V, ref = 'r') => ((await (await post('/shares', { ...base, ref, files: [f('model.glb', g), f('source.vforge', v)] })).json()) as { id: string }).id, put = (id: string, name: string, b: Buffer) => x.a.ask(`/shares/${id}/files/${name}`, { method: 'PUT', body: new Uint8Array(b) }).then((r) => r.status);
  let id = await start(web); assert.equal(await put(id, 'model.glb', web), 400, 'it would load something from a website'); const other = Buffer.from(G); other[other.length - 1] ^= 1; id = await start(G); assert.equal(await put(id, 'model.glb', other), 400, 'another file than announced'); assert.equal((await post(`/shares/${id}/done`, {})).status, 400, 'not complete');
  assert.equal(await put(id, 'model.glb', G), 200); assert.equal(await put(id, 'source.vforge', V), 200); assert.equal((await post(`/shares/${id}/done`, {})).status, 200); const zip = Buffer.from('PK not a project'); id = await start(G, zip, 'z'); assert.equal(await put(id, 'source.vforge', zip), 400);
  for (const n of [1, 2, 3]) assert.ok(await start(G, V, `n${n}`)); const many = await post('/shares', { ...base, ref: 'n9', files: [f('model.glb', G), f('source.vforge', V)] }); assert.equal(many.status, 429); assert.match(((await many.json()) as any).error, /waiting for approval/);
  // An admin has no such limits, neither for everyone nor for friends; the size of a file still counts.
  const ada = await maker('discord', 42, 'Ada'), ask = (path: string, o: object) => ada.a.ask(path, { method: 'POST', body: JSON.stringify(o) }), two = [f('model.glb', G), f('source.vforge', V)];
  for (let n = 0; n < 22; n++) assert.equal((await ask('/shares', { ...base, ref: `a${n}`, files: two })).status, 200, `number ${n + 1}`); assert.equal((await ask('/shares', { ...base, ref: 'big', files: [two[0], { ...two[1], size: 61 * 1024 * 1024 }] })).status, 400);
  const sql = (c: string) => execFileSync(process.execPath, [wrangler, 'd1', 'execute', 'brick-foreman', '--local', '--command', c, '--config', join(share, 'wrangler.jsonc'), '--persist-to', join(root, 'state')], { env, stdio: 'pipe' }), gift = (c: string) => c.repeat(24), made = (c: string, by: string) => `INSERT INTO shares(id,user_id,ref,kind,name,about,guide,extra,files,bytes,created,status,direct) SELECT '${gift(c)}',id,'gift','style','G','','x','{}','[]',0,1,'direct',1 FROM users WHERE ${by}; INSERT INTO sent(share_id,user_id,created) SELECT '${gift(c)}',id,1 FROM users WHERE provider_id LIKE 'many%'`;
  sql(`INSERT INTO users(provider,provider_id,name,created) VALUES ${Array.from({ length: 20 }, (_, i) => `('github','many${i}','Many',1)`).join(',')}; ${made('a', "provider='discord' AND provider_id='42'")}; ${made('b', "provider='github' AND provider_id='102'")}`);
  await maker('github', 134, 'Ivy'); const [ivy] = await ada.up.people('ivy'), over = await post(`/shares/${gift('b')}/people`, { person: ivy.id }); assert.equal(over.status, 429); assert.match(((await over.json()) as any).error, /20 people/); assert.equal((await ask(`/shares/${gift('a')}/people`, { person: ivy.id })).status, 200);
  writeFileSync(join(x.m, 'files', 'Crate.glb'), glb('https://example.com/track.png')); assert.throws(() => x.up.parcel('model-crate'), /not next to it/);
});

test('player counts are noted every hour, kept for graphs, and the app adds what it saw itself', { skip, timeout: 60_000 }, async () => {
  const H = 3_600_000, now = Math.floor(Date.now() / H), run = async (hour: number, players: Record<number, number>) => { charts.games = Object.entries(players).map(([id, n]) => ({ universeId: Number(id), playerCount: n })); return (await fetch(`${at}/cdn-cgi/handler/scheduled?cron=7+*+*+*+*&time=${hour * H + 420_000}`)).status; }, get = async (path: string) => { const r = await fetch(at + path); return { status: r.status, v: await r.json() as any }; };
  await run(now - 800, { 1: 5 }); await run(now - 24, { 1: 100, 2: 50 }); await run(now - 5, { 1: 110 }); await run(now - 4, { 1: 120, 2: 70 }); await run(now, { 1: 200, 2: 80 });
  const n = charts.asked; await run(now, { 1: 999 }); assert.equal(charts.asked, n, 'an hour that is there is not asked for again'); charts.fail = true; await run(now - 2, { 1: 1 }); charts.fail = false;
  assert.deepEqual((await get('/trends/history?ids=1,2,3&hours=48&step=1')).v, { since: now - 800, hours: [now - 24, now - 5, now - 4, now], players: { 1: [100, 110, 120, 200], 2: [50, null, 70, 80], 3: [null, null, null, null] } });
  assert.ok((await get('/trends/history?ids=1&hours=168&step=24')).v.hours.length < 4, 'one of each step'); assert.deepEqual((await get('/trends/day')).v, { hour: now - 24, players: { 1: 100, 2: 50 } });
  for (const bad of ["ids=1&hours=9999&step=1", "ids=1'&hours=5", 'ids=&hours=5', 'ids=1&hours=0', 'ids=1&step=x', `ids=${Array.from({ length: 101 }, (_, i) => i + 1)}`]) assert.equal((await get(`/trends/history?${bad}`)).status, 400, bad); assert.equal((await get('/trends/other')).status, 404);
  const old = now - 900 - ((now - 900) % 24) + 18; await run(old, { 1: 7 }); await run(old + 1, { 1: 8 }); await run(now + 1, { 1: 300 }); const long = (await get('/trends/history?ids=1&hours=1200&step=6')).v; assert.ok(long.players[1].includes(7) && !long.players[1].includes(8), 'one a day of the old ones');
  const db = openDb(join(root, 'trends.db')), here = trends(db, at), alone = trends(db, 'http://127.0.0.1:9'); db.run('INSERT INTO trend_snaps(created, players) VALUES(?,?)', (now - 3) * H + 5, '{"1":130}'); db.run('INSERT INTO trend_snaps(created, players) VALUES(?,?)', (now - 4) * H + 5, '{"1":1}');
  const both = await here.history([1, 2], 12, 1); assert.deepEqual([both.online, both.players[1].slice(0, 4), both.players[2].slice(0, 4)], [true, [110, 120, 130, 200], [null, 70, null, 80]]); const own = await alone.history([1], 12, 1); assert.deepEqual([own.online, own.players[1]], [false, [1, 130]]); assert.throws(() => here.history([], 5, 1)); db.close();
});

test('a short hiccup of the sharing service is not noticed when looking, and an answer is never sent twice', async () => {
  let bad = 2; const asked: string[] = [], ask = (async (path: string, o: RequestInit = {}) => { asked.push(`${o.method ?? 'GET'} ${path}`); if (bad > 0) { bad--; return new Response('{"error":"Something went wrong"}', { status: 500 }); } return new Response(JSON.stringify({ items: path === '/shares/waiting' ? [{ id: 'a', files: [] }] : [] })); }) as any;
  const dir = mkdtempSync(join(tmpdir(), 'rgm-hiccup-')), up = uploads({ ask, user: () => ({ name: 'Ada', admin: true }) as any, models: { list: () => [] } as any, styles: { list: () => [] } as any, dir: join(dir, 'theirs'), changed: () => {} });
  try { assert.equal((await up.list()).waiting.length, 1); asked.length = 0; bad = 1; await assert.rejects(up.decide('a', 'approve', ''), /had a problem/); assert.deepEqual(asked, ['POST /shares/a/verdict']); bad = 99; await assert.rejects(up.list(), /had a problem/); } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the phone page lets in only the signed-in owner, and passes on what it cannot read', { skip, timeout: 90_000 }, async () => {
  person = { id: 42, name: 'Ada' }; const P = `${at}/brickforeman`, WS = P.replace('http', 'ws'), opens = (url: string, headers: Record<string, string>) => new Promise<WebSocket | null>((ok) => { const w = new WebSocket(url, { headers } as any); w.binaryType = 'arraybuffer'; w.onopen = () => ok(w); w.onerror = () => ok(null); });
  const home = await fetch(`${P}/`), rules = home.headers.get('content-security-policy')!; assert.equal(home.status, 200); assert.match(await home.text(), /<div id="root">/); for (const r of [/default-src 'none'/, /script-src 'self';/, /frame-ancestors 'none'/, /base-uri 'none'/]) assert.match(rules, r); assert.equal(home.headers.get('x-frame-options'), 'DENY'); assert.equal((await fetch(`${P}/nothing.js`)).status, 404); const worker = await fetch(`${P}/sw.js`); assert.match(worker.headers.get('content-type')!, /javascript/); assert.equal(worker.headers.get('cache-control'), 'no-cache');
  const signIn = async (way: string) => { const a = await fetch(`${at}/signin/${way}?phone&port=9999&state=x`, { redirect: 'manual' }), to = new URL(a.headers.get('location')!); challenges.set('ph', to.searchParams.get('code_challenge')!); return fetch(`${to.searchParams.get('redirect_uri')}?code=ph&state=${to.searchParams.get('state')}`, { redirect: 'manual', headers: { Cookie: a.headers.get('set-cookie')!.split(';')[0] } }); };
  busy.token = 3; assert.equal((await signIn('discord')).headers.get('location'), `${P}/#provider`, 'says so when it stays busy'); Object.assign(busy, { token: 2, who: 1 }); // and a short refusal is not noticed below
  const no = await signIn('github'); assert.equal(no.headers.get('location'), `${P}/#notyet`); assert.ok(!no.headers.getSetCookie().some((c) => c.startsWith('__Secure-phone')), 'not for everybody yet');
  const yes = await signIn('discord'), set = yes.headers.getSetCookie().find((c) => c.startsWith('__Secure-phone'))!; assert.equal(yes.headers.get('location'), `${P}/`, 'back to the page, and only there'); assert.match(set, /Path=\/brickforeman; .*HttpOnly; Secure; SameSite=Strict/); const Cookie = set.split(';')[0], key = Cookie.split('=')[1];
  assert.deepEqual(await (await fetch(`${P}/api/me`, { headers: { Cookie } })).json(), { name: 'Ada', provider: 'discord' }); assert.equal((await fetch(`${P}/api/me`)).status, 401); assert.equal((await fetch(`${at}/me`, { headers: { Authorization: `Bearer ${key}` } })).status, 401, 'no pass for sharing');
  assert.equal(await opens(`${WS}/api/line`, { Origin: at }), null, 'nobody without a sign-in'); assert.equal(await opens(`${WS}/api/line`, { Cookie, Origin: 'https://evil.example' }), null, 'no other website'); assert.equal(await opens(`${WS}/api/line`, { Cookie }), null);
  assert.equal(await opens(`${at.replace('http', 'ws')}/pc`, {}), null); assert.equal(await opens(`${at.replace('http', 'ws')}/pc`, { Authorization: `Bearer ${key}` }), null, 'a phone is not a PC');
  const a = account(); await browse(await a.start('discord')).then((b) => fetch(b.home)); const db = openDb(join(root, 'phone.db')), p = phones({ db, url: () => P, may: () => true, open: () => a.line(), ask: async (what: string) => ({ said: what }), keep: () => {}, changed: () => {}, note: () => {}, wait: 200 });
  const until = async (f: () => unknown) => { for (let i = 0; i < 400; i++) { if (f()) return; await new Promise((r) => setTimeout(r, 20)); } assert.fail('never happened'); };
  await p.restore(''); p.switch(true); await until(() => p.info().state === 'ready'); p.link(); const w = (await opens(`${WS}/api/line`, { Cookie, Origin: at }))!, got: any[] = []; w.onmessage = (e) => got.push(e.data); let n = 0; const next = async () => { await until(() => got.length > n); return got[n++]; }, bytes = async () => new Uint8Array(await next());
  w.send('ping'); const seen = [await next(), await next()]; assert.ok(seen.includes('pong') && seen.includes('{"pc":true}'), String(seen)); const s = await makeKey(), e = await makeKey(), me = { s: s.pub, e: e.pub, n: randomText() }; w.send(plain({ v: VERSION, commit: await promise(me), name: 'iPhone' })); const hi = unplain(await bytes()); w.send(plain(me)); const l = await line('phone', { s, e }, hi, (x) => w.send(x as Uint8Array<ArrayBuffer>));
  await until(() => p.info().waiting); await p.code(await digits(me, hi)); assert.equal((read(await l.open(await bytes())) as any).value.linked, true); await l.send(words({ id: 1, ask: 'games' })); assert.deepEqual((read(await l.open(await bytes())) as any).value, { id: 1, ok: { said: 'games' } });
  let closed = 0; w.onclose = (x) => { closed = x.code; }; p.switch(false); await until(() => closed === 4004); p.stop(); db.close(); assert.equal((await fetch(`${P}/api/signout`, { method: 'POST', headers: { Cookie, Origin: 'https://evil.example' } })).status, 403); assert.equal((await fetch(`${P}/api/signout`, { method: 'POST', headers: { Cookie, Origin: at } })).status, 200); assert.equal((await fetch(`${P}/api/me`, { headers: { Cookie } })).status, 401); assert.doesNotMatch(out, /iPhone|games/);
});

test('two friends link and their apps meet, which nobody else can, and the end of it closes the line', { skip, timeout: 90_000 }, async () => {
  const ivy = await maker('discord', 161, 'Ivy'), jon = await maker('discord', 162, 'Jon'), kim = await maker('github', 163, 'Kim'), call = (x: typeof ivy, path: string, method = 'GET', b?: object) => x.a.ask(path, { method, ...(b && { body: JSON.stringify(b) }) }).then(async (r) => ({ status: r.status, ...await r.json().catch(() => ({})) as any })), key = (await makeKey()).pub;
  const [j] = await ivy.up.people('jon'), [k] = await ivy.up.people('kim'); assert.equal((await fetch(`${at}/friends`)).status, 401); assert.equal((await call(kim, '/friends')).status, 403, 'not open to everybody yet'); assert.match((await call(ivy, '/friends', 'POST', { person: k.id, key })).error, /Kim is not part of it/); assert.equal((await call(ivy, '/friends', 'POST', { person: j.id, key: 'x' })).status, 400); assert.equal((await call(ivy, '/friends', 'POST', { person: 99999, key })).status, 404);
  const dbs = ['ivy', 'jon'].map((n) => openDb(join(root, `${n}-friends.db`))), make = (x: typeof ivy, i: number) => friendLines({ db: dbs[i], may: () => true, ask: x.a.ask, open: (id) => x.a.line(`/friends/${id}/line`), answer: async (_who: unknown, what: string) => ({ said: what, by: i }), keep: () => {}, changed: () => {}, note: () => {}, gone: () => {}, wait: 200 }), one = make(ivy, 0), two = make(jon, 1), until = async (f: () => unknown) => { for (let i = 0; i < 400; i++) { if (await f()) return; await new Promise((ok) => setTimeout(ok, 25)); } assert.fail('never happened'); };
  try {
    await one.restore(''); await two.restore(''); await one.invite(j.id, [1]); await assert.rejects(one.invite(j.id, []), /asked Jon already/); await two.look(true); const id = two.info().friends[0].id; assert.deepEqual(two.info().friends.map((f) => [f.name, f.handle, f.way, f.state]), [['Ivy', 'ivy', 'discord', 'asks']]); assert.equal((await call(ivy, `/friends/${id}`, 'POST', { key })).status, 409, 'nobody says yes for the other');
    const W = `${at.replace('http', 'ws')}/friends/${id}/line`, opens = (headers: Record<string, string>) => new Promise<boolean>((ok) => { const w = new WebSocket(W, { headers } as any); w.onopen = () => { ok(true); w.close(); }; w.onerror = () => ok(false); }); assert.equal(await opens({}), false);
    await two.accept(id, [1]); await one.look(true); await until(() => one.info().friends[0].here && two.info().friends[0].here); assert.deepEqual(await one.ask(id, 'games'), { said: 'games', by: 1 }); assert.deepEqual(await two.ask(id, 'games'), { said: 'games', by: 0 }); assert.equal(one.info().friends[0].code, two.info().friends[0].code);
    assert.equal((await call(kim, `/friends/${id}`, 'DELETE')).status, 403); const ada = await maker('discord', 42, 'Ada'); assert.equal((await call(ada, `/friends/${id}`, 'DELETE')).status, 404, 'an admin is not part of it either'); assert.deepEqual((await call(ada, '/friends')).friends, []);
    await two.remove(id); await until(() => !one.info().friends.some((f) => f.here)); await one.look(true); assert.deepEqual(one.info().friends, []); assert.equal((await call(ivy, `/friends/${id}`, 'DELETE')).status, 404);
  } finally { one.stop(); two.stop(); for (const d of dbs) d.close(); }
});
