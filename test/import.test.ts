// Importing a game that already exists: real files, real git and the real Rojo, in temporary folders. Claude Code's sessions are made up.
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { openDb, type Game } from '../server/db.ts';
import { git, gitAddAll } from '../server/git.ts';
import { importing, keepUp } from '../server/importing.ts';
import { bigFiles, leftOut, lostWork } from '../server/leftout.ts';
import { findRojo } from '../server/rojo.ts';
import { studio } from '../server/studio.ts';
import { lastSaid } from '../server/sessions.ts';

const rojo = findRojo(), skip = !rojo && 'Rojo is not installed', root = mkdtempSync(join(tmpdir(), 'import-')), dataDir = join(root, 'app', 'data'); mkdirSync(dataDir, { recursive: true });
const db = openDb(join(dataDir, 't.db')); after(() => { db.close(); rmSync(root, { recursive: true, force: true, maxRetries: 5 }); });
const put = (at: string, files: Record<string, string | Buffer>) => { for (const [f, t] of Object.entries(files)) { mkdirSync(dirname(join(at, f)), { recursive: true }); writeFileSync(join(at, f), t); } return at; };
const all = (at: string) => Object.fromEntries((readdirSync(at, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => { const p = join(e.parentPath, e.name); return [p.slice(at.length + 1).replaceAll('\\', '/'), readFileSync(p).toString('hex')]; }).sort());
const steps: { step: string; doing: string; done: number; total: number; unit: string }[] = [];
const imp = importing({ db, dataDir, rojo, root: join(root, 'app'), changed: () => { const p = imp.progress(); if (p) steps.push({ step: p.step, doing: p.doing, done: p.done, total: p.total, unit: p.unit }); }, added: () => {}, sessions: async () => [{ sessionId: 'aaaa-1111', customTitle: 'Main', summary: 'x', cwd: join(root, 'cars'), lastModified: 5 }, { sessionId: 'bbbb', summary: 'No game', cwd: root, lastModified: 6 }, { sessionId: 'cccc', summary: 'Gone', cwd: join(root, 'gone'), lastModified: 7 }], said: (id) => lastSaid(id, join(root, 'claude')) });
const run = async (folder: string, o: { session?: string; talk?: boolean } = {}) => { await imp.start({ folder, name: 'My cars', talk: false, ...o }).done; const p = imp.progress()!; imp.clear(); return p; };
const scripts = { 'ServerScriptService/Main.server.luau': 'print(1)', 'ReplicatedStorage/Shared/A.luau': 'return 1', 'StarterPlayerScripts/Drive.local.luau': 'print(2)', 'ReplicatedFirst/Load.local.luau': 'print(3)' };

test('a folder of Studio scripts and a session: backed up first, nothing in it changed, and client scripts stay client scripts', { skip }, async () => {
  const at = put(join(root, 'cars'), { ...scripts, 'CLAUDE.md': 'Notes', '.env': 'KEY=1', 'tools/node_modules/x/index.js': 'x', 'Assets/Models/Car/Car.glb': Buffer.alloc(21 * 1024 * 1024, 7), 'Assets/Models/Odd [1]/Odd.glb': 'small', 'Place1.rbxl': 'old place' }), before = all(at);
  put(join(root, 'claude', 'D--cars'), { 'aaaa-1111.jsonl': [{ type: 'user', timestamp: '2026-12-01T10:00:00Z', message: { content: 'Make a car <system-reminder>hidden</system-reminder>' } }, { type: 'assistant', message: { content: [{ type: 'thinking', thinking: 'private' }, { type: 'text', text: `Done. Key sk-${'a'.repeat(30)}` }] } }, { type: 'user', toolUseResult: {}, message: { content: [{ type: 'tool_result', content: 'file' }] } }, { type: 'user', isMeta: true, message: { content: 'meta' } }, { type: 'assistant', isSidechain: true, message: { content: [{ type: 'text', text: 'side' }] } }].map((x) => JSON.stringify(x)).join('\n') });
  assert.deepEqual((await imp.sessions()).map((s) => [s.id, s.title]), [['aaaa-1111', 'Main']]);
  const l = await imp.look(at, 'aaaa-1111'); assert.deepEqual([l.kind, l.problem, l.scripts, l.models, l.left.files, l.places], ['folders', '', 4, 2, 1, ['Place1.rbxl']]); assert.deepEqual(l.said.map((s) => s.text), ['Make a car', 'Done. Key [removed: looked like a key]']); assert.deepEqual(all(at), before, 'looking changes nothing');
  const p = await run(at, { session: 'aaaa-1111', talk: true }); assert.equal(p.error, ''); assert.equal(p.step, 'done'); assert.deepEqual(all(p.backup), before, 'the backup is everything, exactly');
  const added = steps.filter((s) => s.step === 'adding'), last = added.find((s) => s.doing === 'Saving the first version')!; assert.equal(last.unit, 'files'); assert.equal(last.total, 7); assert.equal(last.done, last.total); assert.ok(added.some((s) => /Rojo/.test(s.doing)) && added.some((s) => s.doing.startsWith('Counting')));
  const heard: string[] = [], twin = put(join(root, 'twin'), { 'a.txt': '1', 'b c/ü.txt': '2' }); await git(twin, 'init', '-b', 'main'); await gitAddAll(twin, (f) => heard.push(f)); assert.deepEqual(heard.sort(), ['a.txt', 'b c/ü.txt']); await assert.rejects(gitAddAll(root, () => {}), /not a git repository/);
  const now = all(at); for (const [f, x] of Object.entries(before)) assert.equal(now[f], x, f); assert.deepEqual(readdirSync(at).filter((f) => !(f in before) && !['ServerScriptService', 'ReplicatedStorage', 'StarterPlayerScripts', 'ReplicatedFirst', 'tools', 'Assets'].includes(f)).sort(), ['.git', 'default.project.json']);
  const tracked = (await git(at, 'ls-files')).trim().split('\n'); assert.ok(tracked.includes('CLAUDE.md') && tracked.includes('Assets/Models/Odd [1]/Odd.glb')); for (const no of ['.env', 'Assets/Models/Car/Car.glb', 'Place1.rbxl', 'tools/node_modules/x/index.js']) assert.ok(!tracked.includes(no), no);
  execFileSync(rojo!, ['build', join(at, 'default.project.json'), '-o', join(root, 'cars.rbxlx')], { stdio: 'pipe' }); const xml = readFileSync(join(root, 'cars.rbxlx'), 'utf8'); assert.equal(xml.match(/class="LocalScript"/g)?.length, 2); assert.match(xml, /name="Name">Drive</); assert.doesNotMatch(xml, /Drive\.local/);
  const game = db.get<Game>('SELECT * FROM games WHERE id=?', p.gameId)!; assert.deepEqual(db.all<{ role: string }>('SELECT role FROM messages WHERE game_id=? ORDER BY id', game.id).map((m) => m.role), ['user', 'assistant', 'app']); assert.equal(db.all('SELECT * FROM decisions WHERE game_id=?', game.id).length, 1);
  writeFileSync(join(at, 'ServerScriptService/New.luau'), 'return 2'); writeFileSync(join(at, 'Huge.bin'), Buffer.alloc(21 * 1024 * 1024)); await keepUp(game); assert.equal((await git(at, 'status', '--porcelain')).trim(), ''); assert.match(await git(at, 'ls-files'), /New\.luau/); assert.doesNotMatch(await git(at, 'ls-files'), /Huge/);
  // An agent's copy has no large files, but it can get a copy of one; the owner's file stays as it is.
  const copy = join(root, 'agent-copy'), car = 'Assets/Models/Car/Car.glb', [list, get] = bigFiles(game, copy), use = (paths: string[]) => (get.run as any)({ paths }); await git(at, 'worktree', 'add', '--detach', copy); assert.deepEqual(leftOut(game).sort(), [car, 'Huge.bin']); assert.ok(!existsSync(join(copy, car)));
  assert.match(await (list.run as any)({ find: 'car.GLB' }), /Car\.glb \(21\.0 MB\)$/); assert.match(await use(['.env', '../cars/CLAUDE.md', 'Place1.rbxl', '']), /^Not among/); assert.ok(!existsSync(join(copy, '.env')));
  assert.match(await use(['Assets\\Models\\Car']), /In your folder now:\nAssets\/Models\/Car\/Car\.glb/); assert.ok(readFileSync(join(copy, car)).equals(readFileSync(join(at, car)))); assert.equal((await git(copy, 'status', '--porcelain')).trim(), ''); assert.deepEqual(await lostWork(game, copy), []);
  writeFileSync(join(copy, car), 'changed'); assert.deepEqual(await lostWork(game, copy), [car]); assert.equal(readFileSync(join(at, car)).length, 21 * 1024 * 1024); await git(at, 'worktree', 'remove', '--force', copy);
  const st = studio({ cfg: { dataDir } as any, db, rojo, pluginsDir: join(root, 'plugins'), onChange: () => {} }), own = join(at, 'cars.rbxl'); await assert.rejects(st.place(game), /map of this game is not in its files/); assert.ok(!existsSync(own));
  writeFileSync(own, 'the real place'); assert.equal(await st.place(game), own); assert.equal(readFileSync(own, 'utf8'), 'the real place', 'a place the owner saved is opened as it is'); rmSync(own);
  await assert.rejects(imp.look(at), /already the game/); await assert.rejects(imp.look(root), /own folder|inside each other/);
});

test('a folder with only a place gets its scripts taken out, and the place itself is not touched', { skip }, async () => {
  const src = put(join(root, 'src-place'), { ...scripts, 'default.project.json': JSON.stringify({ name: 'x', tree: { $className: 'DataModel', ServerScriptService: { $path: 'ServerScriptService' }, ReplicatedStorage: { $path: 'ReplicatedStorage' }, Workspace: { Map: { $className: 'Folder' } } } }) });
  for (const [dir, file] of [['Boats', 'boats.rbxl'], ['Planes', 'Old name.rbxl']]) {
    const at = join(root, dir); mkdirSync(at); execFileSync(rojo!, ['build', src, '-o', join(at, file)], { stdio: 'pipe' }); const place = readFileSync(join(at, file));
    const p = await run(at); assert.equal(p.error, ''); assert.deepEqual(readFileSync(join(at, file)), place); assert.equal(readFileSync(join(at, 'src/ServerScriptService/Main.server.luau'), 'utf8'), 'print(1)'); assert.ok(existsSync(join(at, `${dir}.rbxl`))); assert.equal((await git(at, 'status', '--porcelain')).trim(), '');
  }
});

test('when something goes wrong the folder is as it was, and what cannot work is said before', { skip }, async () => {
  const bad = put(join(root, 'broken'), { ...scripts, 'default.project.json': '{ "name": "x", "tree": { "$path": "nowhere" } }' }), before = all(bad), p = await run(bad); assert.equal(p.step, 'failed'); assert.match(p.error, /Rojo cannot build/); assert.deepEqual(all(bad), before); assert.ok(existsSync(p.backup), 'the finished backup stays');
  const lower = join(root, 'Trains'); mkdirSync(lower); writeFileSync(join(lower, 'trains.rbxl'), 'not a place'); const t = await run(lower); assert.equal(t.step, 'failed'); assert.deepEqual(Object.keys(all(lower)), ['trains.rbxl'], 'the place is still there');
  assert.match((await imp.look(put(join(root, 'notes'), { 'a.txt': 'x' }))).problem, /No Roblox game/); await assert.rejects(imp.look(dirname(dataDir)), /own folder/); await assert.rejects(imp.look('C:\\'), /whole drive/); await assert.rejects(imp.look(join(root, 'gone')), /does not exist/);
  const own = put(join(root, 'own'), scripts); await git(own, 'init', '-b', 'main'); await git(own, 'add', '-A'); await git(own, 'commit', '-m', 'Mine'); appendFileSync(join(own, 'ServerScriptService/Main.server.luau'), '\n-- more'); assert.match((await imp.look(own)).problem, /not committed/); await git(own, 'commit', '-am', 'More'); assert.equal((await run(own)).error, ''); assert.equal((await git(own, 'log', '--format=%s')).trim().split('\n').length, 3, 'its own history goes on');
  const stopped = put(join(root, 'stopped'), { ...scripts, 'big.bin': Buffer.alloc(30 * 1024 * 1024) }), was = all(stopped), s = imp.start({ folder: stopped, name: 'Stop', talk: false }); imp.stop(); await s.done; assert.match(imp.progress()!.error, /stopped/); assert.deepEqual(all(stopped), was); assert.equal(readdirSync(join(dataDir, 'backups')).filter((f) => f.startsWith('stop-')).length, 0);
});
