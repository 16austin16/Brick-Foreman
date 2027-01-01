// The real Studio plugin in a stand-in Studio, against the real sync server, Rojo and git. No Roblox Studio, no account.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { deflateSync } from 'node:zlib';
import { LuauState } from 'luau-web';
import { loadConfig } from '../server/config.ts';
import { openDb } from '../server/db.ts';
import { Engine } from '../server/engine.ts';
import { decodePng, readGlb } from '../server/glb.ts';
import { commitAll } from '../server/git.ts';
import { readPlace } from '../server/place.ts';
import { findRojo } from '../server/rojo.ts';
import { arrange, readParts, whereTo } from '../server/arrange.ts';
import { gameModels, inParts } from '../server/models.ts';
import { placeable } from '../server/placing.ts';
import { uploaded, uploadsOf } from '../server/testplace.ts';
import { fingerprint, markedProject, outside, studio, withLighting } from '../server/studio.ts';

const cleanup: (() => void)[] = []; after(() => cleanup.reverse().forEach((f) => f()));
const read = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');
async function setup(port: number) {
  const root = mkdtempSync(join(tmpdir(), 'rgm-')), cfg = loadConfig({ dataDir: join(root, 'data'), libraryDir: join(root, 'library'), gamesDir: join(root, 'games') }), db = openDb(join(cfg.dataDir, 't.db'));
  const engine = new Engine({ cfg, db, runner: (() => {}) as any, trends: {} as any, vf: {} as any, rojo: findRojo() }), game = await engine.createGame('Sync Test'), rojo = findRojo();
  assert.ok(rojo, 'Rojo is needed for this test');
  const open = async () => { const s = studio({ cfg, db, rojo, port, pluginsDir: join(root, 'plugins'), addModels: () => auto.on, bring: async (id, ids) => { const { files, left } = await engine.fromStudio(id, (g) => s.take(g, ids)); return `${files.join()}|${left.map((l) => `${l.name}: ${l.why}`).join()}`; }, onChange: () => {} }); await s.start(); return s; }, auto = { on: false };
  cleanup.push(() => { db.close(); rmSync(root, { recursive: true, force: true, maxRetries: 5 }); });
  return { auto, db, root, game, open, engine, rojo: rojo! };
}
const pad = (b: Buffer, v = 0) => Buffer.concat([b, Buffer.alloc((4 - b.length % 4) % 4, v)]);
function glb(json: any, bin: Buffer) { const j = pad(Buffer.from(JSON.stringify(json)), 32), b = pad(bin), h = Buffer.alloc(12), c = (n: number, t: string) => { const x = Buffer.alloc(8); x.writeUInt32LE(n); x.write(t, 4, 'latin1'); return x; }; h.write('glTF'); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + j.length + b.length, 8); return Buffer.concat([h, c(j.length, 'JSON'), j, c(b.length, 'BIN\0'), b]); }
function png(w: number, h: number, px: number[], filter = 0) {
  const chunk = (t: string, d: Buffer) => { const n = Buffer.alloc(4); n.writeUInt32BE(d.length); return Buffer.concat([n, Buffer.from(t), d, Buffer.alloc(4)]); }, head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 6;
  const rows: number[] = []; for (let y = 0; y < h; y++) { rows.push(filter); for (let x = 0; x < w * 4; x++) { const o = y * w * 4 + x; rows.push(filter === 2 ? (px[o] - (y ? px[o - w * 4] : 0)) & 255 : filter === 1 ? (px[o] - (x > 3 ? px[o - 4] : 0)) & 255 : px[o]); } }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.from(rows))), chunk('IEND', Buffer.alloc(0))]);
}
/** One triangle per material; moved, mirrored or textured as asked. */
function model(o: { node?: object; texture?: boolean }) {
  const f = Buffer.from(new Float32Array([-1, 0, 0, 1, 0, 0, 0, 3.0714, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]).buffer), i = Buffer.from(new Uint16Array([0, 1, 2, 0]).buffer), im = png(2, 1, [200, 100, 50, 255, 10, 20, 30, 255]);
  return glb({ asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: 'Body', mesh: 0, ...o.node }], meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }, ...(o.texture ? [] : [{ attributes: { POSITION: 0 }, indices: 3, material: 1 }])] }],
    materials: [{ pbrMetallicRoughness: { metallicFactor: 0, ...(o.texture ? { baseColorTexture: { index: 0 } } : { baseColorFactor: [1, 0.14412847, 0, 1] }) } }, { pbrMetallicRoughness: { baseColorFactor: [0, 0, 0, 1] } }], textures: [{ source: 0 }], images: [{ mimeType: 'image/png', bufferView: 4 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }, { bufferView: 1, componentType: 5126, count: 3, type: 'VEC3' }, { bufferView: 2, componentType: 5126, count: 3, type: 'VEC2' }, { bufferView: 3, componentType: 5123, count: 3, type: 'SCALAR' }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 36 }, { buffer: 0, byteOffset: 72, byteLength: 24 }, { buffer: 0, byteOffset: 96, byteLength: 6 }, { buffer: 0, byteOffset: 104, byteLength: im.length }], buffers: [{ byteLength: 104 + im.length }] }, Buffer.concat([f, i, im]));
}

/** Objects with a triangle of each material, one metre further along each. */
export function kit(objects: string[], materials: string[]) {
  const f = Buffer.from(new Float32Array([-1, 0, 0, 1, 0, 0, 0, 3, 0]).buffer), i = Buffer.from(new Uint16Array([0, 1, 2, 0]).buffer);
  return glb({ asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: objects.map((_, k) => k) }], nodes: objects.map((name, k) => ({ name, mesh: k })), meshes: objects.map(() => ({ primitives: materials.map((_, m) => ({ attributes: { POSITION: 0 }, indices: 1, material: m })) })), materials: materials.map((name) => ({ name, pbrMetallicRoughness: { metallicFactor: 0 } })),
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }, { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' }], bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 6 }], buffers: [{ byteLength: 44 }] }, Buffer.concat([f, i]));
}

test('the plugin keeps a place in step with the approved game and never takes away the owner\'s own work', { timeout: 200_000 }, async () => {
  const x = await setup(47_891), dir = x.game.path; let s = await x.open(), requests = 0;
  const put = (f: string, t: string | Buffer) => { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), t); }, project = JSON.parse(readFileSync(join(dir, 'default.project.json'), 'utf8'));
  project.tree.ReplicatedStorage.Remotes = { $className: 'Folder', Buy: { $className: 'RemoteEvent' } };
  project.syncRules = [{ pattern: '*.local.luau', use: 'clientScript', suffix: '.local.luau' }]; put('default.project.json', JSON.stringify(project)); put('src/server/Main.server.luau', "print('one <&> ]]> two')\r\n"); put('src/client/Gui.client.luau', 'gui'); put('src/shared/Data.json', '{"a":1}'); await commitAll(dir, 'start');
  s.install(); const plugin = readFileSync(join(x.root, 'plugins', 'BrickForeman.lua'), 'utf8'); assert.ok(s.installed() && !plugin.includes('__KEY__'));
  const twoParts = kit(['Car_Hood', 'Body_Shell'], ['Paint', 'Glass.001']);
  const cone = model({ node: { translation: [0, 0, 0] } }), textured = model({ texture: true }), older = model({ node: { translation: [0, 2, 0] } });
  let aged = false; const app: Record<string, any> = {
    fetch: async (url: string, key: string, method: string, body: string) => { requests++; if (aged) url = url.replace('knows=2', 'x=1'); try { const r = await fetch(url, { method, ...(method === 'POST' ? { body } : {}), headers: { 'X-Game-Maker-Key': key } }); return `${r.status}\n${await r.text()}`; } catch { return ''; } },
    encode: encodeURIComponent, older: (on: boolean) => { aged = on; return ''; }, forget: () => { rmSync(join(x.root, 'data', 'uploads-user-42.json')); return ''; }, auto: (on: boolean) => { x.auto.on = on; return ''; }, note: () => s.state().connected.map((c) => c.note).join(), requests: () => String(requests),
    write: async (f: string, t: string) => { put(f, t); await commitAll(dir, 'w'); return ''; }, remove: async (f: string) => { rmSync(join(dir, f)); await commitAll(dir, 'r'); return ''; },
    place: async (t: string) => { put('Assets/Placements.json', t); await commitAll(dir, 'pl'); return ''; },
    project: async (name: string, y: number) => { project.tree.Workspace[name] = { $className: 'Part', $properties: { Size: [1, y, 1], Anchored: true } }; put('default.project.json', JSON.stringify(project)); await commitAll(dir, 'p'); return ''; },
    model: async (name: string, which: string) => { put(`Assets/Models/${name}/${name}.glb`, which === 'cone' ? cone : /^\d+$/.test(which) ? model({ node: { translation: [0, Number(which), 0] } }) : /^t\d+$/.test(which) ? model({ texture: true, node: { translation: [0, Number(which.slice(1)), 0] } }) : which === 'older' ? older : which === 'other' ? model({ node: { translation: [0, 3, 0] } }) : textured); await commitAll(dir, 'm'); return ''; }, pieces: (w: string) => readGlb(w === 'cone' ? cone : textured).pieces.length,
    known: () => Object.keys(uploadsOf(join(x.root, 'data'), 'user-42').all()).length, learn: (y: number) => { uploadsOf(join(x.root, 'data'), 'user-42').add(readGlb(model({ node: { translation: [0, y, 0] } })).pieces.map((q, i) => `${q.key}:${777777 + i}`).join()); return ''; },
    parts: async (name: string, list: string) => { put(`Assets/Models/${name}/${name}.glb`, twoParts); put(`Assets/Models/${name}/${name}.parts.json`, list); await commitAll(dir, 'pt'); return ''; }, uploaded: () => Object.values(uploaded(join(x.root, 'data')).all()).sort().join(),
    need: async (n: string, yes: boolean) => { try { await s.need(x.game as any, [n], yes); return s.state().connected.map((c) => c.unneeded.join()).join(); } catch (e: any) { return e.message; } }, waits: () => s.state().connected.map((c) => c.waiting.join()).join(),
    maps: () => s.state().connected.map((c) => c.maps.join()).join(), print: (t: string) => fingerprint(t), imported: () => { x.db.update('games', x.game.id, { imported: JSON.stringify({ at: Date.now() + 1 }) }); return ''; },
    offers: async () => (await s.edits(x.game as any)).map((o) => `${o.how} ${o.file}`).join(), file: (f: string) => readFileSync(join(dir, f), 'utf8'), choose: async () => { const l = await s.edits(x.game as any); return (await x.engine.fromStudio(x.game.id, (g) => s.take(g, l.map((o) => o.id), Object.fromEntries(l.map((o) => [o.id, o.seen]))))).files.join(); },
    state: () => s.state().connected.map((c) => [c.edited.join(), ...(c.models ? [c.models] : []), c.game].join('/')).join(), close: () => { s.stop(); return ''; }, open: async () => { s = await x.open(); return ''; },
  };
  const names = Object.keys(app), lua = await LuauState.createAsync(Object.fromEntries(names.map((n) => [`app_${n}`, app[n]])));
  const code = `${read('./json.luau')}
local app = { ${names.map((n) => `${n} = app_${n}`).join(', ')} }
local host = { json = json, encode = app.encode, fetch = function(u, k, m, b) local r = app.fetch(u, k, m, b) if r == "" then return nil end local at = string.find(r, "\\n", 1, true) return string.sub(r, at + 1), tonumber(string.sub(r, 1, at - 1)) end }
local function fake(...) ${read('./fake-studio.luau')} end
local env, calls, services, make = fake(host)
local p = {}
env.expose = function(t) for k, v in pairs(t) do p[k] = v end end
local function start() ${plugin.replace(/^-- [^\n]*\n/gm, '')}
expose({ tick = function() tick() end, edited = function() return table.concat(edited, ",") end, missing = function() return table.concat(missing, ",") end }) end
p.restart = function() start() end
setfenv(start, setmetatable(env, { __index = getfenv() }))
start()
local ok, err = xpcall(function() local Vector3 = env.Vector3 ${read('./studio-scenario.luau')} end, function(e) return tostring(e) .. "\\n" .. debug.traceback() end)
return if ok then "fine" else err`;
  const result = await (lua.loadstring(code, 'scenario', true) as any)(); s.stop();
  assert.equal(Array.isArray(result) ? result[0] : result, 'fine');
});

test('shapes go to Roblox several at a time, each one once, and slower when Roblox asks for that', async () => {
  const part = /-- uploads: start\n([\s\S]*?)-- uploads: end/.exec(read('../server/studio-plugin.luau').replaceAll('\r', ''))![1], lua = await LuauState.createAsync({});
  const out = await (lua.loadstring(`local clock, inside, pending = 0, false, {}
local function step() for i = #pending, 1, -1 do local co = pending[i] inside = true local ok, err = coroutine.resume(co) inside = false assert(ok, err) if coroutine.status(co) == "dead" then table.remove(pending, i) end end end
local task = { wait = function(n) if inside then local till = clock + (n or 0.01) repeat coroutine.yield() until clock >= till else clock += 0.01 local till = clock + (n or 0) - 0.01 step() while clock < till do clock += 0.01 step() end end end,
  spawn = function(f) local co, was = coroutine.create(f), inside inside = true local ok, err = coroutine.resume(co) inside = was assert(ok, err) if coroutine.status(co) ~= "dead" then table.insert(pending, co) end end }
local os = { clock = function() return clock end }
local calls, now, most, at, script, kept, said = {}, 0, 0, {}, {}, { ids = { old = 7 } }, {}
local plugin = { GetSetting = function() return nil end }
local Enum = { CreatorType = { Group = "Group" }, AssetCreatorType = { Group = "G", User = "U" }, CreateAssetResult = { Success = "Success" } }
local game = { CreatorType = "User", CreatorId = 0 }
local StudioService, ServerStorage, MARK = { GetUserId = function() return 42 end }, { GetAttribute = function() return "m" end }, "x"
local function progress(t) table.insert(said, t) end
local function get(path, q) if q.ids then for one in string.gmatch(q.ids, "[^,]+") do local k, v = string.match(one, "(.+):(%d+)") kept.ids[k] = tonumber(v) end return { ok = true } end return { ids = table.clone(kept.ids) } end
local AssetService = { CreateAssetAsync = function(_, o, kind, p) now += 1 most = math.max(most, now) table.insert(at, clock) task.wait(1) now -= 1 local bad = script[o.key] or table.remove(script, 1) script[o.key] = nil if bad == "error" then error("HTTP 429 (Too Many Requests)") elseif bad then return bad, nil end table.insert(calls, o.key) return "Success", 1000 + #calls end }
${part}
local function make(k) return function() return { key = k, Destroy = function() end } end end
local function run(list) return pcall(each, list, function(k) upload(k, k, "Mesh", make(k)) end) end
recall()
local list = {} for i = 1, 20 do list[i] = "shape" .. i end list[21], list[22], list[23] = "shape1", "shape1", "old"
assert(run(list)) remember() assert(most == 6, "six at a time: " .. most) assert(#calls == 20, "once each: " .. #calls) assert(clock < 6, "took " .. clock) assert(kept.ids.shape20 and kept.ids.old == 7 and uploads["old@42"] == 7, "the app keeps them")
-- Roblox asks to slow down: all wait, nothing is lost
local n, before = #calls, clock script = { "error" } list = {} for i = 1, 12 do list[i] = "more" .. i end at = {} assert(run(list)) assert(#calls == n + 12, "all of them in the end") assert(clock - before > 15 and clock - before < 25, "waited " .. clock - before) assert(string.find(said[1], "slow down"), said[1])
-- once more after a failure on the way, never after a no, and the ones under way are still remembered
n = #calls script = { "UploadFailed" } assert(run({ "again" })) assert(#calls == n + 1)
script = { "ModerationRejected" } local tries = #at local ok, err = run({ "bad" }) assert(not ok and string.find(err, "Roblox did not take bad: ModerationRejected"), err) assert(#at == tries + 1, "asked once") assert(uploads["bad@42"] == nil and going["bad@42"] == nil)
script = { bad = "ModerationRejected" } ok = run({ "bad", "good1", "good2" }) remember() assert(not ok and kept.ids.good1 and kept.ids.good2, "kept") assert(now == 0 and #pending <= 5, "none left behind")
return "fine"`, 'uploads', true) as any)(); assert.equal(Array.isArray(out) ? out[0] : out, 'fine');
});
test('only our plugin can read the games, and it can only read', async () => {
  const x = await setup(47_892), s = await x.open(); s.install(); const key = readFileSync(join(x.root, 'plugins', 'BrickForeman.lua'), 'utf8').match(/KEY = "(\w+)"/)![1], at = 'http://localhost:47892/games';
  const code = async (headers: Record<string, string>, method = 'GET') => (await fetch(at, { headers, method })).status;
  assert.deepEqual([await code({}), await code({ 'x-game-maker-key': 'a'.repeat(48) }), await code({ 'x-game-maker-key': key, origin: 'https://example.com' }), await code({ 'x-game-maker-key': key }, 'POST'), await code({ 'x-game-maker-key': key })], [403, 403, 403, 405, 200]);
  // A game built on Roblox: a copy of it on this PC gets nothing, its real place does.
  const sync = async (place: string) => (await fetch(`http://localhost:47892/sync?game=${mark}&place=${place}`, { headers: { 'x-game-maker-key': key } })).json() as any, mark = ((await (await fetch(at, { headers: { 'x-game-maker-key': key } })).json()) as any).games[0].id;
  assert.ok((await sync('0')).items); x.db.update('games', x.game.id, { roblox: JSON.stringify({ universe: 1, place: 200 }) }); assert.match((await sync('0')).error, /copy on your PC/); assert.ok((await sync('200')).items);
  const second = await x.open(); assert.match(second.state().problem, /port 47892/); second.stop(); s.remove(); assert.equal(s.installed(), false); s.stop();
});

test('the plugin from before the app was renamed is replaced, and a plugin of another copy is left alone', async () => {
  const x = await setup(47_894), at = (f: string) => join(x.root, 'plugins', f); let s = await x.open(); s.install(); s.stop(); const own = readFileSync(at('BrickForeman.lua'), 'utf8');
  rmSync(at('BrickForeman.lua')); writeFileSync(at('RobloxGameMaker.lua'), own); s = await x.open(); assert.ok(s.installed()); assert.ok(!existsSync(at('RobloxGameMaker.lua'))); s.stop();
  rmSync(at('BrickForeman.lua')); writeFileSync(at('RobloxGameMaker.lua'), own.replace(/KEY = "\w+"/, 'KEY = "other"')); s = await x.open(); assert.equal(s.installed(), false); assert.ok(existsSync(at('RobloxGameMaker.lua'))); s.stop();
});

test('the game\'s own place carries its mark, stays new until the owner saves it, and is never built over after that', async () => {
  const x = await setup(47_893), s = await x.open(), file = await s.place(x.game); assert.equal(dirname(file), x.game.path);
  writeFileSync(join(x.root, 'data', 'builds', 'copy.txt'), ''); const before = readFileSync(file); assert.ok(before.includes('GameMakerGame'));
  const project = join(x.game.path, 'default.project.json'), p = JSON.parse(readFileSync(project, 'utf8')); p.tree.Workspace.Coin = { $className: 'Part' }; writeFileSync(project, JSON.stringify(p)); await commitAll(x.game.path, 'coin');
  assert.ok(s.untouched(x.game)); writeFileSync(`${file}.lock`, ''); await s.place(x.game); assert.deepEqual(readFileSync(file), before, 'open in Studio: left alone'); rmSync(`${file}.lock`); await s.place(x.game); assert.notDeepEqual(readFileSync(file), before, 'what was approved since is in it');
  // Then the app left the project it built from next to the note, with full paths in it.
  const note = join(x.root, 'data', 'builds', `place-${x.game.id}.print`), first = note.replace('.print', '.project.json'); writeFileSync(first, JSON.stringify(markedProject(x.game.path)).replaceAll('"game/', `"${x.game.path.replaceAll('\\', '/')}/`)); execFileSync(findRojo()!, ['build', first, '-o', join(x.game.path, `${basename(x.game.path)}.rbxl`)], { stdio: 'ignore', windowsHide: true }); rmSync(note); assert.ok(!s.untouched(x.game)); await s.lookBack(); assert.ok(s.untouched(x.game), 'recognized from before this was written down');
  writeFileSync(file, 'the owner saved this'); assert.ok(!s.untouched(x.game)); assert.equal(await s.place(x.game), file); assert.equal(readFileSync(file, 'utf8'), 'the owner saved this');
  assert.equal(execFileSync('git', ['-C', x.game.path, 'status', '--porcelain'], { encoding: 'utf8' }), '', 'the place is not part of the game files'); s.stop();
});

test('models: moved, turned and mirrored parts, pictures, and clear refusals', () => {
  const at = (node: object) => readGlb(model({ node })), p = at({ translation: [5, 0, 0], scale: [2, 1, 1] }).pieces[0];
  assert.deepEqual(p.at.map((v) => Math.round(v * 100)), [500, 154, 0]); assert.deepEqual(p.pivot.map((v) => Math.round(v * 100)), [0, -154, 0]);
  const plain = at({}), mirror = at({ scale: [-1, 1, 1] }), first = (m: ReturnType<typeof at>) => m.meshes.get(m.pieces[0].key)!; assert.deepEqual(first(plain).tris, [0, 1, 2]); assert.deepEqual(first(mirror).tris, [0, 2, 1]); assert.deepEqual(first(mirror).normals.slice(0, 3).map((v) => v + 0), [0, 0, 1]);
  const turned = first(at({ rotation: [0, Math.SQRT1_2, 0, Math.SQRT1_2] })); assert.deepEqual(turned.normals.slice(0, 3).map(Math.round).map((v) => v + 0), [1, 0, 0]);
  const px = Array.from({ length: 3 * 3 * 4 }, (_, i) => i * 37 & 255); for (const f of [0, 1, 2]) assert.deepEqual([...decodePng(png(3, 3, px, f)).rgba], px);
  assert.throws(() => readGlb(Buffer.from('nope'.repeat(9))), /not a \.glb/); assert.throws(() => readGlb(glb({ extensionsRequired: ['KHR_draco_mesh_compression'] }, Buffer.alloc(0))), /without compression/);
  assert.throws(() => readPlace('<roblox><Item class="Folder"></roblox>'), /cannot read/); assert.ok(existsSync(new URL('../server/vendor/jpeg-decoder.cjs', import.meta.url)));
});

test('a list beside a model says where its parts go, and every mistake in it is named', async () => {
  const pieces = readGlb(kit(['Car_Hood', 'Body_Shell', 'Extra'], ['Paint', 'Glass.001'])).pieces, home = 'ReplicatedStorage.Assets.Parts', read = (v: object) => arrange('Car.parts.json', readParts('Car.parts.json', JSON.stringify(v)), pieces);
  const good = { materials: { Paint: { material: 'SmoothPlastic', color: 'ff0000', attributes: { Paint: true } }, Glass: { material: 'Glass', transparency: 0.6 } }, models: [{ name: 'Car', in: 'ReplicatedStorage.Assets.Vehicles', attributes: { EngineMount: { at: [1, 2, 3], turn: [0, 90, 0] }, Doors: 2 }, parts: [{ object: 'Body_Shell', collision: 'precise' }] }, { name: 'Car_Hood', in: home, object: 'Car_Hood', collision: 'none' }], leave_out: ['Extra'] };
  const [car, hood] = read(good); assert.equal(whereTo([car, hood]), '1 model in ReplicatedStorage.Assets.Vehicles and 1 in ReplicatedStorage.Assets.Parts'); assert.deepEqual(car.attributes, { EngineMount: ['cf', [1, 2, 3, 0, 0, 1, 0, 1, 0, -1, 0, 0]], Doors: ['is', 2] });
  assert.deepEqual(car.models.map((m) => [m.name, m.pieces.map((p) => [p.name, p.shape, p.collide])]), [['Body_Shell', [['Main', 'PreciseConvexDecomposition', true], ['Piece2', 'PreciseConvexDecomposition', true]]]]);
  assert.deepEqual(hood.pieces.map((p) => [p.name, p.material, p.transparency, p.collide, p.attributes]), [['Main', 'SmoothPlastic', 0, false, { Material: ['is', 'Paint'], Paint: ['is', true] }], ['Piece2', 'Glass', 0.6, false, { Material: ['is', 'Glass'] }]]); assert.deepEqual(hood.pieces[0].color, [1, 0, 0]);
  const m = (o: object) => ({ name: 'A', in: home, object: 'Car_Hood', ...o }), fails = (v: object, why: RegExp) => assert.throws(() => read(v), why);
  assert.throws(() => read({ models: [m({ in: 'Workspace.Cars' }), m({ name: 'B', object: 'Nope' })], materials: { Pant: { color: 'red' } } }), (e: any) => /"in" is a folder/.test(e.message) && /no object "Nope"/.test(e.message) && /Body_Shell, Extra/.test(e.message) && /no material Pant/.test(e.message) && /six digits/.test(e.message), 'all at once');
  fails({ models: [m({}), m({})] }, /twice/); fails({ models: [m({ in: 'ReplicatedStorage.Models' })] }, /belongs to the app/); fails({ models: [m({ collision: 'soft' })] }, /"collision" is one of/); fails({ models: [m({ attributes: { GameMakerModel: 'x' } })] }, /cannot be the name/); fails({ models: [m({ parts: [] })] }, /either "object"/); fails({ models: [] }, /needs "models"/); assert.throws(() => readParts('x', '{'), /not valid JSON/);
  const root = mkdtempSync(join(tmpdir(), 'rgm-')), at = join(root, 'Assets', 'Models', 'Car'); cleanup.push(() => rmSync(root, { recursive: true, force: true })); mkdirSync(at, { recursive: true }); writeFileSync(join(at, 'Car.glb'), kit(['Car_Hood'], ['Paint'])); const before = gameModels(root)[0].key; assert.equal(placeable(root).size, 1);
  writeFileSync(join(at, 'Car.parts.json'), JSON.stringify({ models: [m({})] })); assert.notEqual(gameModels(root)[0].key, before, 'another version of it'); assert.ok(inParts(gameModels(root)[0])); assert.equal(placeable(root).size, 0, 'code puts it together');
});

test('places say which lighting they use, so Studio does not take them for old ones', async () => {
  const x = await setup(47_897), s = await x.open(), file = join(x.game.path, 'default.project.json'), before = readFileSync(file, 'utf8'), builds = join(x.root, 'data', 'builds'), light = (project: string, built = false) => { const out = built ? project : join(x.root, 'light.rbxlx'); if (!built) execFileSync(findRojo()!, ['build', project, '-o', out], { stdio: 'ignore', windowsHide: true }); return [...readFileSync(out, 'utf8').matchAll(/name="(LightingStyle|PrioritizeLightingQuality|Technology|Brightness)">(\w+)</g)].map((m) => `${m[1]}=${m[2]}`).sort(); };
  await s.place(x.game); assert.deepEqual(readdirSync(builds).filter((f) => f.endsWith('.build')), [], 'nothing is left behind'); const now = ['Brightness=2', 'LightingStyle=0', 'PrioritizeLightingQuality=true', 'Technology=4']; await outside(x.game.path, join(builds, 'l'), withLighting(markedProject(x.game.path)), async (f) => assert.deepEqual(light(f), now));
  assert.ok(existsSync(await x.engine.testPlace(x.game.id))); const made = await (x.engine as any).buildLit(x.game.path, join(x.root, 'made.rbxlx')); assert.deepEqual(light(made, true), now); assert.ok(!existsSync(join(x.root, 'made.project.json')), 'the copy is cleared away'); assert.equal(readFileSync(file, 'utf8'), before, 'the game itself is not changed'); s.stop();
  const own = (p: object) => withLighting({ tree: { Lighting: { $properties: p } } }).tree.Lighting.$properties; assert.deepEqual(own({ Technology: 'Voxel' }), { Technology: 'Voxel' }); assert.deepEqual(own({ LightingStyle: 'Soft' }), { LightingStyle: 'Soft', Technology: 'Future' }, 'what the game chose stays'); assert.equal(withLighting({ tree: {} }).tree.Lighting.$properties.LightingStyle, 'Realistic');
  writeFileSync(file, '{ broken'); await assert.rejects(x.engine.testPlace(x.game.id), /does not build/);
});

test('parts stand where the project file says, however it says it', async () => {
  const x = await setup(47_899), file = join(x.game.path, 'default.project.json'), p = JSON.parse(readFileSync(file, 'utf8')), part = ($properties: object) => ({ $className: 'Part', $properties }), out = join(x.root, 'at.rbxlx');
  assert.deepEqual(p.tree.Workspace.Baseplate.$properties.CFrame.slice(0, 3), [0, -8, 0]); Object.assign(p.tree.Workspace, { A: part({ Position: [1, 2, 3] }), B: part({ Position: { Vector3: [4, 5, 6] }, Orientation: [0, 90, 0] }), C: part({ CFrame: [7, 8, 9, 1, 0, 0, 0, 1, 0, 0, 0, 1] }), D: { $className: 'Folder', E: part({ Rotation: [90, 0, 0] }) } }); writeFileSync(file, JSON.stringify(p));
  const w = markedProject(x.game.path).tree.Workspace, cf = (n: any) => n.$properties.CFrame; assert.deepEqual(cf(w.A), [1, 2, 3, 1, 0, 0, 0, 1, 0, 0, 0, 1]); assert.deepEqual(cf(w.B), [4, 5, 6, 0, 0, 1, 0, 1, 0, -1, 0, 0]); assert.deepEqual(cf(w.C).slice(0, 3), [7, 8, 9]); assert.deepEqual(cf(w.D.E), [0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 1, 0]); assert.equal(w.A.$properties.Position, undefined);
  await (x.engine as any).buildLit(x.game.path, out); const made = readFileSync(out, 'utf8'); assert.match(made, /<CoordinateFrame name="CFrame">\s*<X>1<\/X>\s*<Y>2<\/Y>\s*<Z>3<\/Z>/); assert.ok(!made.includes('name="Position"'));
});

test('the rules a game has for its file names count when it is built from elsewhere, and its folder is only linked', async () => {
  const x = await setup(47_901), dir = x.game.path, file = join(dir, 'default.project.json'), p = JSON.parse(readFileSync(file, 'utf8')), put = (f: string) => { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), `return "${f}"`); };
  for (const f of ['src/client/Hud.local.luau', 'src/client/deep/Menu.local.luau', 'src/server/Old.legacy.luau', 'src/shared/Skip.luau', 'src/shared/Keep.luau', 'src/shared/Odd.local.luau']) put(f);
  p.syncRules = [{ pattern: '*.local.luau', use: 'clientScript', suffix: '.local.luau', exclude: 'src/shared/**' }, { pattern: 'src/server/*.legacy.luau', use: 'legacyServerScript', suffix: '.legacy.luau' }]; p.globIgnorePaths = ['src/shared/Skip.luau']; writeFileSync(file, JSON.stringify(p));
  const kinds = (f: string) => [...readFileSync(f, 'utf8').matchAll(/<Item class="(\w*Script)"[^>]*>\s*<Properties>(?:(?!<\/Properties>)[^])*?<string name="Name">([^<]*)</g)].map((m) => `${m[1]} ${m[2]}`).sort();
  const own = join(x.root, 'own.rbxlx'); execFileSync(findRojo()!, ['build', file, '-o', own], { stdio: 'ignore', windowsHide: true }); const want = kinds(own); for (const k of ['LocalScript Hud', 'LocalScript Menu', 'Script Old', 'ModuleScript Keep']) assert.ok(want.includes(k), k); assert.ok(!want.some((k) => /Skip/.test(k)));
  const out = join(x.root, 'away.rbxlx'); await (x.engine as any).buildLit(dir, out); assert.deepEqual(kinds(out), want, 'the same as next to the game'); assert.ok(!existsSync(`${out}.build`));
  // A link left by a crash is taken away, never what it leads to.
  mkdirSync(`${out}.build`); symlinkSync(dir, join(`${out}.build`, 'game'), 'junction'); await assert.rejects(outside(dir, out, p, async () => { throw new Error('stopped'); }), /stopped/); assert.ok(!existsSync(`${out}.build`)); assert.ok(existsSync(join(dir, 'src/client/deep/Menu.local.luau'))); assert.deepEqual(kinds(out), want);
});
