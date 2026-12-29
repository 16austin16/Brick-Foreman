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
import { SAVES, withTestSaves } from '../server/testplace.ts';

const cleanup: (() => unknown)[] = []; after(async () => { for (const f of cleanup.reverse()) await f(); });
const json = readFileSync(new URL('./json.luau', import.meta.url), 'utf8');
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
  assert.deepEqual([t.saves, t.map, t.script], [true, 'files', undefined]); const all = sources(readPlace(readFileSync(t.path, 'utf8')).items), code = all['ReplicatedStorage.BrickForemanTestData'];
  assert.equal(all['ServerScriptService.Server.Save'].split('\n')[0], `local D = ${SAVES}`); assert.ok(!readFileSync(join(x.engine.dir(r.task_id), 'src/server/Save.luau'), 'utf8').includes('BrickForeman'), 'the work itself is not changed');
  const app = { ask: async (url: string, method: string, key: string, body: string) => { try { const q = await fetch(url, { method, headers: { 'X-Test-Data': key }, ...(body && { body }) }); return `${q.status}\n${await q.text()}`; } catch { return ''; } }, now: () => Date.now() };
  /** Presses Play: the module starts from nothing, as on a new server. */
  const play = async (script: string, client = false) => {
    const lua = await LuauState.createAsync({ app_ask: app.ask, app_now: app.now });
    const run = lua.loadstring(`${json}
local typeof = typeof or type
local http = { JSONEncode = function(_, v) return json.encode(v) end, JSONDecode = function(_, s) return json.decode(s) end,
  RequestAsync = function(_, o) local r = app_ask(o.Url, o.Method, o.Headers["X-Test-Data"], o.Body or "") if r == "" then error("no connection") end local at = string.find(r, "\\n", 1, true) local code = tonumber(string.sub(r, 1, at - 1)) return { Success = code == 200, Body = string.sub(r, at + 1) } end }
local real = { real = true }
local game = { GetService = function(_, n) return ({ HttpService = http, RunService = { IsServer = function() return ${!client} end }, DataStoreService = real })[n] end }
local task = { wait = function() end }
local DateTime = { now = function() return { UnixTimestampMillis = app_now() } end }
local warned = 0
local warn = function() warned += 1 end
local print = function() end
local ds = (function() ${code}
end)()
local ok, e = xpcall(function() ${script}
end, function(e) return tostring(e) .. "\\n" .. debug.traceback() end)
return ok and "ok" or e`, 'play', true); const out = await (run as any)(); assert.equal(String(Array.isArray(out) ? out[0] : out), 'ok');
  };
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
  assert.equal((await fetch(x.s.tests.url)).status, 403); assert.equal((await fetch(x.s.tests.url, { headers: { 'X-Test-Data': x.s.tests.saves.key(99).replace('99.', `${x.game.id}.`) } })).status, 403); assert.equal((await fetch(x.s.tests.url, { headers: { 'X-Test-Data': x.s.tests.saves.key(x.game.id), Origin: 'https://example.com' } })).status, 403);
  x.s.tests.saves.clear(x.game.id); assert.deepEqual(x.s.state().testData, []); await play('assert(ds:GetDataStore("Players"):GetAsync("1") == nil)');
  x.s.stop(); await play('local s = ds:GetDataStore("A") s:SetAsync("k", 1) assert(s:GetAsync("k") == 1 and warned == 1, "without the app it lasts until Stop")');
});

test('a game whose map is not in its files is tried in a copy of the place saved next to them', { timeout: 60_000 }, async () => {
  const x = await setup(47_896, { 'src/server/Main.server.luau': 'print(game:GetService("DataStoreService"), "]] ]=]")' }), dir = x.game.path;
  mkdirSync(join(dir, 'src/server'), { recursive: true }); writeFileSync(join(dir, 'src/server/Old.server.luau'), 'old'); await commitAll(dir, 'old'); const own = join(dir, 'try.rbxl');
  x.db.update('games', x.game.id, { imported: '{"at":1}' }); const r = await x.task(); assert.equal((await x.engine.tryVersion(r.id)).map, 'none');
  writeFileSync(own, 'the owner\'s place'); const t = await x.engine.tryVersion(r.id); assert.equal(t.map, 'copy'); assert.ok(t.path !== own && t.saved); assert.equal(readFileSync(t.path, 'utf8'), 'the owner\'s place'); assert.equal(readFileSync(own, 'utf8'), 'the owner\'s place');
  const code = readFileSync(t.script!, 'utf8'), eq = /JSONDecode\(\[(=+)\[/.exec(code)![1], work = JSON.parse(code.slice(code.indexOf(`[${eq}[`) + eq.length + 2, code.indexOf(`]${eq}]`)));
  assert.deepEqual(work.gone, [['ServerScriptService', 'Server', 'Old']]); assert.equal(work.saves, SAVES); const s = sources(work.items); assert.equal(s['ServerScriptService.Server.Main'], `print(${SAVES}, "]] ]=]")`); assert.ok(s['ReplicatedStorage.BrickForemanTestData']);
  writeFileSync(`${t.path}.lock`, ''); await assert.rejects(x.engine.tryVersion(r.id), /still open in Studio/);
});
