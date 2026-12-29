// Map changes handed in as files: what gets through, and that they reach the test copy.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { checkMap, mapChanges, MAPS } from '../server/mapchange.ts';
import { placeScript } from '../server/testplace.ts';

const root = mkdtempSync(join(tmpdir(), 'rgm-')); after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
const game = (files: Record<string, string>) => { const d = mkdtempSync(join(root, 'g')); for (const [f, t] of Object.entries(files)) { mkdirSync(dirname(join(d, f)), { recursive: true }); writeFileSync(join(d, f), t); } return d; };

test('a file computes its map change from other files of the project', async () => {
  const d = game({ [`${MAPS}/01-Hills.luau`]: `local shape = require("tools/hills/shape") local n = 0 for _ in string.gmatch(read("tools/hills/ground.csv"), "\\n") do n += 1 end print("noise")
    local rows = {} for z = 1, 9 do rows[z] = {} for x = 1, 5 do rows[z][x] = if x == 1 then false else shape(x, z) + n end end
    return { about = "Hills \\"west\\"\\nof the city.", changes = { { op = "heights", corner = { 0, 0 }, step = 8, base = -4, material = "Grass", under = "Rock", rows = rows }, { op = "remove", path = { "Workspace", "Shop v1.2" }, near = vector.create(1, 2, 3) } } }`,
    'tools/hills/shape.luau': 'return function(x, z) return math.sin(x) * 10 + 20 end', 'tools/hills/ground.csv': 'a\nb\n', [`${MAPS}/02-Paint.luau`]: 'return { about = "Sand.", changes = { { op = "repaint", from_corner = { 10, 0, 0 }, to_corner = { 0, 50, 90 }, from = "Grass", material = "Sand" } } }' });
  const [a, b] = await mapChanges(d); assert.deepEqual([a.name, a.about, a.says], ['01-Hills', 'Hills "west"\nof the city.', 'changes the ground in 1 step, removes 1 thing']);
  assert.equal(a.changes[0].rows[8][0], false); assert.ok(Math.abs(a.changes[0].rows[8][1] - (Math.sin(2) * 10 + 22)) < 1e-4); assert.deepEqual(a.changes[1], { op: 'remove', path: ['Shop v1.2'], near: [1, 2, 3] }); assert.deepEqual(b.changes[0].lo, [0, 0, 0]);
  const s = placeScript('Hills', [], [], false, undefined, [a]); assert.ok(!s.includes('__MAPS__') && s.includes('"name":"01-Hills"') && s.includes('ReadVoxels'));
});
test('what does not fit is said clearly, and nothing outside the project is read', async () => {
  for (const [files, why] of [[{ [`${MAPS}/Hills.luau`]: 'return 1' }, /name it like 01-Hills/], [{ [`${MAPS}/01-A.luau`]: 'return { about = "x", changes = { { op = "fill" } }' }, /01-A\.luau: .*(Expected|expected)/], [{ [`${MAPS}/01-A.luau`]: 'return require("../../secret")' }, /not in the project/], [{ [`${MAPS}/01-A.luau`]: 'return { about = "x", changes = { print } }' }, /a function cannot be part/], [{ [`${MAPS}/01-A.luau`]: 'return { about = "x", changes = { { op = "part", name = "a", at = { 0 / 0, 0, 0 }, size = { 1, 1, 1 } } } }' }, /not a real number/]] as [Record<string, string>, RegExp][]) await assert.rejects(mapChanges(game(files)), why);
  const bad = (c: any, why: RegExp) => assert.throws(() => checkMap('f', { about: 'x', changes: [c] }), why), at = [0, 0, 0], size = [4, 4, 4];
  bad({ op: 'run', code: 'x' }, /"op" is one of/); bad({ op: 'fill', at, size, material: 'Neon' }, /"material" is one of Asphalt/); bad({ op: 'fill', at, size, material: 'Grass', extra: 1 }, /does not know "extra"/); bad({ op: 'remove', path: 'Workspace' }, /inside Workspace/); bad({ op: 'set', path: 'A', properties: { Source: 'x' } }, /cannot set "Source"/);
  bad({ op: 'heights', corner: [0, 0], step: 5, base: 0, material: 'Grass', rows: [[1, 1], [1, 1]] }, /"step" is/); bad({ op: 'heights', corner: [0, 0], step: 4, base: 5, material: 'Grass', rows: [[1, 1], [1, 1]] }, /below every height/); bad({ op: 'heights', corner: [0, 0], step: 4, base: 0, material: 'Grass', rows: [[1, 1], [1]] }, /same length/); bad({ op: 'move', path: 'A', by: at, at }, /only "by"/); bad({ op: 'fill', at, size: [2000, 2000, 2000], material: 'Rock' }, /too much ground/);
  bad({ op: 'remove', path: 'ServerStorage' }, /inside ServerStorage/); bad({ op: 'remove', path: 'Lighting.Sky' }, /cannot reach Lighting; a path starts with Workspace, ServerStorage/);
  const kept = checkMap('f', { about: 'x', changes: [{ op: 'move', path: 'ServerStorage.Decor.Snow', near: [1, 2, 3], by: [0, 1, 0] }, { op: 'remove', path: 'Workspace.Lighting.Lamp' }] }); assert.deepEqual(kept.changes, [{ op: 'move', path: ['Decor', 'Snow'], root: 'ServerStorage', near: [1, 2, 3], by: [0, 1, 0] }, { op: 'remove', path: ['Lighting', 'Lamp'] }]); assert.match(kept.says, /removes 1 thing\. Some of it is stored away \(ServerStorage\)/);
  assert.throws(() => checkMap('f', { changes: [] }), /must return/); assert.deepEqual(checkMap('f', { about: 'x', changes: [{ op: 'fill', at, size, material: 'Air', turn: 90 }] }).changes[0].cf, [0, 0, 0, 0, 0, 1, 0, 1, 0, -1, 0, 0]);
});
