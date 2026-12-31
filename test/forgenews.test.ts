// Noticing a newer Vertex Forge, and telling the orchestrator once. GitHub and Vertex Forge are made up.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { openDb } from '../server/db.ts';
import { forgeNews, newer, type ForgeUpdate } from '../server/forgenews.ts';

const root = mkdtempSync(join(tmpdir(), 'forgenews-')), dbs: ReturnType<typeof openDb>[] = []; after(() => { for (const d of dbs) d.close(); rmSync(root, { recursive: true, force: true, maxRetries: 5 }); }); let n = 0;
const release = (v: string, body = '', more = {}) => ({ tag_name: `v${v}`, body, assets: [{ name: `Vertex-Forge-${v}-win-x64.zip` }], ...more });
function setup(version: string, o: { list?: any[]; says?: any; file?: any; used?: boolean; listens?: boolean; busy?: string[] } = {}) {
  const at = join(root, String(++n)), home = join(at, 'home'); mkdirSync(join(at, 'app/mcp-server'), { recursive: true }); mkdirSync(home); const pack = (v: string) => writeFileSync(join(at, 'app/package.json'), JSON.stringify({ version: v })); pack(version);
  if (o.file) writeFileSync(join(home, 'update-1.json'), JSON.stringify(o.file)); const db = openDb(join(at, 'x.db')); dbs.push(db); const told: ForgeUpdate[] = [], asked: any[] = []; let web = 0, opened = 0, changes = 0;
  const make = () => forgeNews({ db, port: 1, home, server: () => join(at, 'app/mcp-server/index.mjs'), used: () => o.used ?? true, ask: async (p) => { asked.push(p); if (!o.says) throw new Error('closed'); return o.says; }, open: () => { opened++; }, busy: () => o.busy ?? [], changed: () => { changes++; }, tell: (u) => { if (o.listens === false) return false; told.push(u); return true; }, web: (async () => { web++; if (!o.list) throw new TypeError('fetch failed'); return Response.json(o.list); }) as any });
  return { make, news: make(), told, asked, pack, web: () => web, opened: () => opened, changes: () => changes };
}
const now = () => new Date().toISOString();

test('versions are compared as versions', () => {
  for (const [a, b] of [['0.9.0-beta.10', '0.9.0-beta.9'], ['0.9.0', '0.9.0-beta.10'], ['0.10.0-beta.1', '0.9.0'], ['v1.0.0', '0.9.9']]) { assert.ok(newer(a, b), `${a} > ${b}`); assert.ok(!newer(b, a), `${b} < ${a}`); }
  assert.ok(!newer('0.9.0-beta.8', 'v0.9.0-beta.8'));
});
test('one that is out is told once, also after the app was restarted, and the next one again', async () => {
  const list = [release('0.9.0-beta.12', 'secret', { draft: true }), { tag_name: 'gta-tool', assets: [{ name: 'x.zip' }] }, release('0.9.0-beta.9', 'old'), release('0.9.0-beta.10', 'Faster booleans\r\n')], x = setup('0.9.0-beta.8', { list });
  await x.news.look(); assert.deepEqual(x.told, [{ now: '0.9.0-beta.8', next: '0.9.0-beta.10', notes: 'Faster booleans' }]); await x.news.look(); await x.make().look(); assert.equal(x.told.length, 1); assert.equal(x.web(), 2);
  list.push(release('0.9.0-beta.11')); await x.make().look(); assert.equal(x.told[1].next, '0.9.0-beta.11'); x.pack('0.9.0-beta.11'); assert.equal(await x.news.find(), null);
});
test('nothing is told without a need, and what nobody heard is told later', async () => {
  const list = [release('0.9.0-beta.9')]; for (const o of [{ list, used: false }, { list, says: { update: null, checked_at: null, check_automatically: false } }, { list, says: { update: { version: '0.9.0-beta.9', skipped: true }, checked_at: now(), check_automatically: true } }, {}]) { const x = setup('0.9.0-beta.8', o); await x.news.look(); assert.equal(x.told.length, 0); }
  const o: any = { list, listens: false }, x = setup('0.9.0-beta.8', o); await x.news.look(); assert.equal(x.told.length, 0); o.listens = true; await x.news.look(); assert.equal(x.told.length, 1);
});
test('what Vertex Forge says comes first, from its file while it is closed, and GitHub adds what is new', async () => {
  const update = { version: '0.9.0-beta.9', skipped: false }, x = setup('0.9.0-beta.8', { file: { update, checked_at: now(), check_automatically: true }, list: [release('0.9.0-beta.9', 'New tools')] }); assert.deepEqual(await x.news.find(), { now: '0.9.0-beta.8', next: '0.9.0-beta.9', notes: 'New tools' });
  const all = setup('0.9.0-beta.8', { says: { update: { ...update, notes: 'Its own notes' }, checked_at: now(), check_automatically: true, restart_needed: true } }); assert.equal((await all.news.find())!.notes, 'Its own notes'); assert.equal(all.web(), 0); assert.equal(all.news.needsRestart(), true);
  const off = setup('0.9.0-beta.8', { says: { update, checked_at: now(), check_automatically: true } }); assert.equal((await off.news.find())!.notes, ''); // GitHub cannot be reached
  const fresh = setup('0.9.0-beta.8', { says: { update: null, checked_at: now(), check_automatically: true }, list: [] }); assert.equal(await fresh.news.find(), null); assert.equal(fresh.web(), 0);
});
test('when the owner asks, a skipped one counts too, and the update window is opened by whoever can', async () => {
  const x = setup('0.9.0-beta.8', { list: [release('0.9.0-beta.9')], says: { update: { version: '0.9.0-beta.9', skipped: true }, checked_at: now(), check_automatically: false } }); assert.equal((await x.news.find(true))!.next, '0.9.0-beta.9'); assert.deepEqual(x.asked, [{ check: true }]); await x.news.open(); assert.deepEqual(x.asked[1], { check: true, open: true }); assert.equal(x.opened(), 0);
  const closed = setup('0.9.0-beta.8'); await assert.rejects(closed.news.find(true), /fetch failed/); await closed.news.open(); assert.equal(closed.opened(), 1);
  const unaware = setup('0.9.0-beta.8', { says: { update: null } }); await unaware.news.open(); assert.equal(unaware.opened(), 1); // its window looks for itself
});
test('the notice shows until it is put away or the new one is installed, and waits for modelers', async () => {
  const o: any = { list: [release('0.9.0-beta.9')], busy: [] }, x = setup('0.9.0-beta.8', o); assert.equal(x.news.info().update, null); await x.news.look(); assert.equal(x.changes(), 1); assert.deepEqual([x.news.info().update!.next, x.news.info().later], ['0.9.0-beta.9', false]); await x.news.look(); assert.equal(x.changes(), 1);
  o.busy = ['Barrel']; assert.deepEqual(x.news.info().busy, ['Barrel']); await assert.rejects(x.news.open(), /Barrel/); assert.equal(x.opened(), 0); o.busy = []; await x.news.open(); assert.equal(x.opened(), 1);
  x.news.later(); assert.equal(x.news.info().later, true); const again = x.make(); await again.check(); assert.equal(again.info().later, true); assert.equal(again.info().update!.next, '0.9.0-beta.9'); x.pack('0.9.0-beta.9'); assert.equal(x.news.info().update, null); x.news.stop();
  await assert.rejects(setup('0.9.0-beta.8').news.check(), /GitHub could not be reached/);
});
