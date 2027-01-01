import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { aimed, keyName, typed, checkScreen, screenArea, switchDevice } from '../server/devices.ts';
import { openDb } from '../server/db.ts';
import { Engine } from '../server/engine.ts';
import { checkSteps, record } from '../server/video.ts';
import { loadConfig } from '../server/config.ts';
import { findRojo } from '../server/rojo.ts';
import { studioDesk } from '../server/desk.ts';
import type { Runner, RunResult } from '../server/runner.ts';
import type { Content } from '../server/filetools.ts';

const root = mkdtempSync(join(tmpdir(), 'rgm-video-')), was = process.env.LOCALAPPDATA; after(() => { process.env.LOCALAPPDATA = was; rmSync(root, { recursive: true, force: true, maxRetries: 5 }); });
const say = (v: unknown): Content[] => [{ type: 'text', text: typeof v === 'string' ? v : JSON.stringify(v) }];
/** Studio as far as videos and devices need it. */
function studio(o: { video?: string; screen?: object } = {}) {
  const calls: { name: string; args: any }[] = []; let n = 0;
  return { calls, use: async (name: string, args: any = {}): Promise<Content[]> => {
    calls.push({ name, args });
    if (name === 'screen_capture') return [{ type: 'image', data: Buffer.from(`still ${++n}`).toString('base64'), mime: 'image/jpeg' }];
    if (name === 'video_capture') { if (args.is_start) return say('Success'); const dir = join(root, 'Roblox', 'tmp-capture-storage', 'mcp', `E35EBED6-8579-40DF-A493-${String(n).padStart(12, '0')}`), f = o.video ?? join(dir, 'wob.mp4'); if (o.video === undefined) { mkdirSync(dir, { recursive: true }); writeFileSync(f, 'a video, 0123456789'); } return say({ status: 'completed', artifacts: { video: f } }); }
    if (name === 'character_navigation' && args.instance_path) throw new Error('No such thing');
    if (name === 'execute_luau' && /StudioDeviceSimulatorService/.test(args.code)) return say(/"form":"Console"/.test(args.code) ? { name: 'Xbox One', x: 1919, y: 1079 } : /"form"/.test(args.code) ? { name: 'Samsung Galaxy A06', x: 718, y: 339 } : { name: 'computer', x: 1200, y: 800 });
    if (name === 'execute_luau' && /buttons = 0/.test(args.code)) return say(o.screen ?? { buttons: 2, off: {}, over: ['Shop.Buy and Shop.Close'], small: ['Shop.Close: 20 by 20'], text: [], jump: [], unpickable: [], picked: '' });
    return say('ok');
  } };
}

test('a video is recorded while the steps are played, moved to us, and taken away from Studio', async () => {
  process.env.LOCALAPPDATA = root; const dir = join(root, 'shots'), s = studio();
  const v = await record(s.use, [{ key: 'W', hold: 0.2 }, { walk_to: 'game.Workspace.Gone' }, { click: 'LocalPlayer.PlayerGui.Shop.Buy' }, { run: 'return 1', side: 'Server' }, { wait: 0.1 }], { dir, name: 'a.mp4' }, { from: [1, 2, 3], at: [0, 0, 0] });
  assert.equal(readFileSync(join(dir, 'a.mp4'), 'utf8'), 'a video, 0123456789'); assert.deepEqual(readdirSync(join(root, 'Roblox', 'tmp-capture-storage', 'mcp')), []); assert.equal(v.stills.length, 5); assert.deepEqual(v.notes, ['Step 2 failed: No such thing']);
  const names = s.calls.filter((c) => c.name !== 'screen_capture').map((c) => c.name); assert.deepEqual(names, ['execute_luau', 'video_capture', 'user_keyboard_input', 'character_navigation', 'user_mouse_input', 'execute_luau', 'video_capture', 'execute_luau']);
  assert.match(s.calls.at(-1)!.args.code, /CameraType\.Custom/, 'the player gets the camera back'); assert.equal(s.calls.find((c) => c.args.code === 'return 1')!.args.datamodel_type, 'Server');
});
test('only what Studio itself recorded is taken, and the steps are checked before anything runs', async () => {
  process.env.LOCALAPPDATA = root; const mine = join(root, 'holiday.mp4'); writeFileSync(mine, 'mine');
  for (const f of [mine, join(root, 'Roblox', 'tmp-capture-storage', '..', '..', 'holiday.mp4'), '']) await assert.rejects(record(studio({ video: f }).use, [{ wait: 0.1 }], { dir: join(root, 'shots'), name: 'b.mp4' }), /did not hand over a video/);
  assert.ok(existsSync(mine)); assert.ok(!existsSync(join(root, 'shots', 'b.mp4')));
  assert.throws(() => checkSteps([{ wait: 1, key: 'W' }]), /Step 1 needs exactly one/); assert.throws(() => checkSteps([{ hold: 2 }]), /exactly one/); assert.throws(() => checkSteps([{ wait: 15 }, { key: 'W', hold: 9 }]), /would take 24 seconds/);
});
test('a device is chosen by name, and what does not fit is told in plain words', async () => {
  const s = studio(); assert.equal((await switchDevice(s.use, 'Client', 'small phone', false)).name, 'Samsung Galaxy A06'); assert.match(s.calls[0].args.code, /LandscapeLeft/); await switchDevice(s.use, 'Client', 'phone', true); assert.match(s.calls[1].args.code, /Portrait/);
  await assert.rejects(switchDevice(s.use, 'Client', 'console', true), /Only phones and tablets/);
  const on = await checkScreen(s.use, 'Client', 'small phone'); assert.match(on, /2 things to press/); assert.match(on, /On top of each other: Shop\.Buy and Shop\.Close/); assert.match(on, /Too small for a finger.*20 by 20/); assert.ok(!/off the screen/.test(on) && !/controller/.test(on));
  assert.match(await checkScreen(studio({ screen: { buttons: 1, picked: '' } }).use, 'Client', 'console'), /Nothing is picked for the controller[^]*Everything is on the screen/);
});
test('an agent hands in a phone picture and a video, and old videos go after a month', async () => {
  process.env.LOCALAPPDATA = root; const cfg = loadConfig({ dataDir: join(root, 'data'), libraryDir: join(root, 'library'), gamesDir: join(root, 'games'), review: false }), db = openDb(join(cfg.dataDir, 't.db')), s = studio(), open: string[] = [], said: string[] = [];
  const desk = studioDesk({ changed: () => {}, found: () => true, start: (f) => { open.push(f); return { alive: () => true, close: async () => { open.length = 0; } }; }, connect: async () => ({ close: () => {}, call: async (name, args) => name === 'list_roblox_studios' ? say({ studios: open.map((file) => ({ id: 'w', file })) }) : s.use(name, args) }) });
  const runner: Runner = (o) => { const use = async (n: string, a: any = {}) => { const r = await o.tools.find((t) => t.name === n)!.run(a); said.push(typeof r === 'string' ? r : JSON.stringify(r)); return r; }, work = async () => {
    if (!o.tools.some((t) => t.name === 'submit_for_review')) return; assert.match(o.system, /Most players are on phones/);
    mkdirSync(join(o.cwd, 'src/server'), { recursive: true }); writeFileSync(join(o.cwd, 'src/server/A.server.luau'), 'print(1)\n'); await assert.rejects(use('studio_device', { device: 'phone', upright: false }), /open_studio first/); await use('open_studio');
    await assert.rejects(use('studio_video', { name: 'Gate', steps: [{ wait: 0.1 }] }), /studio_play first/); await use('studio_play', { on: true }); await use('studio_device', { device: 'small phone', upright: false });
    await use('studio_screenshot', { name: 'The shop', side: 'Client' }); await use('studio_check_screen'); await use('studio_device', { device: 'computer', upright: false });
    await use('studio_video', { name: 'Gate', steps: [{ wait: 0.1 }] }); await assert.rejects(use('studio_video', { name: 'The shop', steps: [{ wait: 0.1 }] }), /picture already has that name/); await use('studio_video', { name: 'Gate', steps: [{ wait: 0.1 }] });
    await use('submit_for_review', { summary: 's', how_to_check: 'h', method: '' }); };
    return { push: () => false, stop: () => {}, done: work().then((): RunResult => ({ ok: true, stopped: false, undelivered: [] }), (e): RunResult => ({ ok: false, stopped: false, error: e.stack, undelivered: [] })) }; };
  const engine = new Engine({ cfg, db, runner, desk, rojo: findRojo(), trends: {} as any, vf: {} as any }), game = await engine.createGame('Video'), id = db.run('INSERT INTO tasks(game_id,title,role,brief,depends_on,created,updated) VALUES(?,?,?,?,?,1,1)', game.id, 'Gate', 'scripter', 'Gate', '[]'); engine.tick();
  for (let i = 0; i < 900 && !['review', 'failed'].includes(engine.task(id).status); i++) await new Promise((r) => setTimeout(r, 20)); assert.equal(engine.task(id).status, 'review', engine.task(id).error ?? '');
  const pics = JSON.parse(db.get<{ pictures: string }>('SELECT pictures FROM reviews')!.pictures), shots = join(cfg.dataDir, 'shots'), films = () => readdirSync(shots).filter((f) => f.endsWith('.mp4'));
  assert.deepEqual(pics.map((p: any) => [p.name, p.on ?? '', !!p.video]), [['The shop', 'small phone', false], ['Gate', '', true]]); assert.deepEqual(films(), [pics[1].video], 'the one it replaced is gone'); assert.ok(said.some((x) => /This is now a small phone \(Samsung Galaxy A06\), with a view of 718 by 339/.test(x)));
  engine.oldVideos(Date.now() + 40 * 86_400_000); assert.equal(films().length, 1, 'still waiting for the owner'); db.update('tasks', id, { status: 'approved' }); engine.oldVideos(); assert.equal(films().length, 1); engine.oldVideos(Date.now() + 40 * 86_400_000); assert.equal(films().length, 0); assert.ok(existsSync(join(shots, pics[1].shot)));
  await desk.shutdown(); db.close();
});

test('on a phone with a notch a click by name or place is moved to where Studio really clicks', async () => {
  const code: string[] = [], use = (async (_: string, a: any) => { code.push(a.code); return [{ type: 'text', text: JSON.stringify(/w = w/.test(a.code) ? { x: -62, y: -78, w: 874, h: 401 } : { dx: 62, dy: 20, at: [[234, 89.75], false] }) }]; }) as any;
  assert.deepEqual(await screenArea(use), { x: -62, y: -78, w: 874, h: 401 });
  assert.deepEqual(await aimed(use, [{ action: 'mouseButtonClick', instance_path: 'LocalPlayer.PlayerGui.Shop.Buy' }, { action: 'moveTo', x: 10, y: 5 }, { action: 'wait' }, { action: 'moveTo', instance_path: 'Nowhere' }] as any[]), [{ action: 'mouseButtonClick', x: 296, y: 110 }, { action: 'moveTo', x: 72, y: 25 }, { action: 'wait' }, { action: 'moveTo', instance_path: 'Nowhere' }]);
  code.length = 0; await aimed(use, [{ action: 'wait' }] as any[]); assert.equal(code.length, 0);
});

test('keys and text go to Studio under the names it knows', () => {
  assert.deepEqual(['w', '1', 'Enter', 'Left arrow', 'ArrowUp', 'shift', 'LeftShift', 'ButtonX', '-', ' '].map(keyName), ['W', 'One', 'Return', 'Left', 'Up', 'LeftShift', 'LeftShift', 'ButtonX', 'Minus', 'Space']);
  assert.deepEqual(typed([{ action: 'textInput', text: 'JDM Kings' }, { action: 'keyPress', key_code: 'enter' }]), [{ action: 'textInput', text_inputs: 'JDM Kings' }, { action: 'keyPress', key_code: 'Return' }]);
});
