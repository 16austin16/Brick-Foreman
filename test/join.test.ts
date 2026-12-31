import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
test('a copy without the project files of the modeling programs loses none of them, and can get them back', async () => {
  const repo = join(root, 'thin'), dir = join(root, 'thin-copy'), at = (f: string) => existsSync(join(dir, f)), read = (f: string) => readFileSync(join(dir, f), 'utf8'), kept = async (sha: string) => (await g.git(repo, 'ls-tree', '-r', '--name-only', sha)).trim().split('\n'); mkdirSync(repo);
  put(repo, { 'S.luau': 's\n', 'Assets/Source/Car.vforge': 'car\n', 'Assets/Source/Van.vforge': 'van\n', 'Assets/Source/Bus.blend': 'bus\n', 'Assets/Source/paint.png': 'p\n' }); await g.initRepo(repo); const config = readFileSync(join(repo, '.git', 'config'), 'utf8');
  await g.addWorktree(repo, dir, 3, true); assert.deepEqual([at('S.luau'), at('Assets/Source/paint.png'), at('Assets/Source/Car.vforge'), at('Assets/Source/Bus.blend'), g.isThin(dir), g.isThin(repo)], [true, true, false, false, true, false]); assert.equal(await g.git(dir, 'status', '--porcelain'), '');
  // Work handed in from it changes only what the agent changed.
  put(dir, { 'S.luau': 'mine\n' }); let sha = await g.commitAll(dir, 'Mine'); assert.deepEqual(await g.changes(repo, 'main', sha), [{ status: 'M', path: 'S.luau' }]); assert.ok((await kept(sha)).includes('Assets/Source/Car.vforge')); assert.deepEqual(await g.touchedIn(dir), ['S.luau']);
  // Approved work with new project files comes in without a fuss, also when this copy wrote one of them itself.
  put(repo, { 'Assets/Source/Car.vforge': 'car 2\n', 'Assets/Source/New.vforge': 'new\n', 'N.luau': 'n\n' }); await g.commitAll(repo, 'Approved: Cars (task 1, version 1)'); assert.deepEqual((await g.joinIn(dir, await g.head(repo), [], () => false))!.open, []); assert.deepEqual([at('N.luau'), at('Assets/Source/New.vforge')], [true, false]); assert.equal(await g.git(dir, 'show', 'HEAD:Assets/Source/Car.vforge'), 'car 2\n');
  put(dir, { 'Assets/Source/Van.vforge': 'my van\n', 'Assets/Source/Mine.vforge': 'm\n' }); sha = await g.commitAll(dir, 'Models'); assert.deepEqual((await g.changes(repo, 'main', sha)).map((c) => c.path), ['Assets/Source/Mine.vforge', 'Assets/Source/Van.vforge', 'S.luau']);
  put(repo, { 'Assets/Source/Van.vforge': 'their van\n' }); await g.commitAll(repo, 'Approved: Vans (task 2, version 1)'); const shared = await g.sharedWith(repo, sha), m = (await g.joinIn(dir, await g.head(repo), shared.files, (f) => g.EDITABLE.test(f)))!; assert.deepEqual([m.open, m.whole], [[], ['Assets/Source/Van.vforge']]); assert.equal(await g.git(dir, 'show', 'HEAD:Assets/Source/Van.vforge'), 'my van\n');
  // A Modeler takes over: everything is there, and unfinished work stays.
  put(dir, { 'S.luau': 'open\n' }); await g.fillWorktree(dir); assert.deepEqual([read('Assets/Source/Car.vforge'), read('Assets/Source/Bus.blend'), read('Assets/Source/New.vforge'), read('S.luau'), g.isThin(dir)], ['car 2\n', 'bus\n', 'new\n', 'open\n', false]); assert.equal(await g.git(dir, 'status', '--porcelain'), ' M S.luau\n'); await g.fillWorktree(dir);
  assert.equal(readFileSync(join(repo, '.git', 'config'), 'utf8'), config, 'the settings of the game\'s git stay'); await g.dropWorktree(repo, dir, 3); assert.equal(existsSync(dir), false);
});
