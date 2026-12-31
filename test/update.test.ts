import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
// @ts-ignore plain JavaScript, because Electron loads it as it is
import { compare, newer, newsOf, updater, changesSince } from '../desktop/update.mjs';
// @ts-ignore the same
import { linkKind } from '../desktop/links.mjs';
import { claudeAccount } from '../server/claude.ts';
import { openDb } from '../server/db.ts';

const cleanup: (() => void)[] = []; after(() => { for (const f of cleanup.reverse()) f(); });
const dir = () => { const d = mkdtempSync(join(tmpdir(), 'bf update-')); cleanup.push(() => rmSync(d, { recursive: true, force: true, maxRetries: 5 })); return d; };
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex'), START = 'https://github.com/16austin16/Brick-Foreman/releases/download/';
const release = (v: string, x: object = {}, a: object = {}) => ({ draft: false, prerelease: v.includes('-'), assets: [{ name: `Brick-Foreman-Setup-${v}.exe`, digest: `sha256:${sha(v)}`, browser_download_url: `${START}v${v}/Brick-Foreman-Setup-${v}.exe`, ...a }], ...x });

test('only a newer release that fits is taken', () => {
  const order = ['0.1.0-beta.1', '0.1.0-beta.2', '0.1.0-beta.10', '0.1.0', '0.1.1-beta.1', '0.2.0', '0.10.0']; for (let i = 0; i < order.length; i++) for (let k = 0; k < order.length; k++) assert.equal(Math.sign(compare(order[i], order[k])), Math.sign(i - k), `${order[i]} and ${order[k]}`);
  const v = (l: object[], now: string) => newer(l, now)?.version ?? null, all = ['0.1.0-beta.2', '0.1.0-beta.10', '0.1.0-beta.1'].map((x) => release(x));
  assert.equal(v(all, '0.1.0-beta.1'), '0.1.0-beta.10'); assert.equal(v(all, '0.1.0-beta.10'), null); assert.equal(v([...all, release('0.1.0')], '0.1.0-beta.1'), '0.1.0');
  assert.equal(v([release('0.2.0-beta.1')], '0.1.0'), null, 'a finished version is not moved to a beta'); assert.equal(v([release('0.0.9')], '0.1.0'), null, 'never back');
  for (const bad of [release('0.2.0', { draft: true }), release('0.2.0', {}, { digest: undefined }), release('0.2.0', {}, { browser_download_url: 'https://example.com/Brick-Foreman-Setup-0.2.0.exe' }), release('0.2.0', {}, { name: 'Other-Setup-0.2.0.exe' }), { draft: false }]) assert.equal(v([bad], '0.1.0'), null);
  assert.equal(newer({ message: 'rate limit' }, '0.1.0'), null);
});
test('the notes of every version in between are shown, newest first', async () => {
  const list = ['0.1.0-beta.1', '0.1.0-beta.3', '0.1.0-beta.2', '0.1.0-beta.4'].map((v) => release(v, { body: `**${v}**\r\n- x` })), v = (l: any, a: string, b: string) => newsOf(l, a, b).map((n: any) => n.version);
  assert.deepEqual(newsOf(list, '0.1.0-beta.1', '0.1.0-beta.3'), [{ version: '0.1.0-beta.3', text: '**0.1.0-beta.3**\n- x' }, { version: '0.1.0-beta.2', text: '**0.1.0-beta.2**\n- x' }]);
  assert.deepEqual(v([...list, release('0.1.1', { body: 'y' }), release('0.1.2', { body: 'z', draft: true }), release('0.1.3', { body: null })], '0.1.0', '0.2.0'), ['0.1.1'], 'a finished version hears nothing of betas, drafts or empty notes'); assert.deepEqual(newsOf({ message: 'rate limit' }, '0.1.0', '0.2.0'), []);
  const d = dir(), exe = Buffer.from('new'), u = updater({ version: '0.1.0-beta.1', dir: d, start: START, changed: () => {}, ask: async (url: string) => String(url).includes('api.github') ? new Response(JSON.stringify([release('0.1.0-beta.2', { body: 'Better' }, { digest: `sha256:${sha(exe)}` })])) : new Response(exe) }); await u.check(); assert.deepEqual([u.info().state, u.info().news], ['ready', [{ version: '0.1.0-beta.2', text: 'Better' }]]);
});
test('a build from the source code says what its change log has that the one before did not', () => {
  const own = '# New\n\n## Next version\n\n**Better**\n- One\n\n## 0.1.0\n\n**New**\n- Old\n', next = '# New\r\n\r\n## Next version\r\n\r\n**New**\r\n- Two\r\n- Three\r\n\r\n**Better**\r\n- One\r\n- Four\r\n\r\n## 0.1.0\r\n\r\n**New**\r\n- Old\r\n';
  assert.equal(changesSince(own, next), '**New**\n- Two\n- Three\n\n**Better**\n- Four'); assert.equal(changesSince('', next), '**New**\n- Two\n- Three\n\n**Better**\n- One\n- Four', 'without its own, only what is not released'); assert.equal(changesSince(next, next), ''); assert.equal(changesSince(own, ''), '');
});
test('pages the app names open at once, others after a question, and nothing else opens', () => {
  for (const u of ['https://www.roblox.com/games/1', 'https://create.roblox.com/dashboard/creations', 'https://github.com/16austin16/Vertex-Forge/releases']) assert.equal(linkKind(u), 'open', u);
  for (const u of ['https://rojo.space/docs', 'http://example.com', 'https://www.roblox.com.example.com/', 'https://github.com/16austin16/Vertex-Forge/releases?x=1', 'https://create.roblox.com/other']) assert.equal(linkKind(u), 'ask', u);
  for (const u of ['file:///C:/a', 'javascript:alert(1)', 'ms-settings:', 'https://www.roblox.com@example.com/', 'nothing', `https://a.b/${'x'.repeat(2000)}`]) assert.equal(linkKind(u), 'no', u);
});
test('an update is downloaded, checked, kept over a restart, and never used when it is damaged', async () => {
  const d = join(dir(), 'updates'), exe = Buffer.alloc(300_000, 'new version'), seen: string[] = []; let list: any[] = [], status = 200, body = exe, loads = 0;
  const http = createServer((q, r) => { if (q.url === '/feed') { r.statusCode = status; r.end(JSON.stringify(list)); } else { loads++; r.setHeader('content-length', body.length); r.end(body); } }); await new Promise<void>((ok) => http.listen(0, '127.0.0.1', ok)); cleanup.push(() => http.close());
  const at = `http://127.0.0.1:${(http.address() as any).port}/`, make = () => updater({ version: '0.1.0-beta.1', dir: d, feed: `${at}feed`, start: at, changed: (n: any) => { if (seen.at(-1) !== n.state) seen.push(n.state); } });
  let u = make(); assert.equal(await u.installer(), null); await u.check(); assert.equal(u.info().state, 'newest');
  list = [release('0.1.0-beta.2', {}, { digest: `sha256:${sha(exe)}`, browser_download_url: `${at}b2` })]; await Promise.all([u.check(), u.check()]); assert.equal(loads, 1, 'not twice at once'); assert.deepEqual([u.info().state, u.info().next], ['ready', '0.1.0-beta.2']); assert.ok(seen.includes('loading'));
  const file = (await u.installer())!; assert.deepEqual(readFileSync(file), exe); await u.check(); assert.equal(loads, 1); u = make(); await u.check(); assert.equal(u.info().state, 'ready'); assert.equal(loads, 1, 'still there after a restart');
  status = 500; await u.check(); assert.equal(u.info().state, 'ready', 'being offline later does not take it away'); status = 200;
  writeFileSync(file, 'something else'); assert.equal(await u.installer(), null, 'changed on the drive'); assert.equal(existsSync(file), false); assert.equal(u.info().state, 'failed');
  body = Buffer.from('half'); await u.check(); assert.match(u.info().error, /damaged/); assert.deepEqual(readdirSync(d), []); assert.equal(await u.installer(), null);
  body = exe; list = [release('0.1.0-beta.3', {}, { digest: `sha256:${sha(exe)}`, browser_download_url: `${at}b3` }), ...list]; writeFileSync(join(d, 'Brick-Foreman-Setup-0.1.0-beta.2.exe'), 'old'); await u.check(); assert.deepEqual(readdirSync(d), ['Brick-Foreman-Setup-0.1.0-beta.3.exe'], 'older ones are cleared away');
  status = 404; const y = make(); await y.check(); assert.match(y.info().error, /no releases/);
});
test('with an API key, a copy without the Claude program fetches the right one and checks it', async () => {
  const d = dir(), pack = join(d, 'made'); mkdirSync(join(pack, 'package'), { recursive: true }); writeFileSync(join(pack, 'package/claude.exe'), 'the program'); execFileSync(join(process.env.SystemRoot!, 'System32/tar.exe'), ['-czf', join(d, 'p.tgz'), '-C', pack, 'package']);
  const tgz = readFileSync(join(d, 'p.tgz')), needed = { version: '9.9.9', url: 'https://registry.example/p.tgz', sha512: createHash('sha512').update(tgz).digest('base64') }; let body: Buffer = Buffer.from('broken'), loads = 0;
  const ask = (async (u: string) => u === needed.url ? (loads++, new Response(new Uint8Array(body))) : new Response('{}')) as any, db = openDb(join(d, 't.db')); cleanup.push(() => db.close());
  const a = claudeAccount({ db, dataDir: d, changed: () => {}, find: () => null, ask, packed: () => null, needed: () => needed }); cleanup.push(a.stop); const until = async (s: string) => { for (let i = 0; i < 200 && a.info().state !== s; i++) await new Promise((r) => setTimeout(r, 20)); assert.equal(a.info().state, s, a.info().error); };
  await a.check(); assert.equal(a.info().state, 'missing'); assert.equal(loads, 0, 'nothing is fetched for somebody with Claude Code');
  assert.equal(await a.use('sk-ant-made-up-1234567890'), ''); await until('not-got'); assert.match(a.info().error, /damaged/); assert.equal(a.program().exe, null); await a.check(); assert.equal(loads, 1, 'not again and again by itself');
  body = tgz; await a.set('key'); await until('in'); assert.equal(readFileSync(a.program().exe!, 'utf8'), 'the program'); await a.check(); assert.equal(loads, 2);
});
