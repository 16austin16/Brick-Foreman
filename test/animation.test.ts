// Animations for characters: written as poses, looked at in a strip, played in test copies, and put on Roblox only by the owner.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { ANIM_IDS, animations, ANIMS, moments, quaternion, readAnimation, STRIP_AWAY, withAnimations } from '../server/animation.ts';
import { loadConfig } from '../server/config.ts';
import { openDb } from '../server/db.ts';
import { studioDesk } from '../server/desk.ts';
import { Engine } from '../server/engine.ts';
import type { Content } from '../server/filetools.ts';
import { runLuau } from '../server/luau.ts';
import { readPlace } from '../server/place.ts';
import { roblox } from '../server/roblox.ts';
import { findRojo } from '../server/rojo.ts';
import type { Runner, RunResult } from '../server/runner.ts';
import { turned } from '../server/studio.ts';
import { placeScript, placeWork } from '../server/testplace.ts';

const root = mkdtempSync(join(tmpdir(), 'rgm-anim-')); after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
const near = (a: number[], b: number[]) => a.forEach((n, i) => assert.ok(Math.abs(n - b[i]) < 1e-3, `${a} is not ${b}`));
const wave = 'local up = { RightUpperArm = { 0, 0, 150 } }\nreturn { about = "A big wave.", loop = true, keys = { { time = 0, pose = { RightUpperArm = { 0, 0, 0 } } }, { time = 0.5, pose = up }, { time = 1, pose = { RightUpperArm = { 0, 0, 0 } } } } }\n';

test('poses become frames, and mistakes are named', () => {
  const key = (time: number, x: number, more = {}) => ({ time, pose: { RightUpperArm: [x, 0, 0], ...more } }), ok = readAnimation('f', { about: ' Hi. ', keys: [key(0, 0), { ...key(1, 90, { LowerTorso: { move: [0, -1, 0] } }), ease: 'linear' }] });
  assert.deepEqual([ok.about, ok.loop, ok.priority, ok.seconds, ok.parts, ok.says, ok.odd], ['Hi.', false, 'Action', 1, ['LowerTorso', 'RightUpperArm'], '1 second', []]); assert.equal(ok.frames.length, 31);
  const half = ok.frames[15]; assert.equal(half[0], 0.5); near(half[1].RightUpperArm, [0, 0, 0, Math.sin(Math.PI / 8), 0, 0, Math.cos(Math.PI / 8)]); near(half[1].LowerTorso, [0, -0.5, 0, 0, 0, 0, 1]);
  const bad = (v: any, why: RegExp) => assert.throws(() => readAnimation('f', v), why), a = 'x', two = [key(0, 0), key(1, 5)];
  bad({ keys: two }, /must return/); bad({ about: a, keys: two, speed: 2 }, /does not know "speed"/); bad({ about: a, keys: [key(0, 0)] }, /2 to 400/); bad({ about: a, keys: [key(0.5, 0), key(1, 0)] }, /key 1: the first one has to be at time 0/); bad({ about: a, keys: [key(0, 0), key(0, 5)] }, /key 2: comes at or before/); bad({ about: a, keys: [key(0, 0), key(25, 5)] }, /from 0 to 20/);
  bad({ about: a, keys: [key(0, 0), { time: 1, pose: { ['Right Arm']: [1, 2, 3] } }] }, /no part called Right Arm/); bad({ about: a, keys: [key(0, 0), { ...key(1, 0), ease: 'toString' }] }, /"ease" is one of/); bad({ about: a, keys: [key(0, 0), { time: 1, pose: { constructor: [1, 2, 3] } }] }, /no part called constructor/); bad({ about: a, keys: two, priority: 'Core' }, /"priority"/); bad({ about: a, loop: true, keys: two }, /RightUpperArm has to be the same/); assert.ok(readAnimation('f', { about: a, loop: true, keys: [key(0, 0), key(1, 360)] }).loop, 'a full turn ends where it began');
  assert.deepEqual(readAnimation('f', { about: a, keys: [key(0, 0), key(1, 0, { LeftLowerArm: [-40, 0, 0], RightLowerLeg: [50, 0, 0] })] }).odd.length, 2);
});
test('turns mean the same in Studio, in the file for Roblox and here', async () => {
  // CFrame.Angles(x, y, z) turns about X, then Y, then Z.
  const mul = (a: number[], b: number[]) => [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => [0, 1, 2].reduce((s, k) => s + a[i * 3 + k] * b[k * 3 + j], 0))), t = [30, 50, 70], want = mul(mul(turned([t[0], 0, 0]), turned([0, t[1], 0])), turned([0, 0, t[2]])), [x, y, z, w] = quaternion(t);
  near([1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)], want);
  const a = { name: 'A', key: 'k', ...readAnimation('f', { about: 'x', loop: true, keys: [{ time: 0, pose: { Head: [0, 0, 0] } }, { time: 0.7, pose: { Head: [0, 0, 360] } }] }) }; assert.deepEqual(moments(a), [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6]);
  const r = await runLuau(`if 1 < 2 then return "reads fine" end\n${placeScript(placeWork('T', [], [], false, undefined, [], true, [a]))}`, []); assert.ok(r.ok, r.text); assert.match(r.text, /reads fine/); assert.ok(!placeScript(placeWork('T', [], [], false, undefined, [], true, [a])).includes('__'), 'everything is filled in');
});
test('from an agent to the owner to Roblox, and from there into the game', async () => {
  const cfg = loadConfig({ dataDir: join(root, 'data'), libraryDir: join(root, 'library'), gamesDir: join(root, 'games'), review: false }), db = openDb(join(cfg.dataDir, 't.db')), open: string[] = [], scripts: string[] = [], ran: string[] = []; let said: any[] = [], system = '', refused = '';
  const desk = studioDesk({ changed: () => {}, found: () => true, start: (f, s?: string) => { open.push(f); if (s) scripts.push(readFileSync(s, 'utf8')); return { alive: () => true, close: async () => { open.length = 0; } }; }, connect: async () => ({ close: () => {}, call: async (name, a: any): Promise<Content[]> => name === 'list_roblox_studios' ? [{ type: 'text', text: JSON.stringify({ studios: open.map((file) => ({ id: 'w', file })) }) }] : name === 'screen_capture' ? [{ type: 'image', data: 'aGk=', mime: 'image/jpeg' }] : (ran.push(a.code ?? ''), [{ type: 'text', text: /BrickForemanStrip"\) box|low = low/.test(a.code ?? '') ? '{"low":[0,0,0.4,0,0,0,0]}' : '{"ready":true,"ok":true}' }]) }) });
  const runner: Runner = (o) => { const tool = (n: string) => o.tools.find((t) => t.name === n), work = async () => {
    if (!tool('submit_for_review')) return; system = o.system; mkdirSync(join(o.cwd, ANIMS), { recursive: true }); writeFileSync(join(o.cwd, ANIMS, 'BigWave.luau'), wave); const hand = () => tool('submit_for_review')!.run({ summary: 's', how_to_check: 'h', method: '', no_pictures: 'x' });
    await tool('open_studio')!.run({}); await assert.rejects((async () => { await tool('studio_animation')!.run({ name: 'Nope' }); })(), /there are BigWave/); said = await tool('studio_animation')!.run({ name: 'BigWave' }) as any[];
    writeFileSync(join(o.cwd, ANIM_IDS), '{}'); await assert.rejects(async () => { await hand(); }, (e: Error) => { refused = e.message; return true; }); rmSync(join(o.cwd, ANIM_IDS)); await hand(); };
    return { push: () => false, stop: () => {}, done: work().then((): RunResult => ({ ok: true, stopped: false, undelivered: [] }), (e): RunResult => ({ ok: false, stopped: false, error: e.stack, undelivered: [] })) }; };
  const engine = new Engine({ cfg, db, runner, desk, rojo: findRojo(), trends: {} as any, vf: {} as any }), game = await engine.createGame('Anim'), id = db.run('INSERT INTO tasks(game_id,title,role,brief,depends_on,created,updated) VALUES(?,?,?,?,?,1,1)', game.id, 'Wave', 'scripter', 'x', '[]');
  engine.tick(); for (let i = 0; i < 900 && !['review', 'failed'].includes(engine.task(id).status); i++) await new Promise((r) => setTimeout(r, 20)); assert.equal(engine.task(id).status, 'review', engine.task(id).error ?? '');
  assert.match(system, /Assets\/Animations\/CarryBox\.luau/); assert.match(refused, /belongs to the app/); assert.match(said[0].text, /^BigWave: 1 second, over and over, moves RightUpperArm\. .*0, 0, 0\.4, 0/); assert.equal(said[1].type, 'image'); assert.ok(ran.some((c) => c === STRIP_AWAY), 'the figures are taken away'); assert.match(scripts[0], /BigWave/, 'the copy plays it already');
  const rev = db.get<{ id: number; checks: string }>('SELECT id, checks FROM reviews')!; assert.ok(JSON.parse(rev.checks).some((c: string) => /^Animation BigWave: A big wave\. 1 second, over and over\. After approving, put it on Roblox/.test(c)), rev.checks); assert.deepEqual(await engine.animationList(game.id), []);
  await engine.decide(rev.id, 'approve', ''); assert.deepEqual(await engine.animationList(game.id), [{ name: 'BigWave', about: 'A big wave.', says: '1 second, over and over', state: 'new', asset: null }]);
  // To a stand-in for Roblox.
  const KEY = 'made-up-roblox-key-1234567890', sent: any[] = []; let who = 'users/7', file = '';
  const ask = (async (url: string, o: any = {}) => { const say = (v: any) => new Response(JSON.stringify(v)); if (/introspect/.test(url)) return say({ name: 'K', authorizedUserId: '7', enabled: true, scopes: [{ name: 'asset', operations: ['read', 'write'] }] }); if (/cloud\/v2\/universes\/100$/.test(url)) return say(who.startsWith('g') ? { group: who } : { user: who }); if (/places\/200\/universe/.test(url)) return say({ universeId: 100 });
    if (/assets\/v1\/assets$/.test(url)) { const f = o.body.get('fileContent'); file = Buffer.from(await f.arrayBuffer()).subarray(0, 8).toString('latin1'); sent.push({ ...JSON.parse(o.body.get('request')), type: f.type, file: f.name }); return say({ path: 'operations/x', done: true, response: { assetId: 55500 + sent.length } }); } return new Response('{}', { status: 404 }); }) as typeof fetch;
  const r = roblox({ db, dataDir: join(root, 'rb'), build: async () => '', changed: () => {}, ask, wait: 1, animations: { list: (g) => engine.animationList(g), file: (g, n) => engine.animationFile(g, n), sent: (g, n, a, k) => engine.animationSent(g, n, a, k) } }), rest = async () => { for (let i = 0; i < 500; i++) { const p = await r.page(game.id); if (!p.busy) return p; await new Promise((ok) => setTimeout(ok, 10)); } throw new Error('never finished'); };
  assert.throws(() => r.animate(game.id, 'BigWave'), /API key first/); await r.use(KEY); assert.throws(() => r.animate(game.id, 'BigWave'), /game on Roblox first/); await r.link(game.id, 'https://www.roblox.com/games/200/X');
  who = 'users/8'; r.animate(game.id, 'BigWave'); assert.match((await rest()).problem, /another account/); assert.equal(sent.length, 0); who = 'groups/31'; r.animate(game.id, 'BigWave'); let p = await rest(); assert.equal(p.problem, '');
  assert.deepEqual(sent, [{ assetType: 'Animation', displayName: 'BigWave', description: 'A big wave.', creationContext: { creator: { groupId: '31' } }, type: 'model/x-rbxm', file: `animation-${game.id}-BigWave.rbxm` }]); assert.equal(file, '<roblox!'); assert.deepEqual([p.animations[0].state, p.animations[0].asset], ['on', '55501']);
  assert.equal(execFileSync('git', ['status', '--porcelain'], { cwd: game.path, encoding: 'utf8' }).trim(), '', 'the ID is part of the game now');
  const place = await engine.testPlace(game.id), out = join(root, 'p.rbxlx'); execFileSync(findRojo()!, ['build', join(game.path, 'default.project.json'), '-o', out]); assert.ok(!readFileSync(out, 'utf8').includes('55501')); assert.ok(existsSync(place));
  const tree: any = withAnimations({ tree: {} }, game.path); assert.deepEqual(tree.tree.ReplicatedStorage.Animations.BigWave, { $className: 'Animation', $properties: { AnimationId: 'rbxassetid://55501' } }); writeFileSync(join(root, 'x.project.json'), JSON.stringify({ name: 'x', tree: { $className: 'DataModel', ...tree.tree } })); execFileSync(findRojo()!, ['build', join(root, 'x.project.json'), '-o', out]);
  assert.deepEqual(readPlace(readFileSync(out, 'utf8')).items[0].k[0].k.map((k) => [k.n, k.c, k.p]), [['BigWave', 'Animation', { AnimationId: ['v', 'rbxassetid://55501'] }]], 'Studio gets it as it is');
  const link = (n: number) => `rbxassetid://${n}`, some: Record<string, Record<string, string>> = { Sound: { SoundId: link(2) }, ImageButton: { Image: link(4), HoverImage: link(5) }, Decal: { Texture: link(7) }, MeshPart: { TextureID: link(9) }, SpecialMesh: { MeshId: link(10), TextureId: link(11) }, Tool: { TextureId: link(15) }, Sky: { SkyboxBk: link(16) }, Shirt: { ShirtTemplate: link(17) } };
  writeFileSync(join(root, 'x.project.json'), JSON.stringify({ name: 'x', tree: { $className: 'DataModel', ReplicatedStorage: Object.fromEntries(Object.entries(some).map(([c, p]) => [c, { $className: c, $properties: p }])) } })); execFileSync(findRojo()!, ['build', join(root, 'x.project.json'), '-o', out]);
  assert.deepEqual(Object.fromEntries(readPlace(readFileSync(out, 'utf8')).items[0].k.map((k) => [k.c, Object.fromEntries(Object.entries(k.p!).filter(([n]) => n !== 'NeedsPivotMigration').map(([n, v]) => [n, v[1]]))])), some, 'so do sounds and pictures');
  writeFileSync(join(game.path, ANIMS, 'BigWave.luau'), wave.replace('150', '120')); assert.equal((await engine.animationList(game.id))[0].state, 'changed'); rmSync(join(game.path, ANIMS, 'BigWave.luau')); assert.deepEqual(withAnimations({ tree: {} }, game.path), { tree: {} }, 'one that was taken out again is not in the game');
  assert.deepEqual(await animations(game.path), []); await desk.shutdown(); db.close();
});
