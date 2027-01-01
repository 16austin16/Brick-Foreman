// Map changes handed in as files: what gets through, and that they reach the test copy.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { checkMap, keepWork, mapChanges, MAPS, returned } from '../server/mapchange.ts';
import { runLuau } from '../server/luau.ts';
import { placeScript, placeWork } from '../server/testplace.ts';

const root = mkdtempSync(join(tmpdir(), 'rgm-')); after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
const game = (files: Record<string, string>) => { const d = mkdtempSync(join(root, 'g')); for (const [f, t] of Object.entries(files)) { mkdirSync(dirname(join(d, f)), { recursive: true }); writeFileSync(join(d, f), t); } return d; };

test('a file computes its map change from other files of the project', async () => {
  const d = game({ [`${MAPS}/01-Hills.luau`]: `local shape = require("tools/hills/shape") local n = 0 for _ in string.gmatch(read("tools/hills/ground.csv"), "\\n") do n += 1 end print("noise")
    local rows = {} for z = 1, 9 do rows[z] = {} for x = 1, 5 do rows[z][x] = if x == 1 then false else shape(x, z) + n end end
    return { about = "Hills \\"west\\"\\nof the city.", changes = { { op = "heights", corner = { 0, 0 }, step = 8, base = -4, material = "Grass", under = "Rock", rows = rows }, { op = "remove", path = { "Workspace", "Shop v1.2" }, near = vector.create(1, 2, 3) } } }`,
    'tools/hills/shape.luau': 'return function(x, z) return math.sin(x) * 10 + 20 end', 'tools/hills/ground.csv': 'a\nb\n', [`${MAPS}/02-Paint.luau`]: 'return { about = "Sand.", changes = { { op = "repaint", from_corner = { 10, 0, 0 }, to_corner = { 0, 50, 90 }, from = "Grass", material = "Sand" } } }' });
  const [a, b] = await mapChanges(d); assert.deepEqual([a.name, a.about, a.says], ['01-Hills', 'Hills "west"\nof the city.', 'changes the ground in 1 step, removes 1 thing']);
  assert.equal(a.changes[0].rows[8][0], false); assert.ok(Math.abs(a.changes[0].rows[8][1] - (Math.sin(2) * 10 + 22)) < 1e-4); assert.deepEqual(a.changes[1], { op: 'remove', path: ['Shop v1.2'], near: [1, 2, 3] }); assert.deepEqual(b.changes[0].lo, [0, 0, 0]);
  const s = placeScript(placeWork('Hills', [], [], false, undefined, [a])); assert.ok(!s.includes('__MAPS__') && s.includes('"name":"01-Hills"') && s.includes('ReadVoxels'));
});
test('a plan is worked out once, also after a new start, and again when a file it uses changed', async () => {
  const shelf = join(root, 'worked'), f = `${MAPS}/01-A.luau`, d = game({ [f]: 'return { n = require("tools/n") }', 'tools/n.luau': 'return 5' }), none = { get: () => undefined }; keepWork(shelf);
  const [a, b] = await Promise.all([returned(d, f, none), returned(d, f, none)]); assert.deepEqual([a.value, b.value], [{ n: 5 }, { n: 5 }]); const [file] = readdirSync(shelf); assert.equal(readdirSync(shelf).length, 1);
  writeFileSync(join(shelf, file), '{"n":6}'); assert.equal((await returned(d, f, none)).value.n, 6, 'taken from there'); writeFileSync(join(shelf, file), '{"n":'); assert.equal((await returned(d, f, none)).value.n, 5, 'cut off: worked out again'); assert.equal(readFileSync(join(shelf, file), 'utf8'), '{"n":5}');
  writeFileSync(join(d, 'tools/n.luau'), 'return 7'); assert.equal((await returned(d, f, none)).value.n, 7); writeFileSync(join(d, f), 'error("no")'); await assert.rejects(returned(d, f, none), /no/); assert.equal(readdirSync(shelf).length, 2, 'a mistake is not kept');
});
test('the ground is built the same however often Studio gets to draw in between', async () => {
  const ground = await runLuau(await WORLD(), []); assert.ok(ground.ok, ground.text); const [all, few, waits] = ground.text.trim().replace(/^Returned: /, '').split('|'); assert.equal(all, few); assert.match(waits, /^\d+ 0$/); assert.ok(parseInt(waits) > 3, waits);
});
test('a game can have more map changes than are kept in memory, however often and by how many they are read', async () => {
  const many = (n: number, of: string) => game(Object.fromEntries(Array.from({ length: n }, (_, i) => [`${MAPS}/${String(i + 1).padStart(2, '0')}-${of}.luau`, `return { about = "${of} ${i + 1}.", changes = { { op = "part", name = "P", at = { ${i}, 0, 0 }, size = { 1, 1, 1 } } } }`]))), a = many(77, 'A'), b = many(70, 'B');
  const right = async (d: string, n: number, of: string) => { const l = await mapChanges(d); assert.equal(l.length, n); l.forEach((m, i) => assert.deepEqual([m.name, m.about, m.changes[0].cf[0]], [`${String(i + 1).padStart(2, '0')}-${of}`, `${of} ${i + 1}.`, i])); };
  for (let k = 0; k < 3; k++) await right(a, 77, 'A'); await Promise.all([right(a, 77, 'A'), right(b, 70, 'B'), right(a, 77, 'A'), right(b, 70, 'B')]); await right(a, 77, 'A'); await right(b, 70, 'B');
});
/** map-apply.luau with a stand-in for Roblox's terrain, once with a clock that runs and once with one that stands still. */
const WORLD = async () => `local air = "Air"
local function world(tick)
  local cells, waits, now = {}, 0, 0
  local V = { new = function(x, y, z) return { X = x, Y = y, Z = z } end }
  local terrain = { ReadVoxels = function(_, r) local m, o = {}, {} for x = r.a.X, r.b.X - 1, 4 do local mx, ox = {}, {} for y = r.a.Y, r.b.Y - 1, 4 do local my, oy = {}, {} for z = r.a.Z, r.b.Z - 1, 4 do local c = cells[x .. "," .. y .. "," .. z] table.insert(my, if c then c[1] else if y < 8 then "Sand" else air) table.insert(oy, if c then c[2] else if y < 8 then 1 else 0) end table.insert(mx, my) table.insert(ox, oy) end table.insert(m, mx) table.insert(o, ox) end return m, o end,
    WriteVoxels = function(_, r, _, m, o) for i, mx in m do for j, my in mx do for k, v in my do cells[(r.a.X + i * 4 - 4) .. "," .. (r.a.Y + j * 4 - 4) .. "," .. (r.a.Z + k * 4 - 4)] = { v, o[i][j][k] } end end end end }
  local marks = {}
  local store = { GetAttribute = function() return nil end, SetAttribute = function(_, k, v) marks[k] = v end }
  local game = { GetService = function(_, n) return if n == "Workspace" then { Terrain = terrain } elseif n == "HttpService" then { JSONDecode = function() return {} end, JSONEncode = function(_, t) return t end } else store end }
  local Enum = { Material = setmetatable({}, { __index = function(_, k) return k end }) }
  local Vector3, Region3, task, os = V, { new = function(a, b) return { a = a, b = b } end }, { wait = function() waits += 1 end }, { clock = function() now += tick return now end }
  local apply = (function() ${readFileSync(new URL('../server/map-apply.luau', import.meta.url), 'utf8').replace('__STORE__', 'return function() end')}
  end)()
  local rows = {} for z = 1, 40 do rows[z] = {} for x = 1, 60 do rows[z][x] = if x == 9 and z == 9 then false else 20 + math.sin(x / 5) * 12 + z / 3 end end
  local list = {} for i = 1, 3 do table.insert(list, { op = "heights", corner = { i * 50, 3 }, step = 8, base = -4, material = "Grass", under = "Rock", mode = if i == 2 then "raise" else nil, rows = rows }) end
  local told = 0 apply({ name = "01-A", key = "k", changes = list }, function(p) assert(p >= told and p <= 1) told = p end) assert(marks.GameMakerMaps["01-A"] == "k")
  local keys = {} for k in cells do table.insert(keys, k) end table.sort(keys) local sum, n = 0, 0 for i, k in keys do local c = cells[k] sum = (sum * 31 + #c[1] * 7 + math.floor(c[2] * 1000) + i) % 1000000007 n += 1 end
  return n .. " " .. sum, waits
end
local a, w = world(0.05) local b, none = world(0)
return a .. "|" .. b .. "|" .. w .. " " .. none`;
test('what does not fit is said clearly, and nothing outside the project is read', async () => {
  for (const [files, why] of [[{ [`${MAPS}/Hills.luau`]: 'return 1' }, /name it like 01-Hills/], [{ [`${MAPS}/01-A.luau`]: 'return { about = "x", changes = { { op = "fill" } }' }, /01-A\.luau: .*(Expected|expected)/], [{ [`${MAPS}/01-A.luau`]: 'return require("../../secret")' }, /not in the project/], [{ [`${MAPS}/01-A.luau`]: 'return { about = "x", changes = { print } }' }, /a function cannot be part/], [{ [`${MAPS}/01-A.luau`]: 'return { about = "x", changes = { { op = "part", name = "a", at = { 0 / 0, 0, 0 }, size = { 1, 1, 1 } } } }' }, /not a real number/]] as [Record<string, string>, RegExp][]) await assert.rejects(mapChanges(game(files)), why);
  const bad = (c: any, why: RegExp) => assert.throws(() => checkMap('f', { about: 'x', changes: [c] }), why), at = [0, 0, 0], size = [4, 4, 4];
  bad({ op: 'run', code: 'x' }, /"op" is one of/); bad({ op: 'fill', at, size, material: 'Neon' }, /"material" is one of Asphalt/); bad({ op: 'fill', at, size, material: 'Grass', extra: 1 }, /does not know "extra"/); bad({ op: 'remove', path: 'Workspace' }, /inside Workspace/); bad({ op: 'set', path: 'A', properties: { Source: 'x' } }, /cannot set "Source"/);
  bad({ op: 'heights', corner: [0, 0], step: 5, base: 0, material: 'Grass', rows: [[1, 1], [1, 1]] }, /"step" is/); bad({ op: 'heights', corner: [0, 0], step: 4, base: 5, material: 'Grass', rows: [[1, 1], [1, 1]] }, /below every height/); bad({ op: 'heights', corner: [0, 0], step: 4, base: 0, material: 'Grass', rows: [[1, 1], [1]] }, /same length/); bad({ op: 'move', path: 'A', by: at, at }, /only "by"/); bad({ op: 'fill', at, size: [2000, 2000, 2000], material: 'Rock' }, /too much ground/);
  bad({ op: 'remove', path: 'ServerStorage' }, /inside ServerStorage/); bad({ op: 'remove', path: 'Lighting.Sky' }, /cannot reach Lighting; a path starts with Workspace, ServerStorage/);
  const kept = checkMap('f', { about: 'x', changes: [{ op: 'move', path: 'ServerStorage.Decor.Snow', near: [1, 2, 3], by: [0, 1, 0] }, { op: 'remove', path: 'Workspace.Lighting.Lamp' }] }); assert.deepEqual(kept.changes, [{ op: 'move', path: ['Decor', 'Snow'], root: 'ServerStorage', near: [1, 2, 3], by: [0, 1, 0] }, { op: 'remove', path: ['Lighting', 'Lamp'] }]); assert.match(kept.says, /removes 1 thing\. Some of it is stored away \(ServerStorage\)/);
  assert.throws(() => checkMap('f', { changes: [] }), /must return/); assert.deepEqual(checkMap('f', { about: 'x', changes: [{ op: 'fill', at, size, material: 'Air', turn: 90 }] }).changes[0].cf, [0, 0, 0, 0, 0, 1, 0, 1, 0, -1, 0, 0]);
});
