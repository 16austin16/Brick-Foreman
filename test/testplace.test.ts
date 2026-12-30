// Trying a version before it is approved: the stand-in for datastores in real Luau, against the app's own server, with places Rojo built.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { LuauState } from 'luau-web';
import { loadConfig } from '../server/config.ts';
import { openDb } from '../server/db.ts';
import { Engine } from '../server/engine.ts';
import { commitAll } from '../server/git.ts';
import { readPlace, type Item } from '../server/place.ts';
import { findRojo } from '../server/rojo.ts';
import { studio } from '../server/studio.ts';
import { SAVES, slotOf, withTestSaves } from '../server/testplace.ts';
import { readPlayer } from '../server/testplayers.ts';

const cleanup: (() => unknown)[] = []; after(async () => { for (const f of cleanup.reverse()) await f(); });
const json = readFileSync(new URL('./json.luau', import.meta.url), 'utf8');
const app = { ask: async (url: string, method: string, key: string, body: string) => { try { const q = await fetch(url, { method, headers: { 'X-Test-Data': key }, ...(body && { body }) }); return `${q.status}\n${await q.text()}`; } catch { return ''; } }, now: () => Date.now() };
/** Presses Play: the module starts from nothing, as on a new server. The script calls join() when the player arrives. */
const playWith = async (code: string, script: string, { client = false, id = 1234567, name = 'Bob_1', swap = () => {} } = {}) => {
    const lua = await LuauState.createAsync({ app_ask: app.ask, app_now: app.now, app_swap: () => { swap(); return ''; } });
    const run = lua.loadstring(`${json}
local typeof = typeof or type
local http = { JSONEncode = function(_, v) return json.encode(v) end, JSONDecode = function(_, s) return json.decode(s) end,
  RequestAsync = function(_, o) local r = app_ask(o.Url, o.Method, o.Headers["X-Test-Data"], o.Body or "") if r == "" then error("no connection") end local at = string.find(r, "\\n", 1, true) local code = tonumber(string.sub(r, 1, at - 1)) return { Success = code == 200, Body = string.sub(r, at + 1) } end }
local real = { real = true }
local here, joined = {}, {}
local players = { GetPlayers = function() return here end, GetPlayerByUserId = function(_, id) for _, p in here do if p.UserId == id then return p end end return nil end, PlayerAdded = { Connect = function(_, f) table.insert(joined, f) end } }
local function join() local p = { UserId = ${id}, Name = "${name}" } table.insert(here, p) for _, f in joined do f(p) end end
local function leave() table.clear(here) end
local game = { GetService = function(_, n) return ({ HttpService = http, Players = players, RunService = { IsServer = function() return ${!client} end }, DataStoreService = real })[n] end }
local task = { wait = function() end }
local DateTime = { now = function() return { UnixTimestampMillis = app_now() } end }
local warned = 0
local warn = function() warned += 1 end
local print = function() end
local heard, held = nil, nil
local script = { GetAttributeChangedSignal = function() return { Connect = function(_, f) heard = f end } end, GetAttribute = function() return held end, SetAttribute = function(_, _, v) held = v end }
local function handOver(v) held = v heard() assert(held == nil, "says when it is done") end
local ds = (function() ${code}
end)()
local ok, e = xpcall(function() ${script}
end, function(e) return tostring(e) .. "\\n" .. debug.traceback() end)
return ok and "ok" or e`, 'play', true); const out = await (run as any)(); assert.equal(String(Array.isArray(out) ? out[0] : out), 'ok');
  };
async function setup(port: number, submit: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'rgm-')), cfg = loadConfig({ dataDir: join(root, 'data'), libraryDir: join(root, 'library'), gamesDir: join(root, 'games') }), db = openDb(join(cfg.dataDir, 't.db'));
  const s = studio({ cfg, db, rojo: findRojo(), port, pluginsDir: join(root, 'plugins'), onChange: () => {} }); await s.start();
  const runner = ((o: any) => { const done = (async () => { for (const [f, t] of Object.entries(submit)) { mkdirSync(dirname(join(o.cwd, f)), { recursive: true }); writeFileSync(join(o.cwd, f), t); } rmSync(join(o.cwd, 'src/server/Old.server.luau'), { force: true });
    await o.tools.find((t: any) => t.name === 'submit_for_review')?.run({ summary: 'Done', how_to_check: 'Look' }); return { cost: 0, error: null, stopped: false, undelivered: [] }; })(); return { push: () => false, stop() {}, done }; }) as any;
  const engine = new Engine({ cfg, db, runner, trends: {} as any, vf: {} as any, rojo: findRojo(), tests: s.tests }), game = await engine.createGame('Try'); engine.settings.set({ review: false });
  cleanup.push(() => { s.stop(); db.close(); rmSync(root, { recursive: true, force: true, maxRetries: 5 }); });
  const review = async (id: number) => { for (let i = 0; i < 500; i++) { const t = engine.state(game.id).tasks.find((x) => x.id === id)!; if (t.status === 'review' && !t.busy) return engine.state(game.id).reviews.at(-1) as any; if (t.status === 'failed') throw new Error(t.error!); await new Promise((r) => setTimeout(r, 20)); } throw new Error('no review'); };
  const task = () => { const id = db.run(`INSERT INTO tasks(game_id,title,role,brief,created,updated) VALUES(?,'Saving','scripter','b',1,1)`, game.id); engine.tick(); return review(id); };
  return { root, db, s, engine, game, task };
}
const sources = (items: Item[], at = ''): Record<string, string> => Object.assign({}, ...items.map((i) => ({ ...(i.s !== undefined && { [`${at}${i.n}`]: i.s }), ...sources(i.k, `${at}${i.n}.`) })));

test('every way to ask for datastores is replaced on the same line, and other games stay as they are', () => {
  const xml = (s: string) => `<roblox version="4">\n  <Item class="ServerScriptService" referent="1">\n    <Properties>\n      <string name="Name">ServerScriptService</string>\n    </Properties>\n    <Item class="Script" referent="2">\n      <Properties>\n        <string name="Name">A</string>\n        <string name="Source"><![CDATA[${s}]]></string>\n      </Properties>\n    </Item>\n  </Item>\n</roblox>`, a = { url: 'http://localhost:1/test-data', key: 'k' };
  for (const s of ['game:GetService("DataStoreService")', "game:GetService('DataStoreService')", 'game:GetService "DataStoreService"', 'game : GetService( "DataStoreService" )', 'game.DataStoreService']) {
    const r = withTestSaves(xml(`local d = ${s}\nprint(d)`), a), got = readPlace(r.xml); assert.ok(r.found, s); assert.equal(sources(got.items)['ServerScriptService.A'], `local d = ${SAVES}\nprint(d)`);
    assert.match(sources(got.items)['ReplicatedStorage.BrickForemanTestData'], /local URL, KEY = "http:\/\/localhost:1\/test-data", "k"/); assert.match(r.xml, /class="HttpService"[\s\S]*name="HttpEnabled">true/);
  }
  for (const s of ['print("DataStoreService")', 'mygame.DataStoreService2()']) assert.deepEqual(withTestSaves(xml(s), a), { xml: xml(s), found: false });
});

test('a version is tried with datastores that work and keep what was saved', { timeout: 60_000 }, async () => {
  const x = await setup(47_895, { 'src/server/Save.luau': 'local D = game:GetService("DataStoreService")\nreturn D' }), r = await x.task(), t = await x.engine.tryVersion(r.id);
  assert.deepEqual([t.saves, t.map, t.script], [true, 'files', undefined]); const all = sources(readPlace(readFileSync(t.path, 'utf8')).items);
  assert.equal(all['ServerScriptService.Server.Save'].split('\n')[0], `local D = ${SAVES}`); assert.ok(!readFileSync(join(x.engine.dir(r.task_id), 'src/server/Save.luau'), 'utf8').includes('BrickForeman'), 'the work itself is not changed');
  const play = (script: string, client = false) => playWith(all['ReplicatedStorage.BrickForemanTestData'], script, { client });
  await play(`
    local s = ds:GetDataStore("Players")
    assert(s:GetAsync("1") == nil)
    s:SetAsync("1", { cash = 250, cars = { "a", "b" }, none = {} }, { 7 })
    local v, info = s:UpdateAsync("1", function(old, i) assert(i.Version and i:GetUserIds()[1] == 7) old.cash += 1 return old, { 7 }, { m = 1 } end)
    assert(v.cash == 251 and info:GetMetadata().m == 1)
    v.cash = 0 assert(s:GetAsync("1").cash == 251, "a copy, not the saved table itself")
    assert(s:UpdateAsync("1", function() return nil end) == nil and s:GetAsync("1").cash == 251)
    s:SetAsync("gone", true) assert(s:RemoveAsync("gone") == true) assert(s:GetAsync("gone") == nil)
    assert(s:IncrementAsync("n", 5) == 5 and s:IncrementAsync("n") == 6)
    for _, bad in { function() s:SetAsync("x", print) end, function() s:SetAsync("x", { 1, a = 2 }) end, function() s:SetAsync(string.rep("k", 51), 1) end, function() s:SetAsync("", 1) end, function() ds:GetOrderedDataStore("Top"):SetAsync("a", 1.5) end } do assert(not pcall(bad)) end
    local top = ds:GetOrderedDataStore("Top") for k, n in { a = 3, b = 9, c = 5 } do top:SetAsync(k, n) end
    assert(ds:GetDataStore("Players", "other"):GetAsync("1") == nil, "scopes are apart")`);
  assert.deepEqual(x.s.state().testData, [x.game.id]);
  await play(`
    local s = ds:GetDataStore("Players") local v = s:GetAsync("1")
    assert(v.cash == 251 and v.cars[2] == "b" and s:GetAsync("gone") == nil and s:GetAsync("n") == 6, "kept after Stop")
    local p = ds:GetOrderedDataStore("Top"):GetSortedAsync(false, 2) local a = p:GetCurrentPage()
    assert(#a == 2 and a[1].key == "b" and a[2].value == 5 and not p.IsFinished) p:AdvanceToNextPageAsync() assert(p:GetCurrentPage()[1].key == "a" and p.IsFinished)
    assert(ds:GetOrderedDataStore("Top"):GetSortedAsync(true, 10, 4):GetCurrentPage()[1].key == "c")
    assert(#s:ListKeysAsync():GetCurrentPage() == 2)`);
  await play('assert(ds.real, "players get the real service")', true);
  assert.equal((await fetch(x.s.tests.url)).status, 403); assert.equal((await fetch(x.s.tests.url, { headers: { 'X-Test-Data': x.s.tests.saves.key('99').replace('99.', `${x.game.id}.`) } })).status, 403); assert.equal((await fetch(x.s.tests.url, { headers: { 'X-Test-Data': x.s.tests.saves.key(String(x.game.id)), Origin: 'https://example.com' } })).status, 403);
  x.s.tests.saves.clear(String(x.game.id)); assert.deepEqual(x.s.state().testData, []); await play('assert(ds:GetDataStore("Players"):GetAsync("1") == nil)');
  x.s.stop(); await play('local s = ds:GetDataStore("A") s:SetAsync("k", 1) assert(s:GetAsync("k") == 1 and warned == 1, "without the app it lasts until Stop")');
});

test('a game whose map is not in its files is tried in a copy of the place saved next to them', { timeout: 60_000 }, async () => {
  const x = await setup(47_896, { 'src/server/Main.server.luau': 'print(game:GetService("DataStoreService"), "]] ]=]")' }), dir = x.game.path;
  mkdirSync(join(dir, 'src/server'), { recursive: true }); writeFileSync(join(dir, 'src/server/Old.server.luau'), 'old'); await commitAll(dir, 'old'); const own = join(dir, 'try.rbxl');
  x.db.update('games', x.game.id, { imported: '{"at":1}' }); const r = await x.task(); assert.equal((await x.engine.tryVersion(r.id)).map, 'none');
  writeFileSync(own, 'the owner\'s place'); const t = await x.engine.tryVersion(r.id); assert.equal(t.map, 'copy'); assert.ok(t.path !== own && t.saved); assert.ok(!readFileSync(t.script!, 'utf8').includes('"quiet":'), 'the owner hears their own tests'); assert.equal(readFileSync(t.path, 'utf8'), 'the owner\'s place'); assert.equal(readFileSync(own, 'utf8'), 'the owner\'s place');
  const code = readFileSync(t.script!, 'utf8'), eq = /JSONDecode\(\[(=+)\[/.exec(code)![1], work = JSON.parse(code.slice(code.indexOf(`[${eq}[`) + eq.length + 2, code.indexOf(`]${eq}]`)));
  assert.deepEqual(work.gone, [['ServerScriptService', 'Server', 'Old']]); assert.equal(work.saves, SAVES); const s = sources(work.items); assert.equal(s['ServerScriptService.Server.Main'], `print(${SAVES}, "]] ]=]")`); assert.ok(s['ReplicatedStorage.BrickForemanTestData']);
  writeFileSync(`${t.path}.lock`, ''); await assert.rejects(x.engine.tryVersion(r.id), /still open in Studio/); rmSync(`${t.path}.lock`);
  // The place on Roblox comes first. The file here only stands in for it, and that is said.
  const there = join(x.root, 'there.rbxl'); writeFileSync(there, 'as saved on Roblox'); const deps = (x.engine as any).d; deps.online = async () => ({ file: there, version: 9 }); let o = await x.engine.tryVersion(r.id); assert.deepEqual([o.map, o.online, o.why, readFileSync(o.path, 'utf8')], ['copy', true, undefined, 'as saved on Roblox']);
  assert.equal(readFileSync((await x.engine.tryGame(x.game.id)).path, 'utf8'), 'as saved on Roblox'); assert.equal(readFileSync(own, 'utf8'), 'the owner\'s place'); deps.online = async () => { throw new Error('No permission.'); }; o = await x.engine.tryVersion(r.id); assert.deepEqual([o.map, o.online, o.why, readFileSync(o.path, 'utf8')], ['copy', undefined, 'No permission.', 'the owner\'s place']);
  rmSync(own); o = await x.engine.tryVersion(r.id); assert.deepEqual([o.map, o.why], ['none', 'No permission.']); x.db.update('games', x.game.id, { imported: null }); deps.online = async () => ({ file: there, version: 9 }); assert.equal((await x.engine.tryVersion(r.id)).map, 'copy', 'also for a game that was made here and moved there');
});

test('an agent keeps what its test saved as a test player, and the owner starts a version as that player', { timeout: 60_000 }, async () => {
  const x = await setup(47_897, { 'src/server/Save.luau': 'return game:GetService("DataStoreService")', 'Assets/TestPlayers/Old.json': JSON.stringify({ about: 'Just started.', keep: true, saves: [{ store: 'P', key: 'Player_{player}', value: { cash: 5, owner: '{player:number}', tag: 'by {playerName}' } }, { store: 'Top', ordered: true, key: '{player}', value: 5 }, { store: 'P', key: 'news', value: 'hello' }] }) });
  const r = await x.task(), { saves } = x.s.tests, slot = slotOf(x.game.id, { task: 9 }), code = async (player?: string) => sources(readPlace(readFileSync((await x.engine.tryVersion(r.id, player)).path, 'utf8')).items)['ReplicatedStorage.BrickForemanTestData'];
  assert.match(r.checks, /1 test player to try it as: Old/); assert.deepEqual(await x.engine.testPlayers(r.id), [{ name: 'Old', about: 'Just started.', fresh: true, brief: false }]);
  await playWith(await code(), `join() ds:GetDataStore("P"):SetAsync("mine", 1)`);
  // As the test player: the saves belong to whoever plays, and only once they are there.
  const as = await code('Old'); await playWith(as, `
    local s, top = ds:GetDataStore("P"), ds:GetOrderedDataStore("Top")
    assert(s:GetAsync("news") == "hello" and #top:GetSortedAsync(false, 5):GetCurrentPage() == 0 and #s:ListKeysAsync():GetCurrentPage() == 1 and s:GetAsync("mine") == nil)
    join() local v, info = s:GetAsync("Player_1234567") assert(v.cash == 5 and v.owner == 1234567 and v.tag == "by Bob_1" and info:GetUserIds()[1] == 1234567)
    assert(top:GetSortedAsync(false, 5):GetCurrentPage()[1].key == "1234567") leave()
    s:SetAsync("Player_1234567", { cash = 9, owner = 1234567, friends = { ["1234567"] = true, ["91234567"] = "Bob_12" }, tag = "Bob_1's lot" })`);
  await playWith(as, 'join() assert(ds:GetDataStore("P"):GetAsync("Player_1234567").cash == 9, "goes on after Stop")');
  await playWith(await code('Old'), 'join() assert(ds:GetDataStore("P"):GetAsync("Player_1234567").cash == 5, "starts over when opened again")');
  await playWith(await code(), 'assert(ds:GetDataStore("P"):GetAsync("mine") == 1, "the own progress is still there")');
  await assert.rejects(x.engine.tryVersion(r.id, '../Old'), /no test player/);
  // The approved game, in a copy of its own, once the save is part of it.
  assert.deepEqual(x.engine.gamePlayers(x.game.id), []); await assert.rejects(x.engine.tryGame(x.game.id, 'Old'), /no test player/); await x.engine.decide(r.id, 'approve', ''); assert.deepEqual(x.engine.gamePlayers(x.game.id), [{ name: 'Old', about: 'Just started.' }]);
  const all = await x.engine.tryGame(x.game.id, 'Old'), test = sources(readPlace(readFileSync(all.path, 'utf8')).items)['ReplicatedStorage.BrickForemanTestData']; assert.ok(all.saves && /-test\.rbxlx$/.test(all.path)); await playWith(test, 'join() assert(ds:GetDataStore("P"):GetAsync("Player_1234567").cash == 5)');
  writeFileSync(`${all.path}.lock`, ''); await assert.rejects(x.engine.tryGame(x.game.id), /still open in Studio/);
  // What an agent's test saved, without the account that played it.
  const own = withTestSaves('<roblox version="4">\n  <Item class="Script" referent="1">\n    <Properties>\n      <string name="Source">game:GetService("DataStoreService")</string>\n    </Properties>\n  </Item>\n</roblox>', { url: x.s.tests.url, key: saves.key(slot) }).xml, mod = sources(readPlace(own).items)['ReplicatedStorage.BrickForemanTestData'];
  saves.start(slot); assert.throws(() => saves.capture(slot, 'x'), /not saved anything/);
  await playWith(mod, `join() local s = ds:GetDataStore("P", "v2") leave() s:SetAsync("Player_1234567", { cash = 9, owner = 1234567, friends = { ["1234567"] = true, ["91234567"] = "Bob_12" }, tag = "Bob_1's lot" }) ds:GetOrderedDataStore("Top"):SetAsync("1234567", 9)`);
  const got = saves.capture(slot, 'Has 9 cash'); assert.deepEqual(got, { about: 'Has 9 cash', saves: [{ store: 'P', scope: 'v2', key: 'Player_{player}', value: { cash: 9, friends: { '{player}': true, 91234567: 'Bob_12' }, owner: '{player:number}', tag: "{playerName}'s lot" } }, { store: 'Top', ordered: true, key: '{player}', value: 9 }] });
  saves.start(slot, readPlayer(JSON.stringify(got), 'Rich')); await playWith(mod, `join() local v = ds:GetDataStore("P", "v2"):GetAsync("Player_42") assert(v.owner == 42 and v.friends["42"] and v.tag == "Ann's lot")`, { id: 42, name: 'Ann' });
  // Another test player is picked while the game still runs. What it saves when the first one leaves comes too late, and must not take the place of the new one.
  const rich = (cash: number) => readPlayer(JSON.stringify({ about: 'x', saves: [{ store: 'P', key: 'Player_{player}', value: { cash } }] }), 'x'), late = `join() local s = ds:GetDataStore("P") assert(s:GetAsync("Player_1234567").cash == 5) app_swap() leave() s:SetAsync("Player_1234567", { cash = 6 }) assert(warned == 0, "nothing to worry about")`;
  saves.start(slot, rich(5)); await playWith(mod, late, { swap: () => saves.start(slot, rich(800)) }); assert.throws(() => saves.capture(slot, 'x'), /not saved anything/); await playWith(mod, 'join() local s = ds:GetDataStore("P") assert(s:GetAsync("Player_1234567").cash == 800, "the new one") s:SetAsync("Player_1234567", { cash = 801 })'); assert.equal((saves.capture(slot, 'x').saves[0].value as any).cash, 801, 'and it saves as usual');
  saves.start(slot, rich(5)); await playWith(mod, late, { swap: () => saves.startTogether(slot, []) }); await playWith(mod, 'join() assert(ds:GetDataStore("P"):GetAsync("Player_1234567") == nil, "empty stays empty")');
  assert.deepEqual(x.s.state().testData, [x.game.id], 'only the own progress counts as test data of the game'); saves.start(slot);
  for (const [bad, why] of [['{', /not valid JSON/], ['{"saves":[]}', /"about"/], ['{"about":"a","saves":[]}', /"saves"/], ['{"about":"a","saves":[{"store":"P","value":1}]}', /"key"/], ['{"about":"a","saves":[{"store":"P","key":"k"}]}', /"value"/], ['{"about":"a","saves":[{"store":"P","key":"k","ordered":true,"value":1.5}]}', /whole numbers/], ['{"about":"a","saves":[{"store":"P","key":"k","value":1},{"store":"P","key":"k","value":2}]}', /same store and key/]] as const) assert.throws(() => readPlayer(bad, 'A'), why);
});

test('in a test with several players each has saves of their own, and one who comes back under a new number finds theirs', async () => {
  const x = await setup(47_899, { 'src/server/Save.luau': 'return game:GetService("DataStoreService")' }), r = await x.task(); void r; const slot = slotOf(x.game.id, { task: 9 }), one = (cash: number) => readPlayer(JSON.stringify({ about: 'x', saves: [{ store: 'P', key: 'Player{player}', value: { cash, userId: '{player:number}', by: '{playerName}' } }, { store: 'P', key: 'news', value: `from ${cash}` }] }), 'x');
  x.s.tests.saves.startTogether(slot, [one(5), one(7)]); const { url } = x.s.tests, code = readFileSync(new URL('../server/test-data.luau', import.meta.url), 'utf8').replace('__URL__', url).replace('__KEY__', x.s.tests.saves.key(slot));
  await playWith(code, `join() local s = ds:GetDataStore("P") assert(s:GetAsync("Player-1").cash == 5) local b = s:GetAsync("Player-2") assert(b.cash == 7 and b.userId == -2 and b.by == "Player2") assert(s:GetAsync("news") == "from 5", "what is shared comes from the first")
    s:SetAsync("Player-2", { cash = -2, userId = -2, slot = "car-2", friends = { -1, -2 }, says = "Player2 and Player21", ["-2"] = true }) s:SetAsync("Player-21", "other") handOver("2>3")
    assert(s:GetAsync("Player-2") == nil) local c = s:GetAsync("Player-3") assert(c.cash == -2, "money is not a player") assert(c.userId == -3 and c.slot == "car-2" and c.friends[1] == -1 and c.friends[2] == -3 and c.says == "Player3 and Player21" and c["-3"] == true) assert(s:GetAsync("Player-21") == "other") assert(s:GetAsync("Player-1").cash == 5)`, { id: -1, name: 'Player1' });
});
