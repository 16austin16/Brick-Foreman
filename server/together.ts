// Several players in one test: a server window and one window for each player, which Studio opens by itself from the agent's own window.
import { randomBytes } from 'node:crypto';
import type { Content } from './filetools.ts';
import type { Link, Window } from './desk.ts';

export interface Together { server: string; players: string[]; /** The player whose window is used now, counted from 0. */ at: number; pids: number[]; mark: string; /** The number each player has now: Studio gives a new one to somebody who comes back. */ ids: number[]; /** The highest number given so far. */ last: number }
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)), said = (c: Content[]) => c.map((x) => x.type === 'text' ? x.text : '').join('');
const START = (n: number, mark: string) => `local S = game:GetService("ServerStorage")
S:SetAttribute("BrickForemanTogether", nil)
task.spawn(function()
	local ok, err = pcall(function() return game:GetService("StudioTestService"):ExecuteMultiplayerTestAsync(${n}, { mark = "${mark}" }) end)
	S:SetAttribute("BrickForemanTogether", if ok then "over" else tostring(err))
end)
return "started"`;
/** Which window of this test it is. Only those of this one test know the mark. */
const WHO = `local ok, a = pcall(function() return game:GetService("StudioTestService"):GetTestArgs() end)
local me = game:GetService("Players").LocalPlayer
return "<" .. (if ok and type(a) == "table" then tostring(a.mark) else "") .. "|" .. (if me then tostring(-me.UserId) else "server") .. ">"`;

/** Starts the test and finds its windows. They are never the owner's: each has to give the mark of this very test. */
export async function begin(link: Link, window: Window, own: string, players: number, still: () => void, behind: (pid: number) => void, most = 150_000, every = 1000): Promise<Together> {
  const mark = randomBytes(12).toString('hex'), t0 = Date.now(), found = new Map<string, string>(), pids = new Set<number>(), other = new Set<string>(); let looking: Promise<void> | null = null;
  const kids = () => looking ??= (window.kids?.() ?? Promise.resolve([])).then((l) => { for (const p of l) if (!pids.has(p)) { pids.add(p); behind(p); } }, () => {}).finally(() => { looking = null; });
  try {
    await link.call('execute_luau', { datamodel_type: 'Edit', code: START(players, mark), timeout: 10, studio_id: own }, 20_000);
    for (;;) {
      still(); if (!window.alive()) throw new Error('The Studio window was closed. Call open_studio if you still need it.'); void kids();
      const l: any[] = await link.call('list_roblox_studios', {}, 15_000).then((c) => JSON.parse(said(c)).studios ?? [], () => []);
      // The windows of a test have no file name, so windows with one are not even asked.
      for (const s of l) if (s.id !== own && !s.file && !other.has(s.id) && ![...found.values()].includes(s.id)) for (const side of ['Client', 'Server']) {
        const m = /<([^|>]*)\|(server|\d+)>/.exec(await link.call('execute_luau', { datamodel_type: side, code: WHO, timeout: 5, studio_id: s.id }, 10_000).then(said, () => '')); if (!m) continue;
        if (m[1] === mark) found.set(m[2], s.id); else other.add(s.id); break;
      }
      const list = Array.from({ length: players }, (_, i) => found.get(String(i + 1))); if (found.has('server') && list.every(Boolean)) { await kids(); return { server: found.get('server')!, players: list as string[], at: 0, pids: [...pids], mark, ids: list.map((_, i) => i + 1), last: players }; }
      const over = /<(.*)>/s.exec(await link.call('execute_luau', { datamodel_type: 'Edit', code: `return "<" .. tostring(game:GetService("ServerStorage"):GetAttribute("BrickForemanTogether") or "") .. ">"`, timeout: 5, studio_id: own }, 10_000).then(said, () => ''))?.[1];
      if (over) throw new Error(`Studio could not start a test with ${players} players: ${over}`); if (Date.now() - t0 > most) throw new Error(`Studio opened only ${found.size} of ${players + 1} windows for a test with ${players} players. Try once more; if it happens again, test with one player and say in your summary what you could not test.`);
      await wait(every);
    }
  } catch (e) { await kids(); await finish(link, window, { server: found.get('server') ?? '', players: [], at: 0, pids: [...pids], mark, ids: [], last: 0 }); throw e; }
}
/** The player leaves the game, as if they closed it. Their window closes. */
export async function goAway(link: Link, t: Together, n: number, most = 20_000, every = 500) {
  const id = t.players[n], t0 = Date.now(); if (!id) throw new Error(`Player${n + 1} has left already.`); if (t.players.filter(Boolean).length < 2) throw new Error('Nobody else is in this test, and it ends with its last player.');
  await link.call('execute_luau', { datamodel_type: 'Client', code: 'game:GetService("StudioTestService"):LeaveTest() return "ok"', timeout: 5, studio_id: id }, 8_000).catch(() => {}); // its window may be gone before it can answer
  for (;;) {
    const here = await link.call('execute_luau', { datamodel_type: 'Server', code: `return "<" .. tostring(game:GetService("Players"):GetPlayerByUserId(${-t.ids[n]}) ~= nil) .. ">"`, timeout: 5, studio_id: t.server }, 8_000).then(said, () => '');
    if (here.includes('<false>')) { t.players[n] = ''; return; } if (Date.now() - t0 > most) throw new Error(`Player${n + 1} did not leave. Look at studio_output.`); await wait(every);
  }
}
/** They come back. Studio only knows new players, so what the game saved for the old number is handed to the new one first. */
export async function comeBack(link: Link, window: Window, t: Together, n: number, still: () => void, behind: (pid: number) => void, most = 90_000, every = 1000) {
  if (t.players[n]) throw new Error(`Player${n + 1} is still in the game.`); const was = t.ids[n], now = t.last + 1, t0 = Date.now(), other = new Set<string>();
  const server = (code: string) => link.call('execute_luau', { datamodel_type: 'Server', code, timeout: 10, studio_id: t.server }, 15_000).then(said);
  const saves = /<yes>/.test(await server(`local m = game:GetService("ReplicatedStorage"):FindFirstChild("BrickForemanTestData") if not m then return "<no>" end m:SetAttribute("HandOver", "${was}>${now}") for _ = 1, 40 do if m:GetAttribute("HandOver") == nil then return "<yes>" end task.wait(0.05) end return "<no>"`));
  t.last = now; await server('game:GetService("StudioTestService"):AddPlayers(1) return "ok"');
  for (;;) {
    still(); for (const p of await window.kids?.().catch(() => []) ?? []) if (!t.pids.includes(p)) { t.pids.push(p); behind(p); }
    const l: any[] = await link.call('list_roblox_studios', {}, 15_000).then((c) => JSON.parse(said(c)).studios ?? [], () => []);
    for (const s of l) if (!s.file && s.id !== t.server && !t.players.includes(s.id) && !other.has(s.id)) {
      const m = /<([^|>]*)\|(server|\d+)>/.exec(await link.call('execute_luau', { datamodel_type: 'Client', code: WHO, timeout: 5, studio_id: s.id }, 10_000).then(said, () => '')); if (!m) continue;
      if (m[1] === t.mark && m[2] === String(now)) { t.players[n] = s.id; t.ids[n] = now; return { id: now, saves }; } if (m[1] !== t.mark) other.add(s.id);
    }
    if (Date.now() - t0 > most) throw new Error(`Player${n + 1} did not come back in time. End the test with studio_play off and start it again.`); await wait(every);
  }
}
/** Ends the test and makes sure its windows are gone. */
export async function finish(link: Link | undefined, window: Window | undefined, t: Together) {
  if (link && t.server) await link.call('execute_luau', { datamodel_type: 'Server', code: 'game:GetService("StudioTestService"):EndTest("done") return "ok"', timeout: 5, studio_id: t.server }, 8_000).catch(() => {});
  const mine = new Set(t.pids); for (const p of await window?.kids?.().catch(() => []) ?? []) mine.add(p); await window?.end?.([...mine]);
}
