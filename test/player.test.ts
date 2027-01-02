// An agent that plays the game as somebody who knows nothing about it: nothing of what the studio knows may reach it.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { z } from 'zod';
import { loadConfig } from '../server/config.ts';
import { openDb } from '../server/db.ts';
import { inputTime, LOST, studioDesk } from '../server/desk.ts';
import { Engine } from '../server/engine.ts';
import type { Content } from '../server/filetools.ts';
import { playerTools, setSwitches, storeOfItsOwn, type Clock, type PlayDeps } from '../server/player.ts';
import { findRojo } from '../server/rojo.ts';
import type { RunOptions, Runner, RunResult } from '../server/runner.ts';
import { openSettings } from '../server/settings.ts';
import { CannotWalk, walkReport, type Walked } from '../server/walking.ts';

const root = mkdtempSync(join(tmpdir(), 'player-')), say = (x: unknown): Content[] => [{ type: 'text', text: typeof x === 'string' ? x : JSON.stringify(x) }]; after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
const png = (w: number, h: number) => { const b = Buffer.alloc(33); b.write('\x89PNG\r\n\x1a\n', 'latin1'); b.writeUInt32BE(13, 8); b.write('IHDR', 12); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b.toString('base64'); };
const text = (c: string | Content[]) => typeof c === 'string' ? c : c.map((x) => x.type === 'text' ? x.text : '').join('\n');

test('a click lands where the picture shows it, mistakes of this PC name nothing of the game, and only time in the game counts', async () => {
  const used: { tool: string; args: any }[] = [] as { tool: string; args: any }[], diary: string[] = [], trouble: string[] = []; let open = false, broken = false, over: [string, number] | null = null, stops: Error | null = null, walked: Walked = { there: true, at: [1, 2, 3], left: 1, moved: 30, seconds: 3, late: false, noWay: false, stuck: 0, tight: false }; const clock: Clock = { since: null, before: 0, seen: 0 };
  const d: PlayDeps = { play: { device: 'small phone', save: 'Rich player', minutes: 30 }, open: () => open, dress: async () => { if (broken) return; used.push({ tool: 'dress', args: {} }); }, screen: async () => ({ x: -60, y: -58, w: 2000, h: 1000 }), walk: async (at) => { used.push({ tool: 'walk', args: at }); if (stops) throw stops; return walked; }, turn: async (v) => { used.push({ tool: 'turn', args: v }); if (stops) throw stops; }, written: () => diary.length, write: (x) => void diary.push(x), trouble: (x) => void trouble.push(x), left: (why, m) => { over = [why, m]; }, wait: async () => {},
    use: async (tool, args) => { if (broken) throw new Error('ReplicatedStorage.Shop.Prices is not there'); used.push({ tool, args }); if (tool === 'studio_play') open = true; return tool === 'studio_look' ? [{ type: 'image', data: png(1000, 500), mime: 'image/png' }] : 'ok'; } };
  const good = d.use, tools = playerTools(d, clock), call = async (n: string, a: object = {}) => { const t = tools.find((x) => x.name === n)!; return t.run(z.object(t.schema).parse(a)); };
  await assert.rejects(call('look'), /Call join_game/); broken = true; await assert.rejects(call('join_game'), (e: Error) => /not the game's fault/.test(e.message) && !/Shop|Studio/.test(e.message)); assert.deepEqual(trouble, ['ReplicatedStorage.Shop.Prices is not there'], 'the owner sees the reason'); broken = false;
  assert.match(text(await call('join_game')), /You are in the game\.\n\nThe picture is 1000 wide and 500 high/); assert.deepEqual(used.filter((x) => x.tool !== 'studio_look').map((x) => x.tool), ['open_studio', 'studio_book', 'studio_device', 'dress', 'studio_play']); assert.equal(JSON.stringify(used[0].args), '{"test_player":"Rich player"}');
  used.length = 0; await call('point', { steps: [{ do: 'click', x: 500, y: 100 }] }); assert.deepEqual(used[0].args.actions.filter((a: any) => a.action !== 'wait'), [{ action: 'moveTo', x: 940, y: 142 }, { action: 'mouseButtonClick', mouse_button: 'left', x: 940, y: 142 }]); await assert.rejects(call('point', { steps: [{ do: 'click', x: 1400, y: 100 }] }), /outside the screen/);
  used.length = 0; await call('press_keys', { keys: [{ key: 'W', with: ['LeftShift'], seconds: 2 }, { key: 'E' }, { type: 'hi' }] }); assert.deepEqual(used[0].args.actions.map((a: any) => `${a.action} ${a.key_code ?? a.text ?? a.wait_time_ms}`), ['keyDown LeftShift', 'keyDown W', 'wait 2000', 'keyUp W', 'keyUp LeftShift', 'keyPress E', 'textInput hi']); await assert.rejects(call('press_keys', { keys: [{}] }), /either key or type/);
  used.length = 0; await call('point', { steps: Array.from({ length: 8 }, (_, i) => ({ do: 'click', x: 10 * i, y: 5 })) }); await call('press_keys', { keys: Array.from({ length: 8 }, () => ({ key: 'W', with: ['LeftShift', 'E'], seconds: 1 })) });
  const sent = used.filter((u) => u.args.actions).map((u) => u.args.actions); assert.deepEqual(sent.map((a) => a.length), [28, 4, 28, 28]); for (const a of sent.slice(2)) assert.equal(a.filter((x: any) => x.action === 'keyDown').length, a.filter((x: any) => x.action === 'keyUp').length, 'no key stays down between two');
  d.use = async () => { throw new Error(LOST); }; await assert.rejects(call('press_keys', { keys: [{ key: 'E' }] }), /Look at the screen first/); d.use = good;
  used.length = 0; assert.match(text(await call('walk_to', { x: 250, y: 400 })), /^You are there\.\n/); assert.deepEqual(used.map((u) => u.tool), ['walk', 'studio_look']); assert.deepEqual(used[0].args, { x: 0.25, y: 0.8 }, 'a part of the picture'); await assert.rejects(call('walk_to', { x: 250, y: 501 }), /outside the screen/);
  walked = { ...walked, there: false, block: 'Workspace.SecretDoor', noWay: true }; const no = text(await call('walk_to', { x: 1, y: 1 })); assert.match(no, /did not get all the way/); assert.doesNotMatch(no, /Secret/, 'a player does not see names'); walked.moved = 0; assert.match(text(await call('walk_to', { x: 1, y: 1 })), /did not get anywhere/);
  stops = new CannotWalk('sits', 'Workspace.Truck.Seat'); assert.match(text(await call('walk_to', { x: 1, y: 1 })), /^You are sitting/); stops = new CannotWalk('held'); assert.match(text(await call('turn', { right: 90 })), /holds the view/); stops = new Error('Workspace.Truck broke'); await assert.rejects(call('walk_to', { x: 1, y: 1 }), (e: Error) => /not the game's fault/.test(e.message) && !/Truck/.test(e.message)); stops = null;
  used.length = 0; await call('turn', { right: -90, zoom: 'first_person' }); assert.deepEqual(used[0].args, { right: -90, zoom: 'first_person' }); await assert.rejects(call('turn', {}), /Say where/);
  assert.equal(inputTime([{ wait_time_ms: 2000 }, {}]), 13_000); await assert.rejects(call('leave_game', { why: 'x', again: 'no' }), /diary is still empty/); clock.since! -= 12 * 60_000; await call('write_diary', { text: 'Too dear.', mood: 2 }); assert.deepEqual(diary, ['Minute 12, annoyed: Too dear.']);
  open = false; clock.since! -= 60_000; clock.seen -= 0; await assert.rejects(call('look'), /Call join_game/); assert.ok(clock.before < 14 * 60_000); assert.match(text(await call('join_game')), /from the beginning again/); clock.since! -= 30 * 60_000; assert.match(text(await call('wait', { seconds: 1 })), /The time is over/);
  await call('leave_game', { why: 'Bored.', again: 'maybe' }); assert.equal(over![0], 'Bored.'); assert.match(diary.at(-1)!, /left the game: Bored\. Would play again: maybe/);
});

test('an agent that tests its work hears where a walk ended and why', async () => {
  let answer: object | string = '', sent: any; const use = async (_: string, args: any) => { sent = args; return say(answer); }, end = { there: true, at: [1, 3.751, 10.96], left: 1.37, moved: 39, seconds: 3.23, late: false, noWay: false, stuck: 0, tight: false }, go = (x: object | string) => { answer = x; return walkReport(use, { path: 'game.Workspace.Laptop' }); };
  assert.equal(await go(end), 'Arrived: at 1, 3.8, 11, 1.4 studs from it, after 3.2 seconds.'); assert.equal(sent.datamodel_type, 'Client'); assert.ok(sent.code.includes('{"path":"game.Workspace.Laptop","seconds":50}') && !sent.code.includes('__ASK__')); assert.match(await go({ ...end, tight: true, stuck: 2 }), /Got caught on something 2 times.*narrow somewhere/);
  assert.match(await go({ ...end, there: false, left: 16.4, noWay: true, block: 'Workspace.Shut.Front' }), /^NOT there: stopped at 1, 3\.8, 11, 16\.4 studs short, .*no way on foot.*In the way: Workspace\.Shut\.Front\./); assert.match(await go({ ...end, there: false, late: true }), /time was over/); assert.match(await go({ ...end, there: false, gone: 'sat down' }), /The player sat down on the way/); assert.match(await go({ ...end, there: false, stuck: 5 }), /stuck 5 times and gave up/);
  await assert.rejects(go('NO sits Workspace.Car.Seat'), /sits in Workspace\.Car\.Seat\. Get up/); await assert.rejects(go('NO thing'), /no such thing/); await assert.rejects(go('NO error bad math'), /error bad math/); await assert.rejects(go('hm'), /did not say where/);
});
test('the copy of a blind player asks a store of its own, and the switches of the game are set in it', () => {
  const s = storeOfItsOwn(); assert.match(s, /setmetatable/); assert.ok(!s.includes('${')); const module = readFileSync(new URL('../server/pretend-shop.luau', import.meta.url), 'utf8');
  assert.doesNotMatch(module, /real:(?!GetProductInfoAsync)\w/, 'nothing that could buy reaches Roblox'); for (const n of ['PromptGamePassPurchase', 'PromptProductPurchase', 'PromptPurchase ', 'PromptBundlePurchase ', 'PromptSubscriptionPurchase ', 'PromptPremiumPurchase ', 'PromptBulkPurchase', 'UserOwnsGamePassAsync', 'PlayerOwnsAssetAsync']) assert.ok(module.includes(n), n);
  assert.equal(setSwitches([{ on: 'ServerStorage', name: 'AdminForceDenied', value: true }, { on: 'Workspace', name: 'Say', value: 'a]=]"b' }]), 'game:GetService("ServerStorage"):SetAttribute("AdminForceDenied", true)\ngame:GetService("Workspace"):SetAttribute("Say", [==[a]=]"b]==])\nreturn "ok"');
});
test('who plays blind: only such an agent, never the AI on this PC, and the choice is kept', () => {
  const db = openDb(join(root, 's.db')), cfg = loadConfig({ dataDir: join(root, 's') }), s = openSettings(db, cfg), k = { name: 'Play Tester', role: 'scripter' as const, about: 'Shop', count: 2, provider: 'claude' as const, model: 'claude-sonnet-5-6', effort: '', blind: true };
  assert.equal(s.saveKind(k).blind, true); assert.equal(openSettings(db, cfg).get().crew[0].blind, true); assert.throws(() => s.saveKind({ ...k, name: 'B', role: 'modeler' }), /not make models/); assert.throws(() => s.saveKind({ ...k, name: 'C', pc: true }), /cannot play/); assert.equal(s.saveKind({ ...k, id: 'play-tester', blind: false }).blind, undefined); db.close();
});

test('it is told nothing of what the studio knows, changes nothing, needs no review, and its diary reaches the orchestrator', async () => {
  process.env.LOCALAPPDATA = root; const cfg = loadConfig({ dataDir: join(root, 'data'), libraryDir: join(root, 'library'), gamesDir: join(root, 'games'), review: true }), db = openDb(join(cfg.dataDir, 't.db')), windows: string[] = [], heard: string[] = [], runs: RunOptions[] = [], lead: string[] = [], dressed: string[] = []; let wrong = '', made = '', diary = '', go: () => void = () => {}; const changed = new Promise<void>((ok) => { go = ok; });
  const SECRET = /SECRET|scripter|orchestrator|Reviewer|\.luau|ServerScript|test player|Rich|Brick Foreman|Scout/i;
  const use = async (name: string, a: any = {}): Promise<Content[]> => name === 'screen_capture' ? [{ type: 'image', data: png(1000, 500), mime: 'image/png' }] : name === 'execute_luau' && a.datamodel_type === 'Edit' && /SetAttribute\("NoAdmin", true\)|StarterCharacter|BrickForemanTestShop/.test(a.code) ? (dressed.push(a.code), say('ok')) : name === 'execute_luau' && /GetInsetArea[^]*w = w, h = h/.test(a.code) ? say({ x: 0, y: -58, w: 1000, h: 500 }) : say('ok');
  const desk = studioDesk({ changed: () => {}, found: () => true, start: (f) => { windows.push(f); return { alive: () => true, close: async () => { windows.length = 0; } }; }, connect: async () => ({ close: () => {}, call: async (name, args) => name === 'list_roblox_studios' ? say({ studios: windows.map((file) => ({ id: 'w', file })) }) : use(name, args) }) });
  const runner: Runner = (o) => {
    const call = async (n: string, a: object = {}) => { const t = o.tools.find((x) => x.name === n)!; return t.run(z.object(t.schema).parse(a)); }, boss = o.tools.some((t) => t.name === 'create_task'); (boss ? lead : []).push(o.prompt); if (!boss) runs.push(o);
    const work = async () => {
      if (boss) { if (made) { if (!diary && /Nobody else plays now/.test(o.prompt)) { diary = text(await call('get_task', { id: 1 })); } return; } await call('settle', { decision: 'x' }).catch(() => {});
        const task = { title: 'SECRET shop test, Ava', brief: 'Ava, 9 years old. Likes bright colours. 80 Robux.', depends_on: [] };
        await assert.rejects(call('create_task', { ...task, agent: 'scripter', play: {} }), /Only an agent that plays/); await assert.rejects(call('create_task', { ...task, agent: 'scout', careful: true }), /sees only its screen/); await assert.rejects(call('create_task', { ...task, agent: 'scout', play: { test_player: 'Nobody' } }), /no test player/);
        made = text(await call('create_task', { ...task, agent: 'scout', play: { device: 'computer', minutes: 20, switches: [{ on: 'ServerStorage', name: 'NoAdmin', value: true }] } })); await assert.rejects(call('change_task', { id: 1, agent: 'scripter' }), /plays it blind|started already/); return; }
      o.onEvent({ kind: 'session', id: 'p1' }); await call('join_game'); await changed; o.onEvent({ kind: 'compacted' } as any); await call('point', { steps: [{ do: 'click', x: 10, y: 10 }] });
      await call('write_diary', { text: 'A button blinks. I do not know what it is for.', mood: 3 }); await call('leave_game', { why: 'I did not find out what to do.', again: 'no' });
    };
    return { push: (t) => { heard.push(`${boss ? 'lead' : 'player'}: ${t}`); return true; }, stop: () => {}, done: work().then((): RunResult => ({ ok: true, stopped: false, undelivered: [] }), (e): RunResult => { wrong = e.stack; return { ok: false, stopped: false, error: e.stack, undelivered: [] }; }) };
  };
  const engine = new Engine({ cfg, db, runner, desk, rojo: findRojo(), trends: {} as any, vf: {} as any }), game = await engine.createGame('Cars'); engine.saveKind({ name: 'Scout', role: 'scripter', about: 'SECRET: finds out about the shop', count: 1, provider: 'claude', model: 'claude-sonnet-5-6', effort: '', blind: true } as any);
  db.run('INSERT INTO decisions(game_id, text, created) VALUES(?,?,?)', game.id, 'SECRET the starter pack costs 499', 1); engine.chat(game.id, 'Let somebody play');
  const until = async (f: () => unknown) => { for (let i = 0; i < 1000 && !f() && !wrong; i++) await new Promise((r) => setTimeout(r, 20)); assert.equal(wrong, ''); assert.ok(f(), made); };
  await until(() => desk.holds(1)); (engine as any).rulesChanged(game.id, [], ['SECRET new price 299']); go(); await until(() => engine.task(1).status === 'unneeded'); await until(() => diary);
  const o = runs[0], all = [o.system, o.prompt, ...o.tools.flatMap((t) => [t.name, t.description, JSON.stringify(z.toJSONSchema(z.object(t.schema)))]), ...heard.filter((x) => x.startsWith('player')).map((x) => x.slice(8))].join('\n'); assert.doesNotMatch(all, SECRET); assert.match(o.prompt, /Ava, 9 years old/);
  assert.equal(dressed.length, 3, 'switches, store and look'); assert.equal(runs.length, 1, 'nobody checks a diary'); assert.deepEqual(o.files, []); assert.equal(o.gate('Read', { file_path: join(game.path, 'default.project.json') }).allow, false); assert.ok(!o.cwd.startsWith(engine.dir(1))); assert.ok(!o.tools.some((t) => /studio|run|file|ask|team/i.test(t.name)), o.tools.map((t) => t.name).join());
  assert.match(engine.task(1).line, /^Played 0 minutes\. I did not find out/); assert.equal(engine.state(game.id).reviews.length, 0); assert.ok(!existsSync(engine.dir(1)) && !existsSync(o.cwd), 'nothing is left over'); assert.match(diary, /A button blinks/); assert.match(diary, /Would play again: no/); assert.equal(windows.length, 0);
  engine.shutdown(); await desk.shutdown(); await new Promise((r) => setTimeout(r, 200)); db.close();
});
