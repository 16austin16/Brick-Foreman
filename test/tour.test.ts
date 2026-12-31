// The tour of the pages: every page has its words, the example game fills them, and nothing done in it reaches the app.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../server/config.ts';
import { openDb } from '../server/db.ts';
import { openSettings } from '../server/settings.ts';

const FILE = /\.(webp|glb|wav|mp4)(\?url)?$/, used: string[] = []; // the bundler turns these into addresses
registerHooks({ load: (url, ctx, next) => FILE.test(url) ? (used.push(fileURLToPath(url.replace(/\?.*$/, ''))), { format: 'module', source: `export default ${JSON.stringify(url)}`, shortCircuit: true }) : next(url, ctx) });
const main = readFileSync(new URL('../web/src/main.tsx', import.meta.url), 'utf8'), tour = readFileSync(new URL('../web/src/tour.tsx', import.meta.url), 'utf8');

test('every page has a step in the tour, in the order of the menu', () => {
  const pages = [...main.match(/^const PAGES[^\n]*/m)![0].matchAll(/\['(\w+)', '([^']+)'\]/g)].map((m) => m[1]), steps = [...tour.matchAll(/\{ page: '(\w+)'/g)].map((m) => m[1]);
  assert.ok(pages.length > 5); assert.deepEqual(steps, pages);
});
test('the example answers what the pages ask, refuses every change, and only passes on what is the same without a game', async () => {
  const asked: string[] = [], real = globalThis.fetch; globalThis.fetch = (async (u: string, o?: RequestInit) => { asked.push(`${o?.method ?? 'GET'} ${u}`); return new Response('{"installed":true,"connected":[{"game":2}]}'); }) as typeof fetch; after(() => { globalThis.fetch = real; });
  const { example, ID } = await import('../web/src/sample.ts'), { api, setExample } = await import('../web/src/api.ts'), x = example(); setExample(x); after(() => setExample(null));
  for (const f of used) assert.ok(existsSync(f), f);
  const s = await api(`/games/${ID}`); assert.equal((await api('/games'))[0].id, ID); assert.equal(new Set(s.tasks.map((t: any) => t.id)).size, s.tasks.length);
  for (const r of s.reviews) { assert.ok(s.tasks.some((t: any) => t.id === r.task_id)); assert.ok((await api(`/reviews/${r.id}/files`)).length, `review ${r.id}`); }
  for (const p of ['admin', 'feedback', 'notes', 'numbers', 'library', 'roblox', 'roblox/store', 'release', 'test-players']) assert.ok(await api(`/games/${ID}/${p}?fresh=1`), p);
  for (const p of ['/usage?since=1&game=', '/styles', '/reminders', '/game-icons', '/tasks/7/events', '/trends', '/trends/history?ids=1&hours=24&step=1']) assert.ok(await api(p), p); assert.deepEqual(asked, []);
  assert.deepEqual((await api('/studio')).connected, [], 'the owner\'s own games stay out of it'); await api('/settings'); assert.deepEqual(asked.splice(0), ['GET /api/studio', 'GET /api/settings']);
  for (const [p, b] of [[`/games/${ID}/chat`, { text: 'x' }], ['/reviews/2/decide', { action: 'approve' }], ['/settings', { maxAgents: 9 }], ['/games', {}], ['/shares', {}]] as const) await assert.rejects(api(p, b), /only an example/); await assert.rejects(api('/games/2'), /does not show/); assert.deepEqual(asked, []);
  assert.match(x.file(`/api/reviews/2/blob?path=${encodeURIComponent('Assets/Models/Food Truck.glb')}`)!, /truck\.glb/); assert.match(x.file('/shots/taco.webp')!, /taco/); for (const l of [await x.answer('/reviews/4/sounds') as any[], ((await x.answer(`/games/${(await x.answer('/games') as any[])[0].id}/roblox`)) as any).sounds]) { assert.ok(l.length); for (const s of l) for (const t of s.takes ?? [s]) assert.match(x.file(`/sounds/${t.key}.wav`)!, /\.wav/); } for (const t of ((await x.answer(`/games/${(await x.answer('/games') as any[])[0].id}/roblox`)) as any).trailers) { assert.match(x.file(`/shots/${t.video}`)!, /\.mp4/); assert.ok(x.file(`/shots/${t.picture}`)); } assert.equal(x.file('/api/models/other.glb'), undefined);
});
test('it opens until it was finished or skipped, also for somebody who had the app before', () => {
  const root = mkdtempSync(join(tmpdir(), 'bf-tour-')), db = openDb(join(root, 'm.db')); after(() => { db.close(); rmSync(root, { recursive: true, force: true, maxRetries: 5 }); });
  const cfg = loadConfig({ dataDir: join(root, 'data'), libraryDir: join(root, 'library'), gamesDir: join(root, 'games') }); db.run(`INSERT INTO settings(key, value) VALUES('app', ?)`, JSON.stringify({ maxAgents: 4, setupDone: true }));
  const s = openSettings(db, cfg); assert.equal(s.get().tourSeen, false); s.set({ tourSeen: true }); assert.equal(openSettings(db, cfg).get().tourSeen, true); assert.equal(openSettings(db, cfg).get().maxAgents, 4);
});
