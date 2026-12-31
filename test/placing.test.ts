// Placing models in the world: the file agents write, what they are told, what Review shows, and the blocks in test places. Real git and Rojo, no AI.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { loadConfig } from '../server/config.ts';
import { openDb } from '../server/db.ts';
import { Engine } from '../server/engine.ts';
import { commitAll } from '../server/git.ts';
import { glbBox } from '../server/glb.ts';
import { PLACEMENTS, describe, readPlacements, world } from '../server/placing.ts';
import { findRojo } from '../server/rojo.ts';
import { partFrame } from '../server/studio.ts';

const cleanup: (() => void)[] = []; after(() => cleanup.reverse().forEach((f) => f()));
/** A box of 2 by 6 by 4 studs that stands on its origin. */
const box = (node: object = {}) => { let j = JSON.stringify({ asset: { version: '2.0' }, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, ...node }], accessors: [{ count: 3, min: [-1, 0, -2], max: [1, 6, 2] }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }] }); j = j.padEnd(Math.ceil(j.length / 4) * 4); const h = Buffer.alloc(20); h.write('glTF'); h.writeUInt32LE(2, 4); h.writeUInt32LE(20 + j.length, 8); h.writeUInt32LE(j.length, 12); h.write('JSON', 16); return Buffer.concat([h, Buffer.from(j)]); };
const put = (dir: string, f: string, s: string | Buffer) => { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), s); };
const round = (v: number[]) => v.map((x) => Math.round(x * 100) / 100 + 0);

test('the placements file: what is accepted, and errors an agent can act on', () => {
  const [a, b] = readPlacements('{"Lamp 1":{"model":"Lamp","at":[1,2,3]},"L2":{"model":"Lamp","at":[0,0,0],"turn":90,"scale":2}}');
  assert.deepEqual(a.cf, [1, 2, 3, 1, 0, 0, 0, 1, 0, 0, 0, 1]); assert.equal(a.as, '1,2,3,1,0,0,0,1,0,0,0,1|1'); assert.deepEqual(b.cf.slice(3), [0, 0, 1, 0, 1, 0, -1, 0, 0]); assert.equal(b.scale, 2);
  assert.deepEqual(readPlacements('{"A":{"model":"L","at":[0,0,0],"turn":[0,90,0]}}')[0].cf, b.cf, 'three angles mean the same as Orientation in Roblox'); assert.deepEqual(partFrame({ Orientation: [0, 90, 0] }), b.cf);
  for (const [text, why] of [['{', /not valid JSON/], ['[]', /one object/], ['{"A":{"at":[0,0,0]}}', /"A": "model"/], ['{"A":{"model":"L","at":[0,0]}}', /\[x, y, z\]/], ['{"A":{"model":"L","at":[0,0,0],"turn":"90"}}', /degrees/], ['{"A":{"model":"L","at":[0,0,0],"scale":0}}', /0\.05 to 20/], ['{"$path":{"model":"L","at":[0,0,0]}}', /use a name/], ['{"A":{"model":"L","at":[0,0,0],"rotation":4}}', /does not know "rotation"/]] as const) assert.throws(() => readPlacements(text), why, text);
  assert.deepEqual(glbBox(box({ translation: [10, 0, 0], scale: [2, 1, 1] })), { lo: [8, 0, -2], hi: [12, 6, 2] });
});

test('an agent places models: told sizes, stopped when wrong, seen in Review and as blocks in the test place, never in the published one', async () => {
  const root = mkdtempSync(join(tmpdir(), 'rgm-')), cfg = loadConfig({ dataDir: join(root, 'data'), libraryDir: join(root, 'library'), gamesDir: join(root, 'games'), review: false }), db = openDb(join(cfg.dataDir, 't.db')), heard: string[] = [], roles: string[][] = [];
  const rojo = findRojo(); assert.ok(rojo, 'Rojo is needed for this test'); cleanup.push(() => { db.close(); rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });
  const write = (o: any, v: object) => put(o.cwd, PLACEMENTS, JSON.stringify(v));
  const runner = (o: any) => { o.onEvent({ kind: 'session', id: 's' }); const use = (n: string) => o.tools.find((t: any) => t.name === n).run({ summary: 'Done', how_to_check: 'Look' }), names = o.tools.map((t: any) => t.name);
    const work = async () => { if (!names.includes('submit_for_review')) return; roles.push(names);
      write(o, { A: { model: 'lamp', at: [0, 0, 0] } }); await assert.rejects(use('submit_for_review'), /no approved model called lamp\. Did you mean Lamp/);
      write(o, { A: { model: 'Lamp', at: [10, 0, 0], turn: 90 }, B: { model: 'Lamp', at: [10.5, 0, 0], scale: 2 }, C: { model: 'Lamp', at: [50, 0, 0] } }); heard.push(await use('world_models')); await use('submit_for_review'); };
    return { push: () => false, stop: () => {}, done: work().then(() => ({ ok: true, stopped: false, undelivered: [] }), (e: any) => ({ ok: false, stopped: false, error: e.message, undelivered: [] })) }; };
  const engine = new Engine({ cfg, db, runner: runner as any, trends: {} as any, vf: {} as any, rojo }), game = await engine.createGame('Street', undefined, '');
  put(game.path, 'Assets/Models/Lamp/Lamp.glb', box()); write({ cwd: game.path }, { A: { model: 'Lamp', at: [0, 0, 0] }, C: { model: 'Lamp', at: [50, 0, 0] }, Old: { model: 'Lamp', at: [1, 0, 0] } }); await commitAll(game.path, 'start');
  const id = db.run(`INSERT INTO tasks(game_id,title,role,brief,depends_on,created,updated) VALUES(?,'Lamps','scripter','Lamps','[]',1,1)`, game.id); engine.tick();
  for (let i = 0; i < 500 && engine.task(id).status !== 'review'; i++) await new Promise((r) => setTimeout(r, 20)); assert.equal(engine.task(id).status, 'review', engine.task(id).error ?? '');
  assert.match(heard[0], /Lamp: 2, 6, 4 studs \(wide, high, deep\); reaches from \(-1, 0, -2\) to \(1, 6, 2\)/); assert.match(heard[0], /A \(Lamp\): from \(8, 0, -1\) to \(12, 6, 1\)/, 'turned a quarter'); assert.match(heard[0], /overlap clearly[^]*A and B/); assert.ok(!/and C/.test(heard[0]));
  const r = engine.state(game.id).reviews[0] as any; assert.ok(JSON.parse(r.checks).includes('3 models placed in the world, of 1 kind; all of them exist'), r.checks);
  const w = await engine.reviewWorld(r.id); assert.deepEqual(w.placed.map((p) => [p.name, p.change, p.path]), [['A', 'moved', 'Assets/Models/Lamp/Lamp.glb'], ['B', 'new', 'Assets/Models/Lamp/Lamp.glb'], ['C', '', 'Assets/Models/Lamp/Lamp.glb']]); assert.deepEqual(w.gone, ['Old']); assert.ok(w.parts.some((p) => p.cf[1] === -8), 'with the ground');
  const built = async (standIns?: string) => { const out = join(root, 'b.rbxlx'); await (engine as any).buildLit(engine.dir(id), out, standIns); return readFileSync(out, 'utf8'); }, test = await built(game.path);
  const at = test.slice(test.indexOf('<string name="Name">B<')).match(/<X>([-\d.]+)<\/X>\s*<Y>([-\d.]+)<\/Y>\s*<Z>([-\d.]+)</)!.slice(1).map(Number); assert.deepEqual(round(at), [10.5, 6, 0], 'the block stands around the middle of the bigger lamp'); assert.equal(test.match(/>StandIn</g)?.length, 3); assert.ok(!/StandIn/.test(await built()));
  await engine.decide(r.id, 'approve', ''); assert.ok(readFileSync(await engine.testPlace(game.id)).includes('StandIn') === false, 'nor in the approved place, which can be published');
  put(game.path, PLACEMENTS, '{'); assert.throws(() => describe(game.path, game.path), /not valid JSON/); assert.deepEqual(world('', '', 'broken', []), { placed: [], gone: [], parts: [] });
});
