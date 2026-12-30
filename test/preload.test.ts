// Uploading approved models while the owner's place is closed: what is missing, the real script in a stand-in Studio, and when the window opens.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { LuauState } from 'luau-web';
import { loadConfig } from '../server/config.ts';
import { openDb } from '../server/db.ts';
import { Engine } from '../server/engine.ts';
import { commitAll } from '../server/git.ts';
import { preload, preloadScript, type Missing } from '../server/preload.ts';
import { findRojo } from '../server/rojo.ts';
import { studio } from '../server/studio.ts';
import { uploadsOf } from '../server/testplace.ts';

const root = mkdtempSync(join(tmpdir(), 'rgm-')), cleanup: (() => void)[] = []; after(() => { cleanup.forEach((f) => f()); rmSync(root, { recursive: true, force: true, maxRetries: 5 }); });
const read = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');
/** Triangles of one material each; `y` makes them differ. */
function glb(y: number, parts = 1) {
  const bin = Buffer.concat([Buffer.from(new Float32Array(Array.from({ length: parts }, (_, i) => [-1, 0, 0, 1, 0, 0, 0, y + i, 0]).flat()).buffer), Buffer.from(new Uint16Array([0, 1, 2, 0]).buffer)]), at = parts * 36;
  let j = Buffer.from(JSON.stringify({ asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: Array.from({ length: parts }, (_, i) => i) }], nodes: Array.from({ length: parts }, (_, i) => ({ name: `P${i}`, mesh: i })), meshes: Array.from({ length: parts }, (_, i) => ({ primitives: [{ attributes: { POSITION: i }, indices: parts }] })),
    accessors: [...Array.from({ length: parts }, (_, i) => ({ bufferView: 0, byteOffset: i * 36, componentType: 5126, count: 3, type: 'VEC3' })), { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' }], bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: at }, { buffer: 0, byteOffset: at, byteLength: 6 }], buffers: [{ byteLength: bin.length }] }));
  j = Buffer.concat([j, Buffer.alloc((4 - j.length % 4) % 4, 32)]); const h = Buffer.alloc(20), b = Buffer.alloc(8); h.write('glTF'); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + j.length + bin.length, 8); h.writeUInt32LE(j.length, 12); h.write('JSON', 16); b.writeUInt32LE(bin.length); b.write('BIN\0', 4, 'latin1'); return Buffer.concat([h, j, b, bin]);
}
test('what Roblox does not have yet is uploaded by the plugin\'s own code, for whoever the place belongs to', { timeout: 60_000 }, async () => {
  const cfg = loadConfig({ dataDir: join(root, 'data'), libraryDir: join(root, 'library'), gamesDir: join(root, 'games') }), db = openDb(join(cfg.dataDir, 't.db')), port = 47_911, holds = { on: false }, s = studio({ cfg, db, rojo: findRojo(), port, pluginsDir: join(root, 'plugins'), addModels: () => true, holds: () => holds.on, onChange: () => {} });
  const game = await new Engine({ cfg, db, runner: (() => {}) as any, trends: {} as any, vf: {} as any, rojo: findRojo() }).createGame('Ahead'), put = async (name: string, b: Buffer) => { const f = join(game.path, `Assets/Models/${name}/${name}.glb`); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, b); await commitAll(game.path, name); };
  cleanup.push(() => { s.stop(); db.close(); }); await s.start(); s.install(); await put('Bench', glb(1)); await put('Tower', glb(2, 3));
  const key = JSON.parse(db.get<{ value: string }>(`SELECT value FROM settings WHERE key='studio'`)!.value), sync = async (q: object) => await (await fetch(`http://localhost:${port}/sync?${new URLSearchParams({ game: `${key.id}-${game.id}`, ...q } as any)}`, { headers: { 'X-Game-Maker-Key': key.key } })).json() as any;
  assert.equal(await s.missing(game.id), null, 'nothing is known about the place yet'); const { rev } = await sync({ rev: '', owner: 'group-77', models: '0' }); assert.equal(await s.missing(game.id), null, 'it has not looked yet');
  assert.equal((await sync({ rev, owner: 'group-77', models: '1', waiting: 'Tower' })).auto, true); holds.on = true; assert.equal((await sync({ rev, owner: 'group-77', models: '1', waiting: 'Tower' })).auto, false, 'the plugin waits meanwhile');
  const here = await fetch(`http://localhost:${port}/here?game=${key.id}-${game.id}`, { headers: { 'X-Game-Maker-Key': key.key } }); assert.deepEqual([(await here.json() as any).ok, s.open(game.id)], [true, true]); const real = Date.now; Date.now = () => real() + 30_000; try { assert.equal(s.open(game.id), true, 'a busy moment is not a closed place'); } finally { Date.now = real; }
  const m = (await s.missing(game.id))!; assert.deepEqual([m.group, m.user, m.todo.length, new Set(m.todo.map((x) => x.part)).size], [77, undefined, 3, 3], 'the bench is there already'); assert.match(m.todo[0].name, /^Tower /);
  const lua = await LuauState.createAsync({ app_fetch: async (url: string, k: string) => { const r = await fetch(url, { headers: { 'X-Game-Maker-Key': k } }); return `${r.status}\n${await r.text()}`; }, app_encode: encodeURIComponent });
  const run = async (work: Missing, before = '') => { const out = await (lua.loadstring(`${read('./json.luau')}
local function fake(...) ${read('./fake-studio.luau')} end
local env, calls, services = fake({ json = json, encode = app_encode, fetch = function(u, k) local r = app_fetch(u, k) local at = string.find(r, "\\n", 1, true) return string.sub(r, at + 1), tonumber(string.sub(r, 1, at - 1)) end })
local real, who = services.AssetService.CreateAssetAsync, {} services.AssetService.CreateAssetAsync = function(a, o, k, p) table.insert(who, tostring(p.CreatorType) .. p.CreatorId) return real(a, o, k, p) end
env.Enum = { CreatorType = { Group = "Group", User = "User" }, AssetCreatorType = { Group = "G", User = "U" }, AssetType = { Mesh = "Mesh", Image = "Image" }, CreateAssetResult = { Success = "Success" } } ${before}
local function go() ${preloadScript(work)} end setfenv(go, setmetatable(env, { __index = getfenv() })) go()
return services.ServerStorage:GetAttribute("BrickForemanUpload") .. "|" .. #calls.uploads .. "|" .. table.concat(who, ",")`, 'ahead', true) as any)(), [state, n, who] = String(Array.isArray(out) ? out[0] : out).split('|'); return { ...JSON.parse(state), n: Number(n), who }; };
  assert.deepEqual(await run({ ...m, group: undefined, user: 5 }).then((r) => [r.over, r.n, /another Roblox account/.test(r.why)]), [true, 0, true]);
  assert.deepEqual(await run(m, 'services.ServerStorage:SetAttribute("BrickForemanStop", true)').then((r) => [r.over, r.done, r.n]), [true, 0, 0], 'stops when asked');
  assert.deepEqual(await run(m, 'calls.refuse = true').then((r) => [r.over, r.done, r.failed, /ModerationRejected/.test(r.why)]), [true, 0, 3, true]);
  const r = await run(m); assert.deepEqual([r.over, r.done, r.failed, r.total, r.n, r.who], [true, 3, 0, 3, 3, 'G77,G77,G77']); assert.deepEqual(Object.keys(uploadsOf(cfg.dataDir, 'group-77').all()).sort(), m.todo.map((x) => x.part).sort());
  assert.equal(await s.missing(game.id), null, 'nothing twice'); assert.equal((await run(m)).n, 0); await put('Bench', glb(9)); assert.equal((await s.missing(game.id))!.todo.length, 1, 'a new version of what is there');
});
test('the window opens only when it is needed, makes room for the owner, and does not try again and again', async () => {
  const set = { on: true, connected: false, todo: ['a', 'b'], fail: '', open: 0, left: 0, stop: false, barred: false, room: true, done: 0, during: () => {} }, codes: string[] = [];
  const desk = { available: () => true, room: () => set.room, state: () => ({ using: [], waiting: [] }), barred: () => set.barred, fresh: () => { set.barred = false; }, leave: async () => { set.left++; }, open: async (seat: any, build: any) => { assert.equal(seat.task, -4); const b = await build(); assert.ok(existsSync(b.path) && readFileSync(b.script, 'utf8').includes('BrickForemanUpload')); set.open++; set.stop = false; set.done = 0; if (set.fail) throw new Error(set.fail); },
    call: async (_t: number, _n: string, a: any) => { codes.push(a.code); if (a.code.includes('BrickForemanStop')) set.stop = true; set.during(); if (!set.stop) set.done++; const over = set.stop || set.done >= set.todo.length; if (over && !set.stop) set.todo = []; return [{ type: 'text' as const, text: JSON.stringify({ done: set.done, failed: 0, total: 2, over, why: '', slow: false }) }]; } } as any;
  const p = preload({ desk, rojo: findRojo, dataDir: join(root, 'loop'), on: () => set.on, games: () => [{ id: 4, name: 'G' }], missing: async () => set.todo.length ? { game: 'g', url: 'u', key: 'k', group: 1, todo: set.todo.map((part) => ({ model: 'm', part, name: part, image: false })) } : null, connected: () => set.connected, changed: () => {}, every: 1e9, poll: 1 }); cleanup.push(() => p.stop());
  set.on = false; await p.look(); set.on = true; set.connected = true; await p.look(); assert.equal(set.open, 0, 'off, or the place is open'); set.connected = false; set.room = false; await p.look(); assert.equal(set.open, 0, 'agents come first'); set.room = true;
  const seen: any[] = []; set.during = () => seen.push([p.holds(4), p.busy(), p.state().uploading?.done]); await p.look(); assert.deepEqual([set.open, set.left, set.todo.length, p.busy(), p.holds(4)], [1, 1, 0, false, false]); assert.deepEqual(seen, [[true, true, 0], [true, true, 1]]); assert.deepEqual(readdirSync(join(root, 'loop/builds')), [], 'cleaned up');
  await p.look(); assert.equal(set.open, 1, 'nothing to do');
  set.todo = ['c', 'd', 'e']; set.during = () => { set.connected = true; }; await p.look(); assert.deepEqual([set.open, set.stop, set.todo.length], [2, true, 3], 'the owner opened the place'); set.connected = false; set.during = () => {};
  set.fail = 'Studio is out of date.'; await p.look(); assert.deepEqual(p.state().wrong, [{ game: 4, why: 'Studio is out of date.' }]); await p.look(); assert.equal(set.open, 3, 'not at once again'); set.fail = ''; set.todo = ['c', 'd', 'e', 'f']; await p.look(); assert.deepEqual([set.open, set.todo.length, p.state().wrong.length], [4, 0, 0], 'something new was approved');
  set.todo = ['x']; set.fail = 'closed'; set.barred = false; const was = desk.open; desk.open = async (...a: any[]) => { set.barred = true; return was(...a); }; await p.look(); desk.open = was; set.fail = ''; assert.equal(p.state().wrong.length, 0, 'the owner closed it, which is no mistake'); set.barred = true; await p.look(); assert.equal(set.open, 5); set.todo = ['y']; await p.look(); assert.equal(set.open, 6);
});
