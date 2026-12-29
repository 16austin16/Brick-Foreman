// Calculations agents can run without Studio.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { luauTool, runLuau } from '../server/luau.ts';

const root = mkdtempSync(join(tmpdir(), 'rgm-')), dir = join(root, 'game'); after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
mkdirSync(join(dir, 'tools/hills'), { recursive: true }); writeFileSync(join(root, 'secret.txt'), 'no');
writeFileSync(join(dir, 'tools/hills/data.luau'), '--!strict\nexport type Hill = { top: number }\nreturn { { top = 180 }, { top = 130 } }'); writeFileSync(join(dir, 'tools/hills/ground.csv'), `x,y\n${'1,2\n'.repeat(30_000)}`);
writeFileSync(join(dir, 'tools/hills/check.luau'), 'local d = require("tools/hills/data") local sum = 0 for _, h in d do sum += h.top end print("sum", sum) return sum == 310');
const run = (code: string, files: string[] = []) => luauTool(dir).run({ code, files }) as Promise<string>;

test('a check script runs with the files it names, and only with those', async () => {
  assert.equal(await run('return require("tools/hills/check.luau")', ['tools/hills/check.luau', 'tools/hills/data.luau']), 'sum 310\nReturned: true');
  assert.equal(await run('local n = 0 for _ in string.gmatch(read("ground.csv"), "\\n") do n += 1 end return n, #read("ground.csv")', ['tools/hills/ground.csv']), 'Returned: 30001, 120004');
  assert.equal(await run('local v = vector.create(3, 4, 0) return vector.magnitude(v)'), 'Returned: 5'); assert.match(await run('local x = 1'), /without printing/);
  await assert.rejects(run('return require("tools/hills/check.luau")', ['tools/hills/check.luau']), /no file tools\/hills\/data/);
  for (const f of ['../secret.txt', join(root, 'secret.txt'), 'tools', 'nope.luau']) await assert.rejects(run('return 1', [f]), /There is no file/);
});
test('mistakes come back with their place, and nothing outside can be reached', async () => {
  await assert.rejects(run('print("before") local t = nil return t.x'), /before\nError: code:1: attempt to index nil/); await assert.rejects(run('local = 5'), /Error: .*code:1/);
  assert.equal(await run('local f = {} for _, n in { "loadstring", "io", "process", "globalThis", "window", "game", "__mods" } do if getfenv()[n] ~= nil then table.insert(f, n) end end return #f, os.execute, (pcall(function() return (read :: any).constructor.constructor end))'), 'Returned: 0, nil, false');
});
test('a program that never ends is stopped, and the next one runs', async () => {
  const [a, b] = await Promise.all([runLuau('while true do end', [], 1), runLuau('return 2', [])]); assert.equal(a.ok, false); assert.match(a.text, /Stopped after 1 seconds/); assert.deepEqual(b, { ok: true, text: 'Returned: 2' });
});
