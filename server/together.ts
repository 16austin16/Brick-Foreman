// Several players in one test: a server window and one window for each player, which Studio opens by itself from the agent's own window.
import { randomBytes } from 'node:crypto';
import type { Content } from './filetools.ts';
import type { Link, Window } from './desk.ts';

export interface Together { server: string; players: string[]; /** The player whose window is used now, counted from 0. */ at: number; pids: number[] }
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
      const list = Array.from({ length: players }, (_, i) => found.get(String(i + 1))); if (found.has('server') && list.every(Boolean)) { await kids(); return { server: found.get('server')!, players: list as string[], at: 0, pids: [...pids] }; }
      const over = /<(.*)>/s.exec(await link.call('execute_luau', { datamodel_type: 'Edit', code: `return "<" .. tostring(game:GetService("ServerStorage"):GetAttribute("BrickForemanTogether") or "") .. ">"`, timeout: 5, studio_id: own }, 10_000).then(said, () => ''))?.[1];
      if (over) throw new Error(`Studio could not start a test with ${players} players: ${over}`); if (Date.now() - t0 > most) throw new Error(`Studio opened only ${found.size} of ${players + 1} windows for a test with ${players} players. Try once more; if it happens again, test with one player and say in your summary what you could not test.`);
      await wait(every);
    }
  } catch (e) { await kids(); await finish(link, window, { server: found.get('server') ?? '', players: [], at: 0, pids: [...pids] }); throw e; }
}
/** Ends the test and makes sure its windows are gone. */
export async function finish(link: Link | undefined, window: Window | undefined, t: Together) {
  if (link && t.server) await link.call('execute_luau', { datamodel_type: 'Server', code: 'game:GetService("StudioTestService"):EndTest("done") return "ok"', timeout: 5, studio_id: t.server }, 8_000).catch(() => {});
  const mine = new Set(t.pids); for (const p of await window?.kids?.().catch(() => []) ?? []) mine.add(p); await window?.end?.([...mine]);
}
