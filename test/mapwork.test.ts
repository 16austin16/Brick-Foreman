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
import { testFile } from '../server/testfile.ts';

const root = mkdtempSync(join(tmpdir(), 'rgm-')); after(() => rmSync(root, { recursive: true, force: true }));
const text = (s: string) => [{ type: 'text' as const, text: s }], map = (name: string, key: string, changes: any[]): MapChange => ({ name, key, changes, about: 'a', says: 's' });

test('the Luau that Studio gets has no mistakes in its writing', async () => {
  const files = ['find-faults.luau', 'drive-route.luau', 'map-apply.luau', 'arrange.luau'].map((f) => ({ path: f, text: readFileSync(new URL(`../server/${f}`, import.meta.url), 'utf8').replace('__ASK__', '"{}"').replace('__STORE__', '') }));
  const r = await runLuau('return 1', files, 20); assert.ok(r.ok, r.text);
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
