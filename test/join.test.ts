import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import * as g from '../server/git.ts';

const root = mkdtempSync(join(tmpdir(), 'rgm-join-')); after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
const put = (dir: string, files: Record<string, string>) => { for (const [f, t] of Object.entries(files)) { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), t); } };
/** A game, what was approved in it, and what an agent has in its copy. */
async function both(name: string, start: Record<string, string>, approved: Record<string, string>, mine: Record<string, string>) {
  const repo = join(root, name), dir = join(root, `${name}-copy`); mkdirSync(repo); put(repo, start); await g.initRepo(repo); await g.addWorktree(repo, dir, 2);
  put(repo, approved); await g.commitAll(repo, 'Approved: The first (task 1, version 1)'); put(dir, mine); const sha = await g.commitAll(dir, 'Mine'), shared = await g.sharedWith(repo, sha), main = await g.head(repo); return { dir, shared, main, read: (f: string) => readFileSync(join(dir, f), 'latin1'), go: (whole = (_f: string) => false) => g.joinIn(dir, main, shared.files, whole), clean: async () => (await g.git(dir, 'status', '--porcelain')).trim() === '' && (await g.git(dir, 'merge-base', '--is-ancestor', main, 'HEAD').then(() => true, () => false)) };
}
const LOG = 'return {\n\t{ "Start" },\n}\n', logged = (s: string) => LOG.replace('\t{ "Start" },\n', `\t{ "Start" },\n\t{ "${s}" },\n`);

test('lines that both only added at one spot are both kept, and what both changed stays marked with what was there', async () => {
  const x = await both('log', { 'ChangeLog.luau': LOG, 'DESIGN.md': '# Game\r\n\r\nEnd\xe9\r\n', 'S.luau': 'a\nb\nc\n' }, { 'ChangeLog.luau': logged('First'), 'DESIGN.md': '# Game\r\nOne\r\n\r\nEnd\xe9\r\n' }, { 'ChangeLog.luau': logged('Second'), 'DESIGN.md': '# Game\r\nTwo\r\n\r\nEnd\xe9\r\n', 'S.luau': 'a\nmine\nc\n' });
  assert.deepEqual([x.shared.files.sort(), x.shared.by, x.shared.tasks], [['ChangeLog.luau', 'DESIGN.md'], ['The first'], [1]]); const m = (await x.go())!; assert.deepEqual([m.open, m.whole, m.both.sort()], [[], [], ['ChangeLog.luau', 'DESIGN.md']]);
  assert.equal(x.read('ChangeLog.luau'), 'return {\n\t{ "Start" },\n\t{ "First" },\n\t{ "Second" },\n}\n'); assert.match(Buffer.from(x.read('DESIGN.md'), 'latin1').toString(), /^# Game\r\nOne\r\nTwo\r\n\r\nEnd/); assert.ok(await x.clean());
  const y = await both('mixed', { 'S.luau': 'top\n1\n2\n3\n4\n5\nend\n' }, { 'S.luau': 'top\nA\n1\n2\n3\n4\nfive\nend\n' }, { 'S.luau': 'top\nB\n1\n2\n3\n4\nFIVE\nend\n' }), n = (await y.go())!; assert.deepEqual(n.open, ['S.luau']); assert.match(y.read('S.luau'), /^top\nA\nB\n1\n2\n3\n4\n<{7} .*\nFIVE\n\|{7} .*\n5\n={7}\nfive\n>{7} .*\nend\n$/);
  assert.deepEqual(g.keepBoth('<<<<<<< a\nx\n||||||| b\nold\n=======\ny\n>>>>>>> c\nk\n<<<<<<< a\np\n||||||| b\n=======\nq\n>>>>>>> c\n'), { text: '<<<<<<< a\nx\n||||||| b\nold\n=======\ny\n>>>>>>> c\nk\nq\np\n', left: true });
});
test('saves, maps and models are never half of one and half of the other', async () => {
  const save = (a: number, b: number) => `{\n "cash": ${a},\n "k": 0,\n "l": 0,\n "m": 0,\n "n": 0,\n "cars": ${b}\n}\n`, x = await both('saves', { 'P/Rich.json': save(1, 1), 'S.luau': '1\n2\n3\n4\n5\n6\n7\n8\n' }, { 'P/Rich.json': save(5, 1), 'S.luau': 'one\n2\n3\n4\n5\n6\n7\n8\n', 'P/New.json': 'theirs\n', 'P/Same.json': 's\n' }, { 'P/Rich.json': save(1, 9), 'S.luau': '1\n2\n3\n4\n5\n6\n7\neight\n', 'P/New.json': 'mine\n', 'P/Same.json': 's\n' });
  const m = (await x.go((f) => f.startsWith('P/')))!; assert.deepEqual([m.whole.sort(), m.open], [['P/New.json', 'P/Rich.json'], []]); assert.equal(x.read('P/Rich.json'), save(1, 9)); assert.equal(x.read('P/New.json'), 'mine\n'); assert.equal(x.read('S.luau'), 'one\n2\n3\n4\n5\n6\n7\neight\n'); assert.ok(await x.clean());
  const y = await both('clean', { 'P/a.json': save(1, 1) }, { 'P/a.json': save(5, 1) }, { 'P/a.json': save(1, 9) }), n = (await y.go(() => true))!; assert.deepEqual(n.whole, ['P/a.json']); assert.equal(y.read('P/a.json'), save(1, 9), 'also when git would have joined it'); assert.ok(await y.clean());
});
test('what a copy touched is known, saved or not', async () => {
  const x = await both('touched', { 'a.txt': 'a\n', 'b.txt': 'b\n' }, { 'a.txt': 'x\n' }, { 'b.txt': 'y\n' }); put(x.dir, { 'c.txt': 'c\n', 'a.txt': 'z\n' }); assert.deepEqual((await g.touchedIn(x.dir)).sort(), ['a.txt', 'b.txt', 'c.txt']); assert.deepEqual(x.shared.files, []);
});
