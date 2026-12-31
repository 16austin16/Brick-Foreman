import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { loadConfig } from '../server/config.ts';
import { openDb } from '../server/db.ts';
import { Engine } from '../server/engine.ts';
import { photoSearch } from '../server/photos.ts';
import type { Runner, RunOptions } from '../server/runner.ts';

const cleanup: (() => void)[] = []; after(() => cleanup.forEach((f) => f()));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const page = (id: number, title: string, width = 4000, mime = 'image/jpeg') => ({ pageid: id, index: id, title: `File:${title}.jpg`, imageinfo: [{ url: `https://upload.wikimedia.org/${id}.jpg`, thumburl: `https://thumb.wikimedia.org/${id}/330px-a.jpg`, descriptionurl: `https://commons.wikimedia.org/${id}`, width, height: 1000, mime, extmetadata: { Artist: { value: '<a href="x">Ann &amp; Bo</a>' }, LicenseShortName: { value: 'CC BY 4.0' } } }] });
const flick = (id: string, title: string) => ({ id: `${id}-rest`, title, url: `https://live.staticflickr.com/1/${id}_b.jpg`, width: 1024, height: 768, creator: 'Cy', license: 'by-sa', license_version: '2.0', foreign_landing_url: 'https://www.flickr.com/x' });
const json = (x: unknown, status = 200, headers = {}) => new Response(JSON.stringify(x), { status, headers });
/** Stands in for the internet: answers in turn for Commons, one for Flickr, a picture for the rest. */
function net(commons: (() => Response)[], flickr: () => Response) {
  const asked: string[] = []; let n = 0;
  return { asked, ask: (async (u: string) => { asked.push(String(u)); const h = new URL(u).hostname; return h === 'commons.wikimedia.org' ? commons[Math.min(n++, commons.length - 1)]() : u.includes('/v1/images/?') ? flickr() : new Response(PNG); }) as unknown as typeof fetch };
}
const FAST = { gap: 1, second: 1, patience: 200 };
const busy = () => json({ error: { code: 'cirrussearch-too-busy-error', info: 'Search is currently too busy.' } });

test('photos come from both collections, and a busy one is asked again', async () => {
  const x = net([busy, () => json({ query: { pages: [page(2, 'Rear'), page(1, 'Front'), page(3, 'Tiny', 300, 'image/svg+xml')] } })], () => json({ results: [flick('aaaaaaaa', 'Side'), { ...flick('b', 'Odd'), url: 'http://127.0.0.1/x.jpg' }] })), r = await photoSearch(x.ask, FAST).find('Dodge Viper');
  assert.deepEqual(r.failed, []); assert.deepEqual(r.photos.map((p) => p.id), ['c1', 'faaaaaaaa', 'c2']); assert.equal(r.photos[0].by, 'Ann & Bo'); assert.equal(r.photos[1].license, 'CC BY-SA 2.0');
  assert.equal(r.photos[0].large, 'https://thumb.wikimedia.org/1/1920px-a.jpg'); assert.equal(r.photos[1].small, 'https://live.staticflickr.com/1/aaaaaaaa_n.jpg');
});
test('when a site asks for a short rest, the search waits that long and goes on by itself', async () => {
  const no = () => json({}, 429, { 'retry-after': '45' }), x = net([no, no, busy, no, () => json({ query: { pages: [page(1, 'Front')] } })], () => json({ results: [] })), s = photoSearch(x.ask, { ...FAST, patience: 5000 }), t = Date.now(), r = await s.find('Viper');
  assert.deepEqual(r.failed, []); assert.equal(r.photos.length, 1); assert.ok(Date.now() - t >= 3 * 45, 'as long as it asked for');
  let n = 0; const pics = photoSearch((async () => ++n < 3 ? new Response('', { status: 429, headers: { 'retry-after': '5' } }) : new Response(PNG)) as any, FAST); assert.equal((await pics.load('https://thumb.wikimedia.org/a.jpg')).type, 'png'); assert.equal(n, 3);
});
test('a search that did not work is not called empty', async () => {
  const x = net([() => json({}, 429, { 'retry-after': '120' })], () => json({ results: [flick('aaaaaaaa', 'Side')] })), a = await photoSearch(x.ask, FAST).find('Viper'); assert.match(a.failed.join(), /Wikimedia Commons \(it asks for a rest\)/); assert.equal(a.photos.length, 1); assert.ok(x.asked.length < 4, 'not asked before the time it named'); assert.ok(a.again > 0);
  const y = net([() => json({}, 429, { 'retry-after': '120' })], () => json({ results: [] })), s = photoSearch(y.ask, { gap: 1, second: 1000, patience: 300 }), t = Date.now(); for (const w of ['A', 'B', 'C']) assert.equal((await s.find(w)).failed.length, 1); assert.ok(Date.now() - t < 250, 'nobody waits for a site that rests'); assert.equal(y.asked.filter((u) => u.includes('commons')).length, 1);
  const always = await photoSearch(net([busy], () => json({}, 500)).ask, FAST).find('Viper'); assert.equal(always.failed.length, 2);
});
test('only real pictures from those places are loaded', async () => {
  const s = photoSearch((async () => new Response('<html>')) as any, FAST); await assert.rejects(s.load('https://live.staticflickr.com/a.jpg'), /not a photo/);
  for (const u of ['http://live.staticflickr.com/a.jpg', 'https://127.0.0.1/a.jpg', 'https://live.staticflickr.com.evil.example/a.jpg']) await assert.rejects(s.load(u), /not a place/);
});
test('the orchestrator finds photos, keeps some, shows them, and hands them to a modeler', async () => {
  const root = mkdtempSync(join(tmpdir(), 'gm-ph-')); process.env.GAME_MAKER_HOME = root; const cfg = loadConfig(), db = openDb(join(cfg.dataDir, 't.db')), runs: RunOptions[] = []; cleanup.push(() => { db.close(); rmSync(root, { recursive: true, force: true, maxRetries: 5 }); });
  const runner: Runner = (o) => { runs.push(o); return { push: () => true, stop: () => {}, done: Promise.resolve({ ok: true, stopped: false, undelivered: [] }) } as any; };
  let down = true; const x = net([() => down ? json({}, 500) : json({ query: { pages: [page(1, 'Front'), page(2, 'Rear')] } })], () => down ? json({}, 500) : json({ results: [] }));
  const engine = new Engine({ cfg, db, runner, trends: {} as any, vf: {} as any, photos: photoSearch(x.ask, FAST) }), game = await engine.createGame('Cars', undefined, ''); engine.chat(game.id, 'hi');
  assert.equal(runs[0].window, 330_000); assert.match(runs[0].afterSummary!(), /answer nothing in them again\.\nOwner: hi\n/); assert.match(runs[0].system, /find_photos/); assert.doesNotMatch(runs[0].system, /nobody can look up/); const use = async (n: string, a: any): Promise<any> => runs[0].tools.find((t) => t.name === n)!.run(a);
  await assert.rejects(use('find_photos', { words: 'Viper', from: 0 }), /says nothing about whether there are photos/); down = false;
  for (let i = 0; i < 200 && runs.length < 2; i++) await new Promise((r) => setTimeout(r, 10)); assert.match(runs[1].prompt, /search for "Viper" went through now and has 2 photos/, 'it searched again by itself');
  runs[1].onEvent({ kind: 'tool', name: 'mcp__app__find_photos', input: { words: 'Viper engine' } }); assert.equal(engine.state(game.id).leadLine!.text, 'Looking for photos of Viper engine');
  const seen = await use('find_photos', { words: 'Viper', from: 0 }); assert.equal(engine.state(game.id).leadLine, null, 'gone when the tool is done'); assert.equal(seen.filter((c: any) => c.type === 'image').length, 2); assert.match(seen[1].text, /^c1: Front/); const jobs: any[] = [], d = (engine as any).d; d.draw = async (j: any) => { jobs.push(j); return Buffer.from('sheet'); }; const one = await use('find_photos', { words: 'Viper', from: 0 }); assert.deepEqual(one.map((c: any) => c.type), ['text', 'image'], 'all photos in one picture'); assert.equal(one[1].mime, 'image/jpeg'); assert.match(one[0].text, /\nc1: Front.*\nc2: Rear/); assert.match(jobs[0].svg, />c1<[\s\S]*>c2</); d.draw = async () => { throw new Error('no'); }; assert.equal((await use('find_photos', { words: 'Viper', from: 0 })).filter((c: any) => c.type === 'image').length, 2, 'one by one when it could not be drawn'); d.draw = undefined; const n = x.asked.filter((u) => u.includes('commons')).length;
  assert.match(await use('find_photos', { words: 'viper ', from: 12 }), /No more photos/); assert.equal(x.asked.filter((u) => u.includes('commons')).length, n, 'not asked twice');
  await assert.rejects(use('keep_photos', { of: 'Viper', photos: [{ id: 'c9', view: 'front' }] }), /no photo c9/);
  const told = await use('keep_photos', { of: 'Viper', photos: [{ id: 'c1', view: 'front' }, { id: 'c1', view: 'front' }] }) as string, path = told.match(/- front: (.+)$/m)![1]; assert.ok(existsSync(path)); assert.match(readFileSync(join(engine.pictureDir(game.id), 'photo-sources.txt'), 'utf8'), /Viper, front\tAnn & Bo\tCC BY 4\.0\thttps:/);
  const m = db.get<any>("SELECT text, pictures, page FROM messages WHERE role='assistant' ORDER BY id DESC LIMIT 1"); assert.match(m.text, /front, by Ann & Bo \(CC BY 4\.0\)/); assert.equal(JSON.parse(m.pictures).length, 1); assert.equal(m.page, 0);
  await use('create_task', { title: 'Viper', agent: 'modeler', brief: 'A car', depends_on: [], styles: [], careful: true, references: [path] }); assert.ok(db.get<any>('SELECT brief FROM tasks').brief.includes(path));
  for (let i = 0; i < 200 && db.get<any>('SELECT status FROM tasks').status !== 'failed'; i++) await new Promise((r) => setTimeout(r, 25)); assert.equal(db.get<any>('SELECT status FROM tasks').status, 'failed', 'Vertex Forge is not open here');
});
