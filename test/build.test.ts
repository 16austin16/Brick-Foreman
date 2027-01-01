import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
// @ts-ignore plain JavaScript, because it is run as it is
import { LEFT_OUT, wait } from '../desktop/build.mjs';
import { ended, runLuau } from '../server/luau.ts';

const dir = mkdtempSync(join(tmpdir(), 'rgm-build-')); after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

test('a version built while the app is open waits beside it, and the open app keeps every file it may still read', () => {
  const resources = join(dir, 'resources'), code = join(resources, 'app'), next = join(resources, 'next');
  mkdirSync(join(code, 'server'), { recursive: true }); mkdirSync(join(code, 'desktop')); writeFileSync(join(code, 'server/luau-worker.ts'), 'old'); writeFileSync(join(code, 'desktop/main.mjs'), 'old');
  mkdirSync(next); writeFileSync(join(next, 'stale.txt'), 'x'); wait(join(import.meta.dirname, '..'), resources);
  assert.equal(readFileSync(join(code, 'server/luau-worker.ts'), 'utf8'), 'old'); assert.equal(readFileSync(join(code, 'desktop/main.mjs'), 'utf8'), 'old');
  for (const f of ['server/luau-worker.ts', 'server/index.ts', 'desktop/main.mjs', 'desktop/start.mjs', 'desktop/home.mjs', 'desktop/preload.cjs', 'desktop/links.mjs', 'CHANGELOG.md', 'package.json']) assert.ok(existsSync(join(next, f)), f);
  assert.ok(!existsSync(join(next, 'stale.txt')) && !existsSync(`${next}.new`)); assert.match(readFileSync(join(code, 'package.json'), 'utf8'), /"main": "desktop\/start\.mjs"/); assert.ok(existsSync(join(code, 'desktop/start.mjs')));
  for (const f of ['/desktop/start.mjs', '/desktop/home.mjs']) assert.ok(!LEFT_OUT.some((r: RegExp) => r.test(f)), `${f} is part of the app`);
});

test('a program that ends without an answer says why, and guesses nothing about memory', async () => {
  assert.match(ended(1, "SyntaxError: The requested module './x.ts' does not provide it"), /code 1.*says nothing about your program.*SyntaxError: The requested/); assert.doesNotMatch(ended(13, ''), /memory/); assert.match(ended(134, 'FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory'), /more memory than/);
  assert.deepEqual(await runLuau('return 1+1', []), { ok: true, text: 'Returned: 2' });
});
test('no comment swallows the code after it, and every action of the Roblox page is handled', () => {
  const swallowed = /[;{})] \/\/ .*(;\s*(case |break;|const |let |if \(|return|await |void |this\.)|=> )/, live = (s: string) => s.split('\n').map((l) => l.replace(/(^|[;{})]) *\/\/ .*$/, '$1')).join('\n');
  for (const dir of ['server', 'web/src', 'desktop', 'share/src']) for (const f of readdirSync(dir)) if (/\.(ts|tsx|mjs)$/.test(f)) readFileSync(join(dir, f), 'utf8').split('\n').forEach((l, i) => assert.ok(!swallowed.test(l), `${dir}/${f}:${i + 1} has code inside a comment`));
  const s = live(readFileSync('server/index.ts', 'utf8')), at = s.indexOf('\\/roblox\\/(link|'); assert.ok(at > 0); const names = /\(([a-z|]+)\)/.exec(s.slice(at))![1].split('|'), part = s.slice(at, s.indexOf('return {};', at)); assert.ok(names.length > 8); for (const n of names) assert.ok(part.includes(`case '${n}':`), `${n} does nothing`);
});
