import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import fsp from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { after, test } from 'node:test';
import { backups, backupsIn, bringBack, FOLDER, make, restoring, tooOld } from '../server/backup.ts';
import { openDb } from '../server/db.ts';

const roots: string[] = []; after(() => { for (const r of roots) rmSync(r, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });
function setup() {
  const root = mkdtempSync(join(tmpdir(), 'bf-backup-')); roots.push(root);
  const w = { dataDir: join(root, 'home', 'data'), libraryDir: join(root, 'home', 'library'), gamesDir: join(root, 'home', 'games') }, game = join(root, 'My Game'), to = join(root, 'copies'); for (const d of [...Object.values(w), game, to]) mkdirSync(d, { recursive: true });
  const put = (f: string, t: string) => { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, t); };
  put(join(w.dataDir, 'shots', '1.jpg'), 'one'); put(join(w.dataDir, 'builds', 'x.rbxl'), 'built'); put(join(w.dataDir, 'roblox-key.bin'), 'secret'); put(join(w.libraryDir, 'models', 'cube', 'm.json'), '{}');
  put(join(game, 'src', 'main.luau'), 'print(1)'); put(join(game, 'src', 'old.luau'), 'old'); const git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: game, windowsHide: true, stdio: 'pipe' }).toString(); git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-qm', 'one');
  const work = join(w.dataDir, 'work', '5'); git('worktree', 'add', '-q', '-b', 'task/5', work, 'main'); put(join(work, 'src', 'a.luau'), 'half done'); put(join(work, 'src', 'main.luau'), 'print(5) -- being changed'); rmSync(join(work, 'src', 'old.luau')); put(join(w.dataDir, 'work', '5.vforge'), 'scene');
  const say = (text?: string) => { const db = openDb(join(w.dataDir, 'maker.db')); try { if (text) db.run('INSERT INTO messages(game_id, role, text, created) VALUES(2,?,?,1)', 'user', text); return db.all<{ text: string }>('SELECT text FROM messages ORDER BY id').map((x) => x.text); } finally { db.close(); } };
  const db = openDb(join(w.dataDir, 'maker.db')); db.run('INSERT INTO games(id, name, path, created) VALUES(2,?,?,1)', 'My Game', game); db.run(`INSERT INTO tasks(id, game_id, title, created) VALUES(5,2,'Half',1)`); db.close(); say('hello');
  const order = (name: string, parts: (string | number)[]) => writeFileSync(join(w.dataDir, 'restore.json'), JSON.stringify({ folder: to, name, parts }));
  return { root, w, game, to, put, git, say, order, copy: (kind: 'day' | 'before' = 'day', at?: number) => make(w, to, kind, () => {}, at) };
}
const text = (...p: string[]) => readFileSync(join(...p), 'utf8');

test('a backup has everything but keys and what is made again, and the next one only copies what changed', async () => {
  const s = setup(), a = await s.copy('day', Date.now() - 5000), at = join(s.to, a.name);
  assert.equal(text(at, 'app', 'data', 'shots', '1.jpg'), 'one'); assert.deepEqual([text(at, 'app', 'unfinished', '5', 'src', 'a.luau'), text(at, 'app', 'unfinished', '5', 'src', 'main.luau'), text(at, 'app', 'unfinished', '5.vforge')], ['half done', 'print(5) -- being changed', 'scene']); assert.deepEqual(readdirSync(join(at, 'app', 'unfinished', '5', 'src')).sort(), ['a.luau', 'main.luau'], 'only what the history does not have'); assert.equal(text(at, 'app', 'library', 'models', 'cube', 'm.json'), '{}'); assert.equal(text(at, 'games', '2-my-game', 'src', 'main.luau'), 'print(1)');
  for (const x of ['work', 'builds', 'roblox-key.bin', 'maker.db-wal']) assert.equal(existsSync(join(at, 'app', 'data', x)), false, x); assert.deepEqual(a.missed, []); assert.deepEqual(a.parts.map((p) => p.what), ['app', 2]);
  assert.match(execFileSync('git', ['-c', 'safe.directory=*', 'log', '--format=%s'], { cwd: join(at, 'games', '2-my-game') }).toString(), /one/);
  s.put(join(s.game, 'src', 'main.luau'), 'print(2) -- longer'); const b = await s.copy(), bt = join(s.to, b.name), f = ['games', '2-my-game', 'src'];
  assert.equal(statSync(join(at, ...f, 'old.luau')).ino, statSync(join(bt, ...f, 'old.luau')).ino, 'unchanged: the same file under a second name'); assert.equal(text(at, ...f, 'main.luau'), 'print(1)', 'the first one stays as it was'); assert.equal(text(bt, ...f, 'main.luau'), 'print(2) -- longer');
  assert.ok(b.copied < b.bytes && b.files === a.files); assert.throws(() => writeFileSync(join(bt, ...f, 'old.luau'), 'x'), /EPERM|EACCES/, 'read-only, because all backups share it'); assert.equal(backupsIn(s.to).length, 2);
});

test('bringing a backup back makes everything as it was, keeps what was there, and that can be brought back too', async () => {
  const s = setup(), a = await s.copy('day', Date.now() - 5000); s.say('later'); s.put(join(s.game, 'src', 'main.luau'), 'broken by accident'); rmSync(join(s.game, 'src', 'old.luau')); s.put(join(s.game, 'new', 'new.luau'), 'made since'); s.put(join(s.w.dataDir, 'shots', '2.jpg'), 'two'); s.git('add', '-A'); s.git('commit', '-qm', 'two');
  s.order(a.name, ['app', 2]); assert.ok(restoring(s.w)); const said: string[] = [], r = await bringBack(s.w, (x) => said.push(x.doing)); assert.deepEqual([r!.error, r!.missed, r!.from], ['', [], a.at]); assert.equal(restoring(s.w), false); assert.ok(said.some((x) => /^Keeping what is there now/.test(x)) && said.some((x) => /^Bringing back My Game/.test(x)));
  assert.equal(text(s.game, 'src', 'main.luau'), 'print(1)'); assert.equal(text(s.game, 'src', 'old.luau'), 'old'); assert.equal(existsSync(join(s.game, 'new')), false); assert.equal(existsSync(join(s.w.dataDir, 'shots', '2.jpg')), false); assert.deepEqual(s.say(), ['hello']); assert.equal(s.git('log', '--format=%s').trim(), 'one'); assert.equal(s.git('status', '--porcelain'), '');
  assert.equal(text(s.w.dataDir, 'builds', 'x.rbxl'), 'built'); assert.equal(text(s.w.dataDir, 'roblox-key.bin'), 'secret'); writeFileSync(join(s.game, 'src', 'main.luau'), 'can be changed'); assert.equal(text(s.to, a.name, 'games', '2-my-game', 'src', 'main.luau'), 'print(1)', 'and the backup does not change with it');
  const kept = backupsIn(s.to).find((b) => b.kind === 'before')!; s.order(kept.name, ['app', 2]); await new Promise((ok) => setTimeout(ok, 1100)); assert.equal((await bringBack(s.w, () => {}))!.error, ''); assert.equal(text(s.game, 'src', 'main.luau'), 'broken by accident'); assert.equal(text(s.game, 'new', 'new.luau'), 'made since'); assert.deepEqual(s.say(), ['hello', 'later']); assert.equal(s.git('log', '--format=%s').trim(), 'two\none');
});

test('unfinished work of agents comes back when its folder is gone, and is left alone when it is there', async () => {
  const s = setup(), a = await s.copy('day', Date.now() - 5000), work = join(s.w.dataDir, 'work', '5'); s.put(join(work, 'src', 'a.luau'), 'nearly done'); s.order(a.name, ['app', 2]); assert.equal((await bringBack(s.w, () => {}))!.error, ''); assert.equal(text(work, 'src', 'a.luau'), 'nearly done');
  rmSync(join(s.w.dataDir, 'work'), { recursive: true, force: true }); await new Promise((ok) => setTimeout(ok, 1100)); s.order(a.name, ['app', 2]); const r = await bringBack(s.w, () => {}); assert.deepEqual([r!.error, r!.missed], ['', []]); assert.deepEqual([text(work, 'src', 'a.luau'), text(work, 'src', 'main.luau'), text(s.w.dataDir, 'work', '5.vforge')], ['half done', 'print(5) -- being changed', 'scene']); assert.equal(existsSync(join(work, 'src', 'old.luau')), false);
  const git = (...x: string[]) => execFileSync('git', x, { cwd: work, windowsHide: true }).toString().trim(); assert.equal(git('branch', '--show-current'), 'task/5'); assert.match(git('status', '--porcelain'), /M src\/main\.luau/); writeFileSync(join(work, 'src', 'a.luau'), 'can be changed');
});

test('one game alone can be brought back, and a game whose drive is gone goes into the folder for games', async () => {
  const s = setup(), a = await s.copy('day', Date.now() - 5000); s.say('later'); s.put(join(s.game, 'src', 'main.luau'), 'broken'); s.order(a.name, [2]); assert.equal((await bringBack(s.w, () => {}))!.error, ''); assert.equal(text(s.game, 'src', 'main.luau'), 'print(1)'); assert.deepEqual(s.say(), ['hello', 'later']);
  const free = [...'QWXYZVUT'].find((l) => !existsSync(`${l}:\\`))!, f = join(s.to, a.name, 'backup.json'), m = JSON.parse(readFileSync(f, 'utf8')); m.parts[1].path = `${free}:\\Games\\My Game`; writeFileSync(f, JSON.stringify(m)); s.order(a.name, ['app', 2]); await new Promise((ok) => setTimeout(ok, 1100)); assert.equal((await bringBack(s.w, () => {}))!.error, '');
  const db = openDb(join(s.w.dataDir, 'maker.db')); assert.equal(db.get<{ path: string }>('SELECT path FROM games')!.path, join(s.w.gamesDir, 'My Game')); db.close(); assert.equal(text(s.w.gamesDir, 'My Game', 'src', 'main.luau'), 'print(1)');
});

test('when something cannot be brought back, everything is as it was before', async () => {
  const s = setup(), a = await s.copy('day', Date.now() - 5000); s.say('later'); s.put(join(s.game, 'src', 'old.luau'), 'changed'); rmSync(join(s.game, 'src', 'main.luau')); s.put(join(s.game, 'src', 'main.luau', 'in the way.txt'), 'x'); // a folder where the file has to go
  s.order(a.name, ['app', 2]); const r = await bringBack(s.w, () => {}); assert.match(r!.error, /Everything is as it was before/); assert.equal(restoring(s.w), false); assert.deepEqual(s.say(), ['hello', 'later']); assert.equal(text(s.game, 'src', 'old.luau'), 'changed'); assert.equal(text(s.game, 'src', 'main.luau', 'in the way.txt'), 'x'); assert.deepEqual(readdirSync(join(s.game, 'src')).sort(), ['main.luau', 'old.luau']);
  s.order('Brick Foreman 2020-01-01 00-00-00', ['app']); assert.match((await bringBack(s.w, () => {}))!.error, /not there any more/); assert.equal(await bringBack(s.w, () => {}), null);
});

test('old backups go: two days in full, a week of days, a month of weeks, and three from before something was brought back', () => {
  const now = new Date(2026, 11, 31, 12).getTime(), day = 86_400_000, list = Array.from({ length: 60 }, (_, i) => ({ name: `d${i}`, at: now - i * day, kind: 'day' as const })), soon = { name: 'earlier today', at: now - 3_600_000, kind: 'day' as const }, again = { name: 'same day', at: now - 4 * day - 3_600_000, kind: 'day' as const }, before = Array.from({ length: 5 }, (_, i) => ({ name: `b${i}`, at: now - i * day, kind: 'before' as const }));
  const out = tooOld([...list, soon, again, ...before]), left = [...list, soon, again, ...before].map((x) => x.name).filter((n) => !out.includes(n)); assert.deepEqual(left.slice(0, 7), ['d0', 'd1', 'd2', 'd3', 'd4', 'd5', 'd6']); assert.equal(left.filter((n) => /^d/.test(n)).length, 11); assert.ok(out.includes('same day') && !out.includes('earlier today')); assert.deepEqual(left.slice(-3), ['b0', 'b1', 'b2']); assert.deepEqual(tooOld([]), []);
});

test('the owner chooses the folder once, then it happens by itself every day', async () => {
  const s = setup(); let again = 0; const b = backups({ ...s.w, changed: () => {}, games: () => [{ id: 2, path: s.game }], again: () => { again++; } });
  assert.equal(b.info().on, false); b.look(); assert.equal(b.busy(), false, 'off until a folder is chosen'); assert.throws(() => b.run(), /Choose a folder/);
  for (const bad of [join(s.game, 'x'), s.w.dataDir, s.root]) if (bad !== s.root) assert.throws(() => b.choose(bad), /cannot be inside/, bad); assert.throws(() => b.choose('nowhere'), /exists/);
  b.choose(s.to); assert.equal(b.info().folder, join(s.to, FOLDER), 'in a folder of its own'); assert.ok(b.busy()); assert.throws(() => b.choose(''), /Wait/); await b.done(); const i = b.info(); assert.deepEqual([i.error, i.list.length, i.running], ['', 1, null]); assert.match(i.sameDrive, /app's own data and a game/); b.look(); assert.equal(b.busy(), false, 'not twice a day');
  assert.throws(() => b.restore('x', ['app']), /not there/); assert.throws(() => b.restore(i.list[0].name, []), /Choose what/); assert.throws(() => b.restore(i.list[0].name, [7]), /Choose what/); b.restore(i.list[0].name, ['app', 2]); assert.equal(again, 1); assert.ok(restoring(s.w));
  // An old one of today that is a day old by now, and one the app was closed in the middle of.
  const f = join(i.folder, i.list[0].name, 'backup.json'), m = JSON.parse(readFileSync(f, 'utf8')); writeFileSync(f, JSON.stringify({ ...m, at: m.at - 25 * 3_600_000 })); const half = join(i.folder, 'Brick Foreman 2026-01-01 01-01-01'); mkdirSync(half); writeFileSync(join(half, 'backup.json'), JSON.stringify({ ...m, done: false })); const foreign = join(i.folder, 'My own notes'); mkdirSync(foreign); utimesSync(foreign, 1, 1);
  const next = backups({ ...s.w, changed: () => {}, games: () => [], again: () => {} }); assert.equal(next.info().folder, i.folder, 'remembered'); await new Promise((ok) => setTimeout(ok, 1100)); next.look(); assert.ok(next.busy()); await next.done(); assert.equal(next.info().list.length, 2); assert.equal(existsSync(half), false); assert.ok(existsSync(foreign)); next.choose(''); assert.equal(next.info().on, false); assert.equal(backupsIn(i.folder).length, 2, 'turning it off deletes nothing');
});

/** While fn runs, reading or writing fails wherever bad says so, the way a damaged drive does. */
async function damage(fails: { copy?: (from: string) => unknown; open?: (f: string) => boolean }, fn: () => Promise<void>) {
  const { copyFile, open } = fsp, eio = () => Object.assign(new Error('EIO: i/o error'), { code: 'EIO' }); Object.assign(fsp, { copyFile: async (a: any, b: any, m?: any) => { const e = fails.copy?.(String(a)); if (e) throw e === true ? eio() : e; return copyFile(a, b, m); }, open: async (f: any, ...r: any[]) => { if (fails.open?.(String(f))) throw eio(); return (open as any)(f, ...r); } }); syncBuiltinESMExports();
  try { await fn(); } finally { Object.assign(fsp, { copyFile, open }); syncBuiltinESMExports(); }
}
test('a file the drive cannot read is named, everything else is saved, and bringing that back leaves the file alone', async () => {
  const s = setup(), bad = join(s.game, 'src', 'old.luau'); let tries = 0;
  await damage({ copy: (f) => f === bad && !!++tries }, async () => {
    const a = await s.copy('day', Date.now() - 5000), at = join(s.to, a.name); assert.deepEqual([a.damaged, a.missed, tries], [[bad], [], 1]); assert.equal(existsSync(join(at, 'games', '2-my-game', 'src', 'old.luau')), false); assert.equal(text(at, 'games', '2-my-game', 'src', 'main.luau'), 'print(1)'); assert.equal(existsSync(join(at, 'try.tmp')), false);
    s.put(join(s.game, 'src', 'main.luau'), 'worse'); s.order(a.name, [2]); const r = await bringBack(s.w, () => {}); assert.deepEqual([r!.error, r!.missed], ['', [bad]]); assert.equal(text(s.game, 'src', 'main.luau'), 'print(1)'); assert.equal(text(bad), 'old');
  });
});
test('a backup drive that fails, or a game drive that goes away, does not pass for a backup', async () => {
  const s = setup(); await damage({ copy: (f) => f.endsWith('main.luau'), open: (f) => f.endsWith('try.tmp') }, async () => { await assert.rejects(s.copy(), /has an error and could not be written to/); }); assert.equal(backupsIn(s.to).length, 0);
  const away = `${s.game} gone`; await damage({ copy: (f) => f.endsWith('main.luau') && f.startsWith(s.game) && (renameSync(s.game, away), Object.assign(new Error('ENOENT'), { code: 'ENOENT' })) }, async () => { await assert.rejects(s.copy(), /cannot be reached any more/); }); assert.equal(backupsIn(s.to).length, 0);
});
