// What helps agents with maps and roads: the fault finder, driving a route, whole test files, and shapes as files.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { driveRoute, report } from '../server/driving.ts';
import { changed, faultsInWords, findFaults, tiles } from '../server/faults.ts';
import { runLuau } from '../server/luau.ts';
import type { MapChange } from '../server/mapchange.ts';
import { checkMap } from '../server/mapchange.ts';
import { placeScript, placeWork, withModels, type Stands } from '../server/testplace.ts';
import { testFile } from '../server/testfile.ts';

const root = mkdtempSync(join(tmpdir(), 'rgm-')); after(() => rmSync(root, { recursive: true, force: true }));
const text = (s: string) => [{ type: 'text' as const, text: s }], map = (name: string, key: string, changes: any[]): MapChange => ({ name, key, changes, about: 'a', says: 's' });

test('the Luau that Studio gets has no mistakes in its writing', async () => {
  const files = ['find-faults.luau', 'drive-route.luau', 'map-apply.luau', 'arrange.luau', 'test-place.luau'].map((f) => ({ path: f, text: readFileSync(new URL(`../server/${f}`, import.meta.url), 'utf8').replace('__ASK__', '"{}"').replace('__STORE__', '').replace('__WORK__', '"{}"').replace(/__(MAPS|ARRANGE|ANIMATE)__/g, '') }));
  const r = await runLuau('return 1', files, 20); assert.ok(r.ok, r.text);
});
/** Runs real scripts of the app in a small Roblox. `check` is Luau that says what has to be true. */
const inWorld = async (check: string) => { const read = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');
  const r = await runLuau(`local json = (function() ${read('./json.luau')}\nreturn json end)()\nlocal w = (function(...) ${read('./mini-world.luau')}\nend)(json)
local game, workspace, Vector3, CFrame, Color3, Instance, Content, Enum, task, print, warn, services, make, said = w.game, w.workspace, w.Vector3, w.CFrame, w.Color3, w.Instance, w.Content, w.Enum, w.task, w.print, w.warn, w.services, w.make, w.said
local typeof = typeof or type local rs, ss = services.ReplicatedStorage, services.ServerStorage
local function near(a, b, what) assert((a - b).Magnitude < 0.01, (what or "") .. " " .. a.X .. ", " .. a.Y .. ", " .. a.Z .. " and not " .. b.X .. ", " .. b.Y .. ", " .. b.Z) end
local function at(path) local x = workspace for _, n in string.split(path, ".") do x = x and x:FindFirstChild(n) end return x end
${check}\nreturn "fine"`, []); assert.ok(r.ok && r.text.includes('Returned: fine'), r.text); };
const copies = (...changes: any[]) => checkMap('f', { about: 'Rails.', changes }), RAIL = 'ReplicatedStorage.Assets.GuardRail.Beam';
test('a map change copies one of the game\'s models, longer and tilted, and the copy belongs to the map', async () => {
  const c = copies({ op: 'copy', path: RAIL, at: [100, 20, 50], turn: [30, 90, 0], scale: [1, 1, 1.5], name: 'Rail1', properties: { CastShadow: false, CanCollide: false, Color: [255, 0, 0] } }, { op: 'copy', path: RAIL, at: [0, 0, 0] }, { op: 'copy', path: 'ReplicatedStorage.Models.Sign', at: [5, 0, 0], scale: 2 });
  assert.equal(c.says, 'copies 3 things', 'a copy is not stored away'); assert.deepEqual([c.changes[0].scale, c.changes[1].scale, c.changes[2].scale], [[1, 1, 1.5], undefined, [2, 2, 2]]);
  const apply = readFileSync(new URL('../server/map-apply.luau', import.meta.url), 'utf8').replace('__STORE__', 'return function() end'), run = (changes: any[], undo = 'nil') => `apply(json.decode([==[${JSON.stringify({ name: '01-Rails', key: 'k', changes })}]==]), nil, ${undo})`;
  await inWorld(`local apply = (function() ${apply}\nend)()
    local folder = make("Folder", "GuardRail", make("Folder", "Assets", rs)) local beam = make("Model", "Beam", folder) beam:SetAttribute("GameMakerModel", "old") beam:SetAttribute("Side", "left")
    local steel = make("MeshPart", "Main", beam) steel:SetAttribute("GameMakerPiece", true) steel.Size = Vector3.new(0.3, 1.6, 16) steel.CFrame = CFrame.new(0.15, 2.1, 0) steel.PivotOffset = CFrame.new(-0.15, -2.1, 0)
    local cap = make("MeshPart", "Piece2", beam) cap.Size = Vector3.new(4, 1, 1) cap.CFrame = CFrame.new(0, 2, 8, 0, 0, 1, 0, 1, 0, -1, 0, 0) -- lies along the beam, turned by 90 degrees
    local sign = make("Model", "Sign", make("Folder", "Models", rs)) local board = make("Part", "Board", sign) board.Size = Vector3.new(1, 2, 3) board.CFrame = CFrame.new(0, 4, 0, 0.8, 0.6, 0, -0.6, 0.8, 0, 0, 0, 1)
    local undo = {} ${run(c.changes, 'function(f) table.insert(undo, f) end')}
    local new = at("MapChanges.01-Rails.Rail1") local main, side = new:FindFirstChild("Main"), new:FindFirstChild("Piece2") near(new:GetPivot().Position, Vector3.new(100, 20, 50), "pivot")
    near(main.Size, Vector3.new(0.3, 1.6, 24), "longer") for _, x in { main, side } do assert(x.CastShadow == false and x.CanCollide == false and x.Color[1] == 1, "its own properties, in every part") end assert(steel.CastShadow ~= false and steel.CanCollide ~= false and at("MapChanges.01-Rails.Beam.Main").CastShadow ~= false, "only this copy") near(side.Size, Vector3.new(6, 1, 1), "the turned piece gets longer along the beam, which is its own X")
    local p = new:GetPivot() near(p:ToObjectSpace(main.CFrame).Position, Vector3.new(0.15, 2.1, 0), "beam") near(p:ToObjectSpace(side.CFrame).Position, Vector3.new(0, 2, 12), "its end") near(main:GetPivot().Position, p.Position, "its own pivot")
    near((main.CFrame * CFrame.new(0, 0, 12)).Position, Vector3.new(100 + 2.1 * 0.5 + 12 * math.cos(math.rad(30)), 20 + 2.1 * math.cos(math.rad(30)) - 12 * 0.5, 50 - 0.15), "where the end of the rail stands")
    assert(new:GetAttribute("GameMakerModel") == nil and main:GetAttribute("GameMakerPiece") == nil and new:GetAttribute("Side") == "left", "belongs to the map") near(steel.Size, Vector3.new(0.3, 1.6, 16), "the model stays") assert(beam:GetAttribute("GameMakerModel") == "old")
    assert(at("MapChanges.01-Rails.Beam"), "keeps its name") near(at("MapChanges.01-Rails.Sign.Board").Size, Vector3.new(2, 4, 6), "evenly, also when tilted")
    for i = #undo, 1, -1 do undo[i]() end assert(at("MapChanges") == nil, "and back")
    local function no(f, why) local ok, e = pcall(f) assert(not ok and string.find(e, why, 1, true), tostring(e)) assert(at("MapChanges") == nil, "nothing half done") end
    no(function() ${run(copies({ op: 'copy', path: RAIL, at: [0, 0, 0] }, { op: 'copy', path: 'ReplicatedStorage.Models.Sign', at: [0, 0, 0], scale: [1, 1, 2] }).changes)} end, "Sign has pieces in it that stand at an angle")
    no(function() ${run(copies({ op: 'copy', path: 'ReplicatedStorage.Assets.Lamp', at: [0, 0, 0] }).changes)} end, "Assets.Lamp is not in this place. If it is one of the game's models, add that model first")
    no(function() ${run(copies({ op: 'remove', path: RAIL }).changes)} end, "A map change can only copy it") make("ModuleScript", "Code", sign):SetAttribute("GameMakerPath", "x") no(function() ${run(copies({ op: 'copy', path: 'ReplicatedStorage.Models.Sign', at: [0, 0, 0] }).changes)} end, "must not run twice")`);
  for (const [scale, why] of [[0, /"scale" is a number/], [[1, 2], /"scale" is a number/], [[1, -1, 1], /"scale"/], ['big', /"scale"/]] as const) assert.throws(() => copies({ op: 'copy', path: RAIL, at: [0, 0, 0], scale }), why);
  for (const [properties, why] of [[{ Size: [1, 1, 1] }, /gets "scale" instead/], [{ Name: 'x' }, /gets "name" instead/], [{}, /is empty/], [{ CastShadow: 1 }, /true or false/], ['no', /is a table/]] as const) assert.throws(() => copies({ op: 'copy', path: RAIL, at: [0, 0, 0], properties }), why);
  assert.deepEqual(changed([map('01-R', 'a', c.changes.slice(1, 2))], [], [], []).boxes, [[-10, -10, 10, 10]], 'the fault finder looks there');
  assert.deepEqual(changed([map('01-S', 'a', [{ op: 'store', id: '1', scale: 1, cf: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1] }])], [], [], []).boxes, [[-10, -10, 10, 10]], 'and at things from the store');
});
test('a test copy has the models a map change copies, also those the owner has not added yet', async () => {
  const piece = (key: string, name: string) => ({ key, name, at: [0.15, 2.1, 0], pivot: [-0.15, -2.1, 0], color: [1, 1, 1], material: 'Metal', transparency: 0, doubleSided: false, collide: true, attributes: {}, maps: {}, shape: 'Box' });
  const stands = (v: string): Stands => ({ url: 'u', key: 'k', placed: [], shelf: [{ name: 'Sign', key: 'sign' }], parts: [{ name: 'GuardRail', file: `f${v}`, key: `rail${v}`, to: [['ReplicatedStorage', 'Assets', 'GuardRail', 'Beam']] }], models: { [`f${v}`]: { folder: 'x', groups: [{ path: ['ReplicatedStorage', 'Assets', 'GuardRail'], name: 'Beam', attributes: {}, pieces: [piece(`beam${v}`, 'Main')], models: [] }] }, sign: { folder: 'x', pieces: [piece('board', 'Board')] } } as any });
  const steps = [{ name: '01-Rails', key: 'a', changes: copies({ op: 'copy', path: RAIL, at: [0, 0, 100], scale: [1, 1, 2] }, { op: 'copy', path: 'ReplicatedStorage.Models.Sign', at: [9, 0, 0] }, { op: 'copy', path: `${RAIL}.Main`, at: [0, 0, 0], name: 'Piece' }).changes }, { name: '02-Post', key: 'b', changes: copies({ op: 'part', name: 'Post', at: [0, 0, 0], size: [1, 1, 1] }).changes }];
  const work = (v: string, n = 2) => { const s = stands(v); return placeWork(`V${v}`, [], [], false, s, steps.slice(0, n).map((m) => ({ ...m, key: withModels(m, s) }))); }; assert.deepEqual(work('1').maps.map((m) => m.key), ['a rail1 sign', 'b']);
  const named = { ...work('1'), maps: work('1').maps.map(({ name, key }) => ({ name, key })) };
  await inWorld(`services.sizes = { beam1 = Vector3.new(0.3, 1.6, 16), beam2 = Vector3.new(0.3, 1.6, 10) } services.answer = function(url) return services[string.match(url, "next=(.+)$")] end
    local old = make("Model", "Beam", make("Folder", "GuardRail", make("Folder", "Assets", rs))) old:SetAttribute("GameMakerModel", "rail0") make("MeshPart", "Main", old)
    ;(function() ${placeScript(work('1'), { url: 'u', key: 'k' })}\nend)()
    local function ready() assert(ss:GetAttribute("BrickForemanReady") == "ok", tostring(ss:GetAttribute("BrickForemanReady")) .. table.concat(said, "\\n")) end ready()
    local function main() return at("MapChanges.01-Rails.Beam.Main") end near(main().Size, Vector3.new(0.3, 1.6, 32), "the new version, not the one in the place") near(main().CFrame.Position, Vector3.new(0.15, 2.1, 100)) assert(at("MapChanges.01-Rails.Sign.Board") and at("MapChanges.01-Rails.Piece") and at("MapChanges.02-Post.Post"))
    local shelf = rs:FindFirstChild("Assets"):FindFirstChild("GuardRail"):FindFirstChild("Beam") assert(shelf:GetAttribute("GameMakerModel") == "rail1" and shelf ~= old, "the game's own is there too") near(shelf:FindFirstChild("Main").Size, Vector3.new(0.3, 1.6, 16)) assert(ss:GetAttribute("BrickForemanBlocks") == nil and services.HttpService.HttpEnabled == false)
    local function go(id) ss:SetAttribute("BrickForemanReady", nil) ss:SetAttribute("BrickForemanNext", id) rawget(ss, "_heard").BrickForemanNext() ready() end
    services.same = [==[${JSON.stringify(named)}]==] local kept, n = main(), services.meshes go("same") assert(main() == kept and services.meshes == n, "what stayed the same is left alone")
    services.two = [==[${JSON.stringify(work('2'))}]==] go("two") near(main().Size, Vector3.new(0.3, 1.6, 20), "made again with the new rail") assert(#at("MapChanges"):GetChildren() == 2)
    services.none = [==[${JSON.stringify(work('2', 0))}]==] go("none") assert(at("MapChanges") == nil, "taken back")`);
});
test('only what a version changes is looked through', () => {
  const road = { op: 'part', name: 'Road', cf: [0, 5, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1], properties: { Size: [20, 1, 40] } }, hill = { op: 'heights', corner: [1000, 1000], step: 4, rows: [[1, 1, 1], [1, 1, 1]], base: 0 }, stored = { op: 'set', root: 'ServerStorage', cf: [9000, 0, 9000], properties: {} };
  const w = changed([map('01-Old', 'a', [road]), map('02-Road', 'b', [road, hill, stored])], [map('01-Old', 'a', [road]), map('02-Road', 'x', [road])], [{ name: 'Shop', as: '1', cf: [200, 0, 200] }, { name: 'Lamp', as: '1', cf: [0, 0, 0] }], [{ name: 'Lamp', as: '1' }]);
  assert.deepEqual([w.own, w.placed, w.boxes, w.ground], [['02-Road'], ['Shop'], [[1000, 1000, 1008, 1004], [160, 160, 240, 240]], [[996, 996, 1012, 1008]]]);
  assert.deepEqual(tiles([[-10, 0, 10, 10], [0, 0, 5, 5]]), [[-128, 0], [0, 0]]);
});
test('looks through a large area in several goes and says what it found in groups', async () => {
  const asked: any[] = []; let n = 0; const all = { own: [], placed: [], ground: [], boxes: [[0, 0, 128 * 400 - 1, 10]] as [number, number, number, number][] };
  const got = await findFaults(async (_n, a: any) => { asked.push(JSON.parse(/JSONDecode\(\[(=+)\[([\s\S]*?)\]\1\]/.exec(a.code)![2])); return text(JSON.stringify({ done: asked.at(-1).tiles.length, found: n++ ? [] : [{ kind: 'floating', at: [1, 2, 3], what: 'Hill.Mailbox7', says: 'touches nothing', size: 1 }, { kind: 'floating', at: [4, 5, 6], what: 'Hill.Mailbox12', says: 'touches nothing', size: 3 }] })); }, all, () => {});
  assert.deepEqual([asked.map((a) => a.tiles.length), got.done, got.of], [[300, 100], 400, 400]); assert.match(faultsInWords(got), /2 places[\s\S]*Things that touch nothing \(2\):\n- Hill\.Mailbox12: touches nothing\. At 4, 5, 6; 1 more alike, at \(1, 2, 3\)$/);
  assert.match(faultsInWords({ faults: [], done: 3, of: 9 }), /No faults found\. It got through 3 of 9/); await assert.rejects(findFaults(async () => text('Script error: x'), all, () => {}), /could not look for faults: Script error/);
});
test('drives until it is over, stops the car when it cannot go on, and tells what happened', async () => {
  const route = [[0, 0, 0], [0, 0, 100]], end = { over: true, how: 'it got stuck', percent: 40, studs: 40, total: 100, top: 31, seconds: 9, here: [1, 2, 3], bodies: ['car', 'Trailer_1'], events: [{ kind: 'stuck', who: 'car', at: [1, 2, 3], size: 3, speed: 0, on: 'Road', extra: 'in front of Workspace.Wall' }, { kind: 'bump', who: 'Trailer_1', at: [5, 5, 5], size: 9.04, speed: 30, on: 'Sill' }] };
  let n = 0; const seen: string[] = [], said = await driveRoute(async (_n, a: any) => text(a.code.length > 2000 ? 'OK' : JSON.stringify(++n < 2 ? { ...end, over: false } : end)), { route, speed: 50, every: 1 }, (s) => seen.push(s));
  assert.deepEqual(seen, ['Driving the route, 40%']); assert.match(said, /^Got to 40% of the route, then it got stuck, at 1, 2, 3[\s\S]*Trailer_1 behind it[\s\S]*stood still in front of Workspace\.Wall, 3 times[\s\S]*Trailer_1, on Sill, at 30 studs per second: a jolt of 9 studs/);
  await assert.rejects(driveRoute(async () => text('NO The player sits in no car.'), { route, speed: 50 }, () => {}), /sits in no car\. Get the player into the car first/); await assert.rejects(driveRoute(async () => text('OK'), { route: [[0, 0, 0], [1, 0, 0]], speed: 50 }, () => {}), /shorter than 20/);
  const sent: string[] = []; await assert.rejects(driveRoute(async (_n, a: any) => { sent.push(a.code); return text(sent.length === 1 ? 'OK' : ''); }, { route, speed: 50, every: 1 }, () => {}), /stopped answering/); assert.match(sent.at(-1)!, /StopDrive/);
  assert.match(report({ ...end, how: 'arrived', events: {} as any, bodies: ['car'] }), /whole route[\s\S]*the car alone[\s\S]*No bumps/);
});
test('a whole test file runs with the files it asks for, and its errors name the real line', async () => {
  mkdirSync(join(root, 'tools'), { recursive: true }); writeFileSync(join(root, 'tools/lib.luau'), '--!strict\r\nlocal M = {}\r\nfunction M.two() return 2 end\r\nfunction M.bad()\r\n\terror("no")\r\nend\r\nreturn M\r\n'); writeFileSync(join(root, 'tools/data.json'), '{"a": "]=]"}');
  writeFileSync(join(root, 'tools/check.luau'), 'local lib = require("tools/lib")\nassert(require("tools/lib.luau") == lib)\nreturn lib.two() .. read("tools/data.json")\n'); const t = testFile(root, 'tools\\check.luau'), r = await runLuau(t.code, []); assert.deepEqual([r.ok, r.text], [true, 'Returned: 2{"a": "]=]"}']);
  const line = t.code.split('\n').findIndex((l) => l.includes('error("no")')) + 1; assert.equal(t.where(`AssistantCommand:${line}: no\nScript 'AssistantCommand', Line ${line} - function bad`), "tools/lib.luau:5: no\nScript 'tools/lib.luau:5 - function bad");
  assert.throws(() => testFile(root, 'tools/data.json'), /\.luau file/); assert.throws(() => testFile(root, 'tools/none.luau'), /not in the project/);
});
