// Before and after pictures, and waiting until the map is there, with a Studio that answers like the real one.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { loadConfig } from '../server/config.ts';
import { openDb } from '../server/db.ts';
import { studioDesk } from '../server/desk.ts';
import { Engine } from '../server/engine.ts';
import { settle, viewOf, type Pair } from '../server/looking.ts';
import { findRojo } from '../server/rojo.ts';
import { studio } from '../server/studio.ts';

const cleanup: (() => unknown)[] = []; after(async () => { for (const f of cleanup.reverse()) await f(); });
/** One triangle. */
function glb() {
  const pad = (b: Buffer, v = 0) => Buffer.concat([b, Buffer.alloc((4 - b.length % 4) % 4, v)]), c = (b: Buffer, t: string) => { const x = Buffer.alloc(8); x.writeUInt32LE(b.length); x.write(t, 4, 'latin1'); return Buffer.concat([x, b]); }, bin = Buffer.from(new Float32Array([-1, 0, 0, 1, 0, 0, 0, 3, 0]).buffer);
  const j = c(pad(Buffer.from(JSON.stringify({ asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: 'Body', mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [-1, 0, 0], max: [1, 3, 0] }], bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }], buffers: [{ byteLength: 36 }] })), 32), 'JSON'), b = c(bin, 'BIN\0'), h = Buffer.alloc(12); h.write('glTF'); h.writeUInt32LE(2, 4); h.writeUInt32LE(12 + j.length + b.length, 8); return Buffer.concat([h, j, b]);
}
const says = (l: object[]) => { let i = 0; return async () => [{ type: 'text' as const, text: JSON.stringify(l[Math.min(i++, l.length - 1)]) }]; };

test('putting much work into the map takes as long as it needs, as long as it gets further', async () => {
  const steps = Array.from({ length: 30 }, (_, i) => ({ ready: '', queue: 0, parts: i, cover: '', step: `map change 1 of 1, ${i}%` })), seen: string[] = [], t0 = Date.now();
  const s = (await settle(says([...steps, { ready: 'ok', queue: 0, parts: 900, cover: '' }]), 'Edit', 60, true, 5, (x) => seen.push(x)))!; assert.equal(s.ready, 'ok'); assert.ok(Date.now() - t0 > 100, 'longer than the limit for one step'); assert.equal(seen.filter(Boolean).length, 30, 'each step is told once');
  assert.equal((await settle(says([steps[0]]), 'Edit', 60, true, 5))!.ready, '', 'stuck at one step ends it');
});
test('waits for the map, the textures and the loading screen, but not for ever', async () => {
  const done = { ready: 'ok', queue: 0, parts: 900, cover: '' };
  const s = (await settle(says([{ ...done, ready: '' }, { ...done, parts: 5, queue: 7 }, { ...done, cover: 'PlayerGui.Loading.Back' }, { ...done, cover: 'PlayerGui.Loading.Back' }, done]), 'Client', 3000, true, 1))!; assert.deepEqual([s.calm, s.parts, s.cover], [true, 900, '']);
  const menu = (await settle(says([{ ...done, cover: 'PlayerGui.Menu.Back' }]), 'Client', 60, true, 5))!; assert.deepEqual([menu.calm, menu.cover], [false, 'PlayerGui.Menu.Back']);
  assert.equal((await settle(says([{ ...done, person: false }]), 'Client', 3000, true, 1))!.person, false, 'a game may start in a menu, without a character');
  assert.equal((await settle(says([{ ...done, queue: 9 }]), 'Client', 3000, true, 1))!.calm, true, 'sounds that never finish do not hold it up');
  assert.equal((await settle(says([{ ...done, ready: '' }]), 'Edit', 40, true, 5))!.ready, ''); assert.equal(await settle(async () => [{ type: 'text', text: 'ok' }], 'Edit', 3000, true, 1), null);
});

test('the after picture is taken from the spot of the before picture', () => {
  const l: Pair[] = [{ name: 'Lamp', side: 'Edit', from: [1, 2, 3], at: [0, 0, 0], before: 'a.png', after: 'b.png', opened: 5 }];
  assert.equal(viewOf(l, 'Lamp', false, { side: 'Client', from: [9, 9, 9], at: [1, 1, 1] }), l[0]); assert.throws(() => viewOf(l, 'Tree', false, { side: 'Edit' }), /no before picture called "Tree"; there are: Lamp/);
  assert.equal(viewOf(l, 'Lamp', true, { side: 'Edit', from: [1, 2, 3], at: [0, 0, 0] }).after, 'b.png'); assert.equal(viewOf(l, 'Lamp', true, { side: 'Edit', from: [4, 2, 3], at: [0, 0, 0] }).after, undefined);
  assert.throws(() => viewOf(l, 'Lamp', true, { side: 'Edit' }), /from and at/); assert.throws(() => viewOf(l, 'Lamp', true, { side: 'Client', from: [1, 1, 1] }), /both/);
});

test('placing something needs both pictures, taken in the owner\'s own map with the real model', { timeout: 200_000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'rgm-')), cfg = loadConfig({ dataDir: join(root, 'data'), libraryDir: join(root, 'library'), gamesDir: join(root, 'games') }), db = openDb(join(cfg.dataDir, 't.db'));
  const s = studio({ cfg, db, rojo: findRojo(), port: 47_898, pluginsDir: join(root, 'plugins'), onChange: () => {} }); await s.start();
  const open = new Map<string, string>(), shots: any[] = [], scripts: string[] = [], passed: string[] = []; let n = 0, dead = false; mkdirSync(join(root, 'Studio/content'), { recursive: true });
  const work = (s: string) => JSON.parse(s[0] === '{' ? s : /JSONDecode\(\[(=+)\[([\s\S]*?)\]\1\]/.exec(s)![2]);
  const desk = studioDesk({ found: () => true, changed: () => {}, free: () => 100, openMs: 2000, folder: join(root, 'Studio'),
    start: (file, script) => { if (dead) return { alive: () => false, close: async () => {} }; const id = `w${++n}`; assert.ok(existsSync(file)); if (script) scripts.push(readFileSync(script, 'utf8')); open.set(id, file); return { alive: () => open.has(id), close: async () => { open.delete(id); } }; },
    connect: async () => ({ close: () => {}, call: async (name, a: any) => { const next = /BrickForemanNext", "(\w+)"/.exec(a?.code ?? '')?.[1]; if (next) { const { home } = work(scripts[0]); scripts.push(await (await fetch(`${home.url}?next=${next}`, { headers: { 'X-Test-Data': home.key } })).text()); passed.push(next); } return name === 'list_roblox_studios' ? [{ type: 'text', text: JSON.stringify({ studios: [...open].map(([id, f]) => ({ id, file: basename(f) })) }) }] : name === 'screen_capture' ? (shots.push(a), [{ type: 'image', data: 'aGk=', mime: 'image/jpeg' }]) : [{ type: 'text', text: a?.code?.includes('local SIDE = ask.side') ? '{"done":300,"found":[]}' : '{"ready":"ok","queue":0,"parts":12,"cover":""}' }]; } }) });
  let act: (use: (n: string, a?: any) => Promise<any>, cwd: string) => Promise<void> = async () => {};
  const runner = ((o: any) => ({ push: () => false, stop() {}, done: act(async (n, a = {}) => o.tools.find((t: any) => t.name === n).run(a), o.cwd).then(() => ({ ok: true, stopped: false, undelivered: [] }), (e) => ({ ok: false, error: e.stack, stopped: false, undelivered: [] })) })) as any;
  const engine = new Engine({ cfg, db, runner, desk, trends: {} as any, vf: {} as any, rojo: findRojo(), tests: s.tests }), game = await engine.createGame('Map'); engine.settings.set({ review: false });
  cleanup.push(async () => { await desk.shutdown(); s.stop(); db.close(); rmSync(root, { recursive: true, force: true, maxRetries: 5 }); });
  mkdirSync(join(game.path, 'Assets/Models'), { recursive: true }); writeFileSync(join(game.path, 'Assets/Models/Lamp.glb'), glb()); const { commitAll } = await import('../server/git.ts'); await commitAll(game.path, 'lamp');
  writeFileSync(join(game.path, 'map.rbxl'), 'the owner\'s place'); db.update('games', game.id, { imported: '{"at":1}' });
  const run = async (f: typeof act) => { act = f; const id = db.run(`INSERT INTO tasks(game_id,title,role,brief,created,updated) VALUES(?,'Lamp','scripter','b',1,1)`, game.id); engine.tick(); for (let i = 0; i < 1000; i++) { await new Promise((r) => setTimeout(r, 20)); const t = engine.state(game.id).tasks.find((x) => x.id === id)!; if (t.status === 'failed') throw new Error(t.error!); if (t.status === 'review' && !t.busy) return engine.state(game.id).reviews.at(-1) as any; } throw new Error('no end'); };
  const place = (cwd: string, x: number) => { mkdirSync(dirname(join(cwd, 'Assets/Placements.json')), { recursive: true }); writeFileSync(join(cwd, 'Assets/Placements.json'), JSON.stringify({ Lamp1: { model: 'Lamp', at: [x, 0, 0] } })); }, hand = { summary: 's', how_to_check: 'h', method: '' };
  const r = await run(async (use, cwd) => {
    assert.match(await use('open_studio', { before: true }), /as it is now is open, without your work, and everything is loaded \(12 things[\s\S]*copy of the owner's real place/); await assert.rejects(use('studio_picture', { name: 'Lamp', side: 'Edit' }), /from and at/);
    await use('studio_picture', { name: 'Lamp', side: 'Edit', from: [1, 2, 3], at: [0, 0, 0] }); place(cwd, 5);
    await assert.rejects(use('submit_for_review', { ...hand, no_pictures: 'no' }), /nobody has looked for faults/); await use('open_studio'); assert.equal(await use('studio_find_faults'), 'No faults found.'); await assert.rejects(use('submit_for_review', { ...hand, no_pictures: 'no' }), /needs a before and an after picture/); await use('studio_picture', { name: 'Lamp', side: 'Client' });
    assert.deepEqual(shots.at(-1).camera_position, [1, 2, 3]); assert.match(await use('studio_play', { on: true }), /running and loaded/);
    await new Promise((r) => setTimeout(r, 30)); place(cwd, 6); await assert.rejects(use('submit_for_review', hand), /has changed since you last looked for faults/); await use('open_studio'); await use('studio_find_faults'); await assert.rejects(use('submit_for_review', hand), /changed after your after pictures/); await use('studio_picture', { name: 'Lamp', side: 'Edit' }); await use('submit_for_review', hand);
  });
  const [p] = JSON.parse(r.pictures!); assert.ok(p.before !== p.after && [p.before, p.after].every((f) => existsSync(join(cfg.dataDir, 'shots', f)))); assert.equal(open.size, 0);
  // Studio gets the real model from this app, and only with the key of that test.
  assert.ok(!scripts[0].includes('"placed":[{')); const { stands } = work(scripts.at(-1)!); assert.deepEqual([n, passed.length], [1, 2], 'one window went on to each next version'); assert.deepEqual([stands.placed[0].name, stands.placed[0].cf[0]], ['Lamp1', 6]);
  const get = async (q: string, key = stands.key) => fetch(`${stands.url}?${q}`, { headers: { 'X-Test-Data': key } }), { pieces, folder } = stands.models[stands.placed[0].key]; assert.equal(folder, 'brick-foreman');
  const shapes = join(root, 'Studio/content', folder), mesh = readFileSync(join(shapes, `${pieces[0].key}.mesh`)); assert.deepEqual([mesh.subarray(0, 13).toString(), mesh.readUInt32LE(17), mesh.readUInt32LE(21), mesh.length], ['version 2.00\n', 3, 1, 25 + 3 * 36 + 12]); assert.equal(readdirSync(shapes).length, 2);
  assert.equal(stands.shelf[0]?.name, undefined, 'one that stands in the world needs no second copy'); assert.ok((await (await get(`model=${stands.placed[0].key}&part=${pieces[0].key}`)).json() as any).tris.length);
  assert.equal((await get('model=nope&part=')).status, 404); assert.equal((await get(`model=${stands.placed[0].key}&part=`, 'x')).status, 403);
  // Work nobody can see needs a word about it; a Studio that does not start does not hold anything up.
  const code = await run(async (use, cwd) => { mkdirSync(join(cwd, 'src/server'), { recursive: true }); writeFileSync(join(cwd, 'src/server/A.luau'), 'return 1'); await assert.rejects(use('submit_for_review', hand), /no before and after picture/); await use('submit_for_review', { ...hand, no_pictures: 'Nothing you can see changed' }); }); assert.match(code.checks, /No before and after pictures: Nothing you can see/);
  // What only shows while playing: single pictures, and only those of the newest work.
  let round = 0; const shot = await run(async (use, cwd) => {
    if (!round++) { mkdirSync(join(cwd, 'src/server'), { recursive: true }); writeFileSync(join(cwd, 'src/server/B.luau'), 'return 1'); }
    await use('open_studio', { before: true }); await assert.rejects(use('studio_screenshot', { name: 'Podium' }), /without your work/); await use('open_studio'); await use('studio_play', { on: true });
    await use('studio_screenshot', { name: 'Podium', side: 'Client' }); await use('studio_screenshot', { name: 'Podium', side: 'Client' }); await use('studio_screenshot', { name: 'Empty', side: 'Client' }); await use('submit_for_review', hand);
  }); const taken = JSON.parse(shot.pictures); assert.deepEqual(taken.map((p: Pair) => p.name), ['Podium', 'Empty']); assert.ok(existsSync(join(cfg.dataDir, 'shots', taken[0].shot))); assert.doesNotMatch(shot.checks, /No before and after/);
  act = async (use, cwd) => { writeFileSync(join(cwd, 'src/server/B.luau'), 'return 2'); await assert.rejects(use('submit_for_review', hand), /from before your last version are not used again/); await use('open_studio'); await use('studio_screenshot', { name: 'Again', side: 'Client' }); await use('submit_for_review', hand); };
  await engine.decide(shot.id, 'change', 'Two please'); for (let i = 0; i < 500 && (engine.state(game.id).reviews.at(-1) as any).id === shot.id; i++) await new Promise((r) => setTimeout(r, 20)); assert.deepEqual(JSON.parse((engine.state(game.id).reviews.at(-1) as any).pictures!).map((p: Pair) => p.name), ['Again']);
  dead = true; const blind = await run(async (use, cwd) => { place(cwd, 9); await assert.rejects(use('open_studio'), /closed again/); await use('submit_for_review', { ...hand, no_pictures: 'Studio did not start' }); }); assert.equal(blind.pictures, '[]');
});
