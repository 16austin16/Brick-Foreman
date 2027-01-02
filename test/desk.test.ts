// Agents use Studio at the same time, each in a window of its own, never one of the owner's, and wait when there is no room.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { loadConfig } from '../server/config.ts';
import { crashWatch } from '../server/crashlog.ts';
import { openDb } from '../server/db.ts';
import { openInStudio, studioDesk, studioFolder, type DeskDeps } from '../server/desk.ts';
import { smaller } from '../server/images.ts';
import { Engine } from '../server/engine.ts';
import { findRojo } from '../server/rojo.ts';
import { OUT_OF_STEPS, type RunOptions, type Runner, type RunResult } from '../server/runner.ts';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms)), cleanup: (() => void)[] = []; after(() => cleanup.forEach((f) => f()));
/** Studio as the desk sees it. The owner's own places are open all along. */
function fake(o: Partial<DeskDeps> & { deaf?: boolean; /** Studio has no connection now. */ cut?: () => boolean; /** These windows show the message of a crash and answer nothing. */ broken?: Set<string> } = {}) {
  const open = new Map<string, string>(), calls: { name: string; args: any }[] = [], log: string[] = []; let most = 0, n = 0;
  const desk = studioDesk({ found: () => true, changed: () => {}, free: () => 100, limit: () => 1, ...o,
    start: (file) => { const id = `w${++n}`; assert.ok(existsSync(file)); open.set(id, file); most = Math.max(most, open.size); log.push(`open ${id}`); return { alive: () => open.has(id), crashed: () => o.broken?.has(id) ? 'Device removed' : null, close: async (force) => { await wait(15); if (open.delete(id)) log.push(`${force ? 'force' : 'close'} ${id}`); } }; },
    connect: async () => { const hung: ((e: Error) => void)[] = []; return { close: () => hung.forEach((no) => no(new Error('Connection closed'))), call: async (name, args: any) => { if (o.broken?.has(args.studio_id)) return new Promise<never>((_, no) => { hung.push(no); }); if (o.cut?.()) { if (name === 'list_roblox_studios') return [{ type: 'text', text: '{"studios":[]}' }]; throw new Error('No Roblox Studio instances are connected. Ask the user to confirm that Studio is running'); } calls.push({ name, args });
      if (name === 'list_roblox_studios') return [{ type: 'text', text: JSON.stringify({ studios: [{ id: 'owner', name: 'My Game', placeId: 5 }, { id: 'owner2', name: null, file: 'agent-test-1.rbxl.rbxl' }, ...(o.deaf ? [] : [...open].map(([id, f]) => ({ id, name: null, file: basename(f) })))] }) }];
      if (name === 'screen_capture') return [{ type: 'image', data: 'aGk=', mime: 'image/jpeg' }]; if (name === 'get_console_output') return [{ type: 'text', text: 'a\na\na\nb' }]; return [{ type: 'text', text: 'ok' }]; } }; } });
  cleanup.push(() => void desk.shutdown()); return { desk, open, calls, log, most: () => most, gone: (id: string) => open.delete(id) };
}
const dir = mkdtempSync(join(tmpdir(), 'desk-')); cleanup.push(() => rmSync(dir, { recursive: true, force: true })); let made = 0;
const seat = (task: number) => ({ task, title: `Task ${task}`, who: 'Scripter', game: 1, gameName: 'G' }), build = async () => { const f = join(dir, `agent-test-${++made}.rbxl`); writeFileSync(f, 'x'); return f; };

describe('studio desk', { concurrency: true }, () => {
test('without room for more: one at a time, in order, and each call goes only to the agent\'s own window', async () => {
  const x = fake(), order: number[] = []; await assert.rejects(x.desk.call(1, 'start_stop_play', {}), /open_studio first/);
  await x.desk.open(seat(1), build); const two = x.desk.open(seat(2), build).then(() => order.push(2)), three = x.desk.open(seat(3), build).then(() => order.push(3));
  assert.equal(x.desk.state().using[0].task, 1); assert.deepEqual(x.desk.state().waiting.map((w) => w.task), [2, 3]); await assert.rejects(x.desk.call(2, 'execute_luau', {}), /open_studio first/);
  await x.desk.call(1, 'execute_luau', { studio_id: 'owner', code: 'x' }); await x.desk.open(seat(1), build); assert.deepEqual(x.log, ['open w1', 'close w1', 'open w2'], 'opened again with the newest files'); assert.deepEqual(order, []);
  await x.desk.leave(1); await two; assert.equal(x.desk.state().using[0].task, 2); await x.desk.leave(2); await three; await x.desk.leave(3);
  assert.deepEqual(order, [2, 3]); assert.equal(x.most(), 1); assert.equal(x.open.size, 0); assert.deepEqual(x.desk.state().using, []);
  assert.ok(x.calls.filter((c) => c.name !== 'list_roblox_studios').every((c) => /^w\d$/.test(c.args.studio_id)), 'never the owner\'s windows'); assert.ok(x.calls.some((c) => c.name === 'save_place'));
});
test('before an update nobody gets a window any more, and whoever has one finishes in it', async () => {
  let slow: (() => void) | undefined; const x = fake({ limit: () => 2 }), says = /update comes/; await x.desk.open(seat(1), build);
  const opening = x.desk.open(seat(2), async () => { await new Promise<void>((ok) => { slow = ok; }); return build(); }), line = x.desk.open(seat(3), build), both = [assert.rejects(opening, says), assert.rejects(line, says)]; while (!slow) await wait(5); assert.equal(x.desk.state().waiting.length, 1);
  x.desk.hold('The update comes.'); slow(); await Promise.all(both); await assert.rejects(x.desk.open(seat(4), build), says); await assert.rejects(x.desk.together(1, 2), says); assert.deepEqual([x.desk.state().using.map((u) => u.task), x.desk.state().waiting, x.desk.room()], [[1], [], false]);
  assert.ok((await x.desk.call(1, 'execute_luau', {})).length, 'its window still works'); await x.desk.leave(1); await wait(40); assert.deepEqual(x.log, ['open w1', 'close w1'], 'and nobody takes its place');
  x.desk.hold(); await x.desk.open(seat(3), build); assert.equal(x.desk.state().using[0].task, 3); await x.desk.leave(3);
});
test('with room: together, but started one after another, and each closed on its own', async () => {
  let opening = 0, most = 0, memory = 100; const waits: string[] = [], x = fake({ limit: () => 3, free: () => memory, idleMs: 400 }), slow = async () => { const f = await build(); return f; };
  const start = x.desk.open.bind(x.desk), watch = setInterval(() => { opening = x.open.size - x.desk.state().using.filter((u) => ready.has(u.task)).length; most = Math.max(most, opening); }, 1), ready = new Set<number>();
  await Promise.all([1, 2, 3].map((n) => start(seat(n), slow).then(() => { ready.add(n); }))); clearInterval(watch); assert.ok(most <= 1, 'never two that are still starting'); assert.equal(x.most(), 3); assert.deepEqual(x.desk.state().using.map((u) => u.task), [1, 2, 3]);
  await Promise.all([1, 2, 3].map((n) => x.desk.call(n, `do${n}`, {}))); assert.deepEqual([1, 2, 3].map((n) => x.calls.find((c) => c.name === `do${n}`)!.args.studio_id), ['w1', 'w2', 'w3'], 'each only reaches its own');
  const four = start(seat(4), build, (why) => waits.push(why)); await wait(20); assert.equal(x.open.size, 3); assert.match(waits[0], /others are still using it/); memory = 5; await x.desk.leave(2); await wait(20); assert.deepEqual(x.desk.state().waiting.map((w) => w.task), [4], 'too little memory'); memory = 100; await four; assert.ok(!x.open.has('w2') && x.open.has('w1'));
  x.desk.free(3); await assert.rejects(x.desk.call(3, 'x', {}), /owner took Studio back/); await x.desk.call(4, 'x', {}); await x.desk.leave(1); await x.desk.leave(4); const alone = fake({ free: () => 1 }); await alone.desk.open(seat(1), build); await alone.desk.leave(1);
});
test('an update of Studio is used as soon as it is all there, and never next to windows of the old one', async () => {
  const root = join(dir, 'Roblox'), at = (d: string, f: string, minute: number) => { const p = join(root, 'Versions', d, f); mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, 'x'); utimesSync(p, minute * 60, minute * 60); }, note = (d: string, minute: number) => { const f = join(root, 'mcp.bat'); writeFileSync(f, `@echo off\r\nif exist "${join(root, 'Versions', d, 'StudioMCP.exe')}" ( x ) else (\r\n"%%B/..\\StudioMCP.exe" %*\r\n)`); utimesSync(f, minute * 60, minute * 60); }, now = () => basename(studioFolder(root) ?? 'none');
  assert.equal(now(), 'none'); for (const f of ['StudioMCP.exe', 'RobloxStudioBeta.exe', 'AppSettings.xml']) at('old', f, 100); assert.equal(now(), 'old'); note('old', 101); assert.equal(now(), 'old');
  for (const f of ['StudioMCP.exe', 'RobloxStudioBeta.exe']) at('new', f, 200); assert.equal(now(), 'old', 'still being downloaded'); at('new', 'AppSettings.xml', 200); assert.equal(now(), 'new'); note('new', 201); assert.equal(now(), 'new'); note('old', 300); assert.equal(now(), 'old', 'Roblox went back'); note('gone', 300); assert.equal(now(), 'new');
  let version = 'A', why = ''; const x = fake({ limit: () => 9, version: () => version }); await x.desk.open(seat(1), build); await x.desk.open(seat(2), build); version = 'B'; const three = x.desk.open(seat(3), build, (w) => { why = w; }); await wait(60); assert.equal(x.open.size, 2); assert.match(why, /update/); await x.desk.leave(1); await wait(60); assert.equal(x.open.size, 1); await x.desk.leave(2); await three; await x.desk.open(seat(4), build); assert.equal(x.open.size, 2); for (const t of [3, 4]) await x.desk.leave(t);
});
test('the owner\'s number of windows counts the ones of a test with several players, and one always may open', async () => {
  let windows = 2; const x = fake({ limit: () => 9, windows: () => windows }); let why = ''; await x.desk.open(seat(1), build); await x.desk.open(seat(2), build); const three = x.desk.open(seat(3), build, (w) => { why = w; }); await wait(60); assert.equal(x.open.size, 2); assert.match(why, /owner allows 2 Studio windows/);
  await assert.rejects(x.desk.together(1, 2), /owner allows 2 Studio windows[^]*needs 4: yours, one for the server and one for each player\. Test with one player/); await x.desk.leave(1); await three; assert.equal(x.open.size, 2); windows = 1; await x.desk.leave(2); const four = x.desk.open(seat(4), build); await wait(60); assert.equal(x.desk.state().waiting.length, 1); await x.desk.leave(3); await four; await x.desk.leave(4);
});
test('waiting in a running game is part of the test, and a slow agent gets time to think', async () => {
  const x = fake({ idleMs: 150, turnMs: 100_000, limit: () => 3 }); await x.desk.open(seat(1), build); await x.desk.open(seat(2), build); await x.desk.open({ ...seat(3), slow: true }, build); await x.desk.call(1, 'start_stop_play', { is_start: true }); const t0 = Date.now();
  while (x.desk.state().using.some((t) => t.task === 2)) await wait(10); assert.deepEqual(x.desk.state().using.map((t) => t.task), [1, 3], 'only the one that did nothing'); while (x.desk.state().using.length) await wait(10); assert.ok(Date.now() - t0 >= 590, 'but not for ever');
  await x.desk.open(seat(1), build); await x.desk.call(1, 'start_stop_play', { is_start: true }); await x.desk.call(1, 'start_stop_play', { is_start: false }); const t1 = Date.now(); while (x.desk.state().using.length) await wait(10); assert.ok(Date.now() - t1 < 500, 'the game is over, so the short time counts again');
});
test('nobody can keep it: stopped, idle, too long, window closed, or taken back', async () => {
  const x = fake({ idleMs: 200, turnMs: 100_000 }); await x.desk.open(seat(1), build); const two = x.desk.open(seat(2), build), stopped = assert.rejects(x.desk.open(seat(3), build), /Stopped/); await x.desk.leave(3); await stopped;
  await two; await assert.rejects(x.desk.call(1, 'x', {}), /did not use Studio for a while/); x.desk.free(); await assert.rejects(x.desk.call(2, 'x', {}), /owner took Studio back/); await assert.rejects(x.desk.open(seat(2), build), /owner took Studio back/); x.desk.fresh(2);
  await x.desk.open(seat(2), build); x.gone([...x.open.keys()][0]); await assert.rejects(x.desk.call(2, 'x', {}), /window was closed/); await x.desk.open(seat(4), build); await x.desk.leave(4);
  const y = fake({ idleMs: 400, turnMs: 100 }); await y.desk.open(seat(1), build); const next = y.desk.open(seat(2), build); for (const t0 = Date.now(); Date.now() - t0 < 5000 && y.desk.state().using[0]?.task === 1;) { await y.desk.call(1, 'x', {}).catch(() => {}); await wait(20); } await next; await assert.rejects(y.desk.call(1, 'x', {}), /Another agent was waiting/);
});
test('a booked window is left alone until its time is up, and only one can be booked', async () => {
  const x = fake({ idleMs: 100, turnMs: 50, limit: () => 2 }); assert.throws(() => x.desk.book(1, 30), /open_studio first/); await x.desk.open(seat(1), build); await x.desk.open(seat(2), build); const until = x.desk.book(1, 45); assert.ok(Math.abs(until - Date.now() - 45 * 60_000) < 1000);
  assert.deepEqual(x.desk.state().using.map((u) => u.until), [until, undefined]); assert.throws(() => x.desk.book(2, 5), /Another agent has booked its window until \d+:\d\d [AP]M/);
  const three = x.desk.open(seat(3), build); await three; assert.deepEqual(x.desk.state().using.map((u) => u.task), [1, 3], 'the one that is not booked made room'); await wait(300); assert.ok(x.desk.holds(1), 'neither idle nor waiting agents end it'); await x.desk.call(1, 'x', {});
  assert.ok(x.desk.book(1, 60) - until < 16 * 60_000 && x.desk.book(1, 60) <= Date.now() + 60 * 60_000, 'may be made longer'); assert.equal(x.desk.book(1, 0), 0); for (let i = 0; i < 300 && x.desk.holds(1); i++) await wait(20); await assert.rejects(x.desk.call(1, 'x', {}), /did not use Studio for a while|Another agent was waiting/); await x.desk.leave(3);
  const y = fake({ limit: () => 9, windows: () => 4 }), said: string[] = []; await y.desk.open(seat(1), build); y.desk.book(1, 30); await y.desk.open(seat(2), build); const many = assert.rejects(y.desk.together(2, 2, (w) => said.push(w)), /Studio was closed|Stopped/); await wait(30); assert.match(said[0], /booked its window until/);
  await y.desk.open(seat(3), build); assert.equal(y.open.size, 3, 'nobody waits for a test that cannot start yet'); await assert.rejects(y.desk.together(3, 2), /one more already waits/); assert.ok(y.desk.holds(3)); const four = y.desk.open(seat(4), build); await four; y.desk.book(1, 0); let why = ''; const five = y.desk.open(seat(5), build, (w) => { why = w; }); await wait(20); assert.match(why, /first in line/);
  await y.desk.leave(2); await many; await five; for (const t of [1, 3, 4, 5]) await y.desk.leave(t);
});
test('when Studio loses its connection for a moment, the same call goes through afterwards, once', async () => {
  let cut = false; const x = fake({ cut: () => cut, backMs: 400 }); await x.desk.open(seat(1), build); cut = true; setTimeout(() => { cut = false; }, 60); await x.desk.call(1, 'execute_luau', { code: 'a' }); assert.equal(x.calls.filter((c) => c.name === 'execute_luau').length, 1);
  cut = true; await assert.rejects(x.desk.call(1, 'execute_luau', { code: 'b' }), /did not get it back/); setTimeout(() => x.desk.free(1), 60); await assert.rejects(x.desk.call(1, 'execute_luau', { code: 'c' }), /owner took Studio back/); assert.equal(x.calls.filter((c) => c.name === 'execute_luau').length, 1);
});
test('a Studio that broke down is closed at once, and its agent comes first for a new one', async () => {
  const broken = new Set<string>(), x = fake({ broken }); await x.desk.open(seat(1), build); await x.desk.call(1, 'execute_luau', {}); const line = [2, 3].map((n) => x.desk.open(seat(n), build)); broken.add('w1');
  const from = Date.now(); await assert.rejects(x.desk.call(1, 'screen_capture', {}), /Studio broke down because the graphics card.*Call open_studio for a new one/); assert.ok(Date.now() - from < 2000, 'nobody waits for an answer that never comes'); await line[0]; assert.deepEqual(x.log, ['open w1', 'force w1', 'open w2'], 'nothing is asked of it any more');
  const back = x.desk.open(seat(1), build); await wait(5); assert.deepEqual(x.desk.state().waiting.map((w) => w.task), [1, 3], 'before the others'); await x.desk.leave(2); await back; assert.ok((await x.desk.call(1, 'execute_luau', {})).length, 'it goes on in the new one');
  await x.desk.leave(1); await line[1]; await x.desk.leave(3); const says: string[] = []; x.desk.fresh(1); for (let i = 0; i < 3; i++) { await x.desk.open(seat(1), build); broken.add([...x.open.keys()][0]); says.push(await x.desk.call(1, 'execute_luau', {}).then(() => 'answered', (e) => e.message)); } assert.match(says[1], /Call open_studio for a new one/); assert.match(says[2], /3rd time for this task\. Finish without Studio/); await wait(30); assert.equal(x.open.size, 0);
});
test('the log of Studio tells which window broke down, and a game cannot pretend it', () => {
  const logs = mkdtempSync(join(tmpdir(), 'rgm-logs-')); cleanup.push(() => rmSync(logs, { recursive: true, force: true })); const born = Date.UTC(2027, 0, 2, 0, 33, 15), name = (s: string, n: string) => join(logs, `0.751.0.7511608_20270102T${s}Z_Studio_${n}_last.log`), put = (f: string, s: string) => writeFileSync(f, s, { flag: 'a' });
  const top = (place: string) => `2027-01-02T00:33:16.255Z,0.25,42e0,6,Info [FLog::StudioMain] \n\nCommand line:\nC:\\Studio.exe --task RunScript --localPlaceFile C:\\b\\${place}\n`, crash = '2027-01-02T00:34:07.423Z,51.423988,42e0,6 [FLog::Error] DeviceError encountered, shutting down Studio: (DeviceD3D11RemovedError) Device removed (0x887a0006)';
  const mine = name('003316', 'AAAAA'), look = crashWatch('agent-test-7-abc.rbxl', logs, born); assert.equal(look(), null, 'no log yet'); put(name('001000', 'OLD00'), top('agent-test-7-abc.rbxl') + crash + '\n'); put(name('003320', 'OTHER'), top('agent-test-8-abc.rbxl') + crash + '\n'); assert.equal(look(), null, 'others do not count'); put(mine, top('Agent-Test-7-abc.rbxl')); assert.equal(look(), null);
  put(mine, `2027-01-02T00:34:01.000Z,45.1,42e0,6,Info [FLog::Output] ${crash}\n`); assert.equal(look(), null, 'what a game prints'); put(mine, 'x'.repeat(3_000_000) + '\n' + crash.slice(0, 60)); assert.equal(look(), null, 'half a line'); put(mine, crash.slice(60) + '\r\nmore\n'); assert.match(look()!, /^\(DeviceD3D11RemovedError\).*0x887a0006\)$/); assert.match(look()!, /0x887a0006/, 'it stays so');
  assert.equal(crashWatch('a.rbxl', join(logs, 'none'), born)(), null);
});
test('a crashed Studio does not keep a place open for ever', () => {
  const d = mkdtempSync(join(tmpdir(), 'rgm lock-')), place = join(d, 'a.rbxl'), lock = `${place}.lock`; cleanup.push(() => rmSync(d, { recursive: true, force: true })); const is = (pid: number) => { writeFileSync(lock, `${pid}\nRobloxStudioBeta\nPC\n`); return openInStudio(place); };
  assert.equal(openInStudio(place), false); writeFileSync(lock, '4711\nRobloxStudioBeta\n'); assert.equal(openInStudio(place, () => true), true); assert.ok(existsSync(lock), 'an open one stays');
  assert.equal(is(3_999_999), false, 'that Studio is gone'); assert.equal(existsSync(lock), false); assert.equal(is(process.pid), false, 'its number belongs to another program now'); writeFileSync(lock, 'what'); assert.equal(openInStudio(place), true, 'not understood, so left alone');
});
test('several players: finds only the windows of its own test, sends each call to the right one, and closes them', async () => {
  let here = ['s', 'p2', 'p1'], mark = '', by = '', running = false, ended: number[][] = [], slow = false, refuse = ''; const x = fake(), d: any = x.desk, got: [string, string, string][] = [], handed: string[] = [];
  const many = (extra: Partial<DeskDeps> = {}) => { const open = new Map<string, string>(); const desk = studioDesk({ found: () => true, changed: () => {}, free: () => 100, limit: () => 1, openMs: 1000, ...extra,
    start: (file) => { let k = 1; while (open.has(`w${k}`)) k++; const w = `w${k}`; open.set(w, file); return { alive: () => open.has(w), close: async () => { open.delete(w); if (by === w) running = false; }, kids: async () => running && by === w ? [11, 12, 13] : [], end: async (p) => { ended.push(p); running = false; } }; },
    connect: async () => ({ close: () => {}, call: async (name, a: any) => {
      const id = a.studio_id as string, say = (t: string) => [{ type: 'text' as const, text: t }]; if (name !== 'list_roblox_studios') got.push([name, id, a.datamodel_type ?? '']);
      if (name === 'list_roblox_studios') return say(JSON.stringify({ studios: [{ id: 'owner', name: 'My Game', file: 'Game.rbxl' }, { id: 'stranger', name: null }, ...[...open].map(([id, f]) => ({ id, name: null, file: basename(f) })), ...(running ? here.slice(0, slow ? 1 : undefined).map((id) => ({ id, name: null })) : [])] }));
      if (/ExecuteMultiplayerTestAsync/.test(a.code ?? '')) { mark = /mark = "(\w+)"/.exec(a.code)![1]; running = !refuse; by = id; return say('started'); }
      if (/LeaveTest/.test(a.code ?? '')) { here = here.filter((p) => p !== id); throw new Error('the window is gone'); } if (/AddPlayers/.test(a.code ?? '')) { here.push('p3'); return say('ok'); } if (/HandOver/.test(a.code ?? '')) { handed.push(/"(\d+>\d+)"/.exec(a.code)![1]); return say('<yes>'); }
      const asked = /GetPlayerByUserId\(-(\d+)\)/.exec(a.code ?? ''); if (asked) return say(`<${here.includes(`p${asked[1]}`)}>`);
      if (a.lost) throw new Error('MCP error -32001: Request timed out'); if (/GetTestArgs/.test(a.code ?? '')) { const side = id === 's' || id === 'stranger' ? 'Server' : 'Client'; if (a.datamodel_type !== side) throw new Error('not here'); return say(id === 'stranger' ? '<other|server>' : `<${mark}|${id === 's' ? 'server' : id.slice(1)}>`); }
      if (/BrickForemanTogether/.test(a.code ?? '')) return say(`<${refuse}>`); return say(`${name} ${id}`); } }) }); cleanup.push(() => void desk.shutdown()); return desk; };
  const desk = many(), say = async (n: string, a: object) => (await desk.call(1, n, a)).map((c: any) => c.text).join('|'); await assert.rejects(desk.together(1, 2), /open_studio first/); await desk.open(seat(1), build); assert.equal(desk.players(1), 1); assert.throws(() => desk.player(1, 1), /Only one player/);
  const start = desk.together(1, 2); await assert.rejects(desk.call(1, 'execute_luau', { datamodel_type: 'Edit' }), /still starting/); await start; assert.equal(desk.players(1), 2);
  assert.equal(await say('execute_luau', { datamodel_type: 'Client' }), 'execute_luau p1'); desk.player(1, 2); assert.equal(await say('screen_capture', { datamodel_type: 'Client' }), 'screen_capture p2'); assert.equal(await say('execute_luau', { datamodel_type: 'Server' }), 'execute_luau s'); assert.equal(await say('execute_luau', { datamodel_type: 'Edit' }), 'execute_luau w1'); assert.equal(await say('user_keyboard_input', {}), 'user_keyboard_input p2');
  got.length = 0; await say('user_mouse_input', { datamodel_type: 'Client' }); assert.deepEqual(got.map(([n, id]) => `${n} ${id}`), ['execute_luau p2', 'user_mouse_input p2'], 'the player list is closed before a click, in the same window'); await assert.rejects(desk.call(1, 'user_mouse_input', { datamodel_type: 'Client', lost: true }), /Look at the game first/);
  assert.equal(await say('get_console_output', {}), '--- Server|get_console_output s|--- Player1|get_console_output p1|--- Player2|get_console_output p2'); assert.throws(() => desk.player(1, 3), /There are 2 players/); await assert.rejects(desk.together(1, 2), /running already/);
  // One leaves and comes back under a new number.
  assert.equal(await desk.rejoin(1, 2, false), null); desk.player(1, 2); await assert.rejects(say('screen_capture', { datamodel_type: 'Client' }), /Player2 has left/); assert.equal(await say('execute_luau', { datamodel_type: 'Server' }), 'execute_luau s'); await assert.rejects(desk.rejoin(1, 2, false), /has left already/); await assert.rejects(desk.rejoin(1, 1, false), /ends with its last player/); assert.doesNotMatch(await say('get_console_output', {}), /Player2/);
  desk.player(1, 1); assert.deepEqual(await desk.rejoin(1, 2, true), { id: 3, saves: true }); assert.deepEqual(handed, ['2>3']); assert.equal(await say('screen_capture', { datamodel_type: 'Client' }), 'screen_capture p3', 'still the second player'); await assert.rejects(desk.rejoin(1, 2, true), /still in the game/);
  assert.match(await say('start_stop_play', { is_start: false }), /over/); assert.deepEqual(ended.at(-1)!.sort(), [11, 12, 13]); assert.equal(desk.players(1), 1); assert.equal(await say('execute_luau', { datamodel_type: 'Client' }), 'execute_luau w1');
  // Given back, or not even started: nothing stays open.
  here = ['s', 'p2', 'p1']; await desk.together(1, 2); await desk.leave(1); assert.equal(ended.length, 2); assert.equal(running, false); await desk.open(seat(1), build);
  refuse = 'not in this place'; await assert.rejects(desk.together(1, 2), /could not start a test with 2 players: not in this place/); refuse = ''; slow = true; await assert.rejects(desk.together(1, 2), /opened only 1 of 3/); assert.equal(running, false); slow = false; assert.equal(await say('x', {}), 'x w1', 'the agent can go on alone'); await desk.leave(1);
  // Others have windows open: it waits for room, goes before those who want a new one, and a second such test does not block the first.
  let windows = 4; const line = many({ limit: () => 9, windows: () => windows }), waits: string[] = []; await line.open(seat(1), build); await line.open(seat(2), build); await assert.rejects(line.together(1, 3), /needs 5[^]*Test with 2 players/); let on = false; const wants = line.together(1, 2, (w) => waits.push(w)).then(() => { on = true; });
  let turn = ''; const late = line.open(seat(3), build, (w) => { turn = w; }); await wait(60); assert.equal(on, false); assert.match(waits.join(), /^a test with 2 players needs 4 of the 4 windows/); assert.match(turn, /first in line, for a test with several players/); assert.equal(line.room(), false);
  await assert.rejects(line.together(2, 2), /Your turn comes next: call open_studio/); await wants; assert.equal(line.players(1), 2); assert.equal(line.state().waiting.length, 1, 'the new window waits until the test is over'); await line.call(1, 'start_stop_play', { is_start: false }); await late; assert.equal(line.state().using.length, 2);
  const given = line.together(1, 2); given.catch(() => {}); await wait(30); await line.leave(1); await assert.rejects(given, /closed|Stopped/); assert.equal(line.room(), true, 'nobody is held up by one who left'); const lowered = line.open(seat(1), build); await lowered; const none = line.together(1, 2); none.catch(() => {}); await wait(30); windows = 3; await assert.rejects(none, /owner allows 3[^]*one player/); await line.leave(1); await line.leave(3);
  assert.ok(got.filter(([, id]) => id === 'stranger').every(([n, , side]) => n === 'execute_luau' && side), 'another window is only asked who it is'); assert.ok(!got.some(([, id]) => id === 'owner'), 'windows with a file are not even asked');
  let free = 100; const poor = many({ free: () => free }); await poor.open(seat(1), build); free = 6; const n = got.length; await assert.rejects(poor.together(1, 2), /not have enough free memory for 3 more/); assert.equal(got.length, n); await poor.leave(1); void d;
});
test('a Studio that does not answer is closed again, explained, and does not block the next agent', async () => {
  const x = fake({ deaf: true, openMs: 100 }); const one = assert.rejects(x.desk.open(seat(1), build), /Enable Studio as MCP server/), two = assert.rejects(x.desk.open(seat(2), async () => { throw new Error('does not build'); }), /does not build/); await one; await two; assert.equal(x.open.size, 0); assert.deepEqual(x.desk.state().using, []);
});
test('agents that write code get Studio, wait when there is no room, and always close it', async () => {
  const root = mkdtempSync(join(tmpdir(), 'rgm-')), cfg = loadConfig({ dataDir: join(root, 'data'), libraryDir: join(root, 'library'), gamesDir: join(root, 'games'), maxAgents: 2, review: true }), db = openDb(join(cfg.dataDir, 't.db')), x = fake(), seen: RunOptions[] = [], runs: Record<number, RunOptions[]> = {};
  const runner: Runner = (o) => {
    seen.push(o); let stop = () => {}; const stopped = new Promise<void>((r) => { stop = r; }), use = async (n: string, a: any = {}) => { const t = o.tools.find((t) => t.name === n); if (!t) throw new Error(`no tool ${n}`); return await t.run(a); };
    const id = Number(basename(o.cwd)); (runs[id] ??= []).push(o);
    const work = async () => {
      if (o.tools.some((t) => t.name === 'finish_check')) { await assert.rejects(use('open_studio'), /no tool/); await use('finish_check', { ok: true, report: 'Read it', fixes: '' }); return; }
      if (!o.tools.some((t) => t.name === 'submit_for_review')) return;
      if (/Long|Halts/.test(o.prompt) && runs[id].length === 1) { await assert.rejects(use('studio_find_faults'), /open_studio/); await use('open_studio'); await use('studio_play', { on: true }); assert.match(await use('studio_book', { minutes: 30 }) as string, /yours until/); o.onEvent({ kind: 'text', text: 'Testing' } as any); throw new Error(OUT_OF_STEPS); }
      if (/Long/.test(o.prompt)) { assert.equal(x.open.size, 1); assert.equal(((await use('studio_look', { side: 'Client' })) as any)[0].type, 'image'); await assert.rejects(use('studio_find_faults'), /Stop playing first/, 'it knows that the game is playing'); await use('studio_play', { on: false }); writeFileSync(join(o.cwd, 'src/Long.luau'), 'return 1\n'); await use('submit_for_review', { summary: 's', how_to_check: 'h', method: '', no_pictures: 'Nothing visible' }); return; }
      mkdirSync(join(o.cwd, 'src/server'), { recursive: true }); writeFileSync(join(o.cwd, `src/server/A${id}.server.luau`), 'print(1)\n'); await use('open_studio'); const made = join(cfg.dataDir, 'builds'); assert.match(readFileSync(join(made, readdirSync(made).find((f) => f.startsWith(`agent-test-${id}-`) && f.endsWith('.luau'))!), 'utf8'), /"quiet":"-- Only in the Studio copies/, 'the owner does not hear agents'); if (/One/.test(o.prompt)) for (let i = 0; i < 300 && !x.desk.state().waiting.length; i++) await wait(10); await use('studio_play', { on: true });
      assert.deepEqual(await use('studio_output'), [{ type: 'text', text: 'a (3 times)\nb' }]); assert.equal(((await use('studio_look', { side: 'Client' })) as any)[0].type, 'image'); assert.match(((await use('studio_look', { side: 'Client' })) as any)[0].text, /Exactly the same picture/); await assert.rejects(async () => use('studio_walk', {}), /Say where/);
      if (/Forgets/.test(o.prompt)) return void await wait(50); await use('submit_for_review', { summary: 's', how_to_check: 'h', method: '', no_pictures: 'Nothing visible' }); assert.ok(!x.desk.state().using.some((u) => u.task === id), 'handing in closes it');
    };
    return { push: () => false, stop, done: Promise.race([work(), stopped]).then((): RunResult => ({ ok: true, stopped: false, undelivered: [] }), (e): RunResult => ({ ok: false, stopped: false, error: e.message, undelivered: [] })) };
  };
  const engine = new Engine({ cfg, db, runner, desk: x.desk, rojo: findRojo(), trends: {} as any, vf: {} as any }); cleanup.push(() => { db.close(); rmSync(root, { recursive: true, force: true, maxRetries: 5 }); });
  const game = await engine.createGame('Desk'), add = (title: string) => { const id = db.run('INSERT INTO tasks(game_id,title,role,brief,depends_on,created,updated) VALUES(?,?,?,?,?,1,1)', game.id, title, 'scripter', title, '[]'); engine.tick(); return id; };
  const ends = async (id: number, status: string) => { for (let i = 0; i < 600 && (engine.task(id).status !== status || engine.state(game.id).tasks.find((t) => t.id === id)!.busy); i++) await wait(20); assert.equal(engine.task(id).status, status, engine.task(id).error ?? ''); };
  const ids = ['One', 'Two', 'Forgets'].map(add); await ends(ids[0], 'review'); await ends(ids[1], 'review'); await ends(ids[2], 'failed'); assert.equal(x.most(), 1); assert.equal(x.open.size, 0); assert.deepEqual(engine.state(game.id).studio, { using: [], waiting: [] });
  assert.ok(db.all<{ text: string }>(`SELECT text FROM events WHERE text LIKE 'Waiting for Studio:%'`).length > 0); const reviewer = seen.find((o) => o.tools.some((t) => t.name === 'finish_check'))!; assert.ok(!/open_studio/.test(reviewer.system) && /only for bugs and syntax/.test(reviewer.system)); assert.deepEqual(reviewer.tools.map((t) => t.name), ['run_luau', 'finish_check']); assert.match(reviewer.system, /its own Studio window, where running code needs Play/);
  const long = add('Long'); for (let i = 0; i < 600 && !runs[long]?.[1]; i++) await wait(20); assert.match(runs[long][1].prompt, /Your Studio window is still open, just as you left it/); await ends(long, 'review'); assert.equal(x.open.size, 0);
  const halt = add('Halts'), tick = engine.tick.bind(engine); engine.tick = () => {}; for (let i = 0; i < 600 && !(runs[halt] && engine.task(halt).status === 'queued'); i++) await wait(20); await wait(50); assert.equal(engine.task(halt).status, 'queued'); assert.equal(x.open.size, 1); engine.stop(halt); engine.tick = tick; assert.equal(engine.task(halt).status, 'stopped'); for (let i = 0; i < 100 && x.open.size; i++) await wait(20); assert.equal(x.open.size, 0, 'stopped between two runs, so its window closes');
  engine.setSettings({ studio: false }); seen.length = 0; const off = add('Off'); await ends(off, 'failed'); assert.match(engine.task(off).error!, /no tool open_studio/); assert.match(seen[0].system, /You cannot run the game/); assert.ok(!seen[0].system.includes('open_studio'));
});
});

test('the helper that keeps Studio behind other windows starts on this PC', { skip: process.platform !== 'win32' }, async () => {
  const { readyBehind } = await import('../server/behind.ts'), up = setInterval(() => {}, 200); try { assert.equal(await readyBehind(), true); } finally { clearInterval(up); }
});
test('a picture for a quick check is made smaller, and stays as it is when that fails', async () => {
  const head = (w: number, h: number) => { const b = Buffer.alloc(33); b.writeUInt32BE(0x89504e47, 0); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return { data: b.toString('base64'), mime: 'image/png' }; }, jobs: any[] = [], draw = async (d: any) => { jobs.push(d); return Buffer.from('small'); }, wide = head(1920, 886), little = head(800, 600);
  assert.deepEqual(await smaller(wide, draw, 1120), { data: Buffer.from('small').toString('base64'), mime: 'image/png' }); assert.deepEqual([jobs[0].width, jobs[0].height], [1120, 517]); assert.equal(await smaller(little, draw, 1120), little); assert.equal(jobs.length, 1); assert.equal(await smaller(wide, async () => { throw new Error('no window'); }, 1120), wide);
});
