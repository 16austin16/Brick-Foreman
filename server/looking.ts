// What an agent sees in its Studio window: waits until the map is really there, and keeps pictures from before and after its work.
import type { Content } from './filetools.ts';

/** One spot, pictured without and with the work. Names of files in the shots folder. */
export interface Pair { name: string; side: 'Edit' | 'Client'; from?: number[]; at?: number[]; before?: string; after?: string; /** When the version in the after picture was opened. */ opened?: number; /** A single picture, without a before. */ shot?: string; taken?: number; /** The video that picture is a still from, and how long it is. */ video?: string; seconds?: number; /** That video is a finished trailer, with sound. */ trailer?: boolean; /** The device it shows, when it is not a computer. */ on?: string }
type Use = (name: string, args: object, ms?: number) => Promise<Content[]>;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const text = (c: Content[]) => c.map((x) => x.type === 'text' ? x.text : '').join('\n');

const EDIT = `local S = game:GetService("ServerStorage")
return game:GetService("HttpService"):JSONEncode({ ready = S:GetAttribute("BrickForemanReady") or "", step = S:GetAttribute("BrickForemanStep") or "", blocks = S:GetAttribute("BrickForemanBlocks") == true, queue = game:GetService("ContentProvider").RequestQueueSize, parts = #workspace:GetDescendants() })`;
// A loading screen or menu is something solid that fills the whole view.
const CLIENT = `local v = workspace.CurrentCamera.ViewportSize
local me = game:GetService("Players").LocalPlayer
local cover = ""
local function solid(g)
	if g.AbsoluteSize.X < v.X * 0.95 or g.AbsoluteSize.Y < v.Y * 0.9 then return false end
	if g.BackgroundTransparency > 0.05 and not ((g:IsA("ImageLabel") or g:IsA("ImageButton")) and g.Image ~= "" and g.ImageTransparency <= 0.05) then return false end
	local at = g
	while at and not at:IsA("ScreenGui") do
		if at:IsA("GuiObject") and not at.Visible or at:IsA("CanvasGroup") and at.GroupTransparency > 0.05 then return false end
		at = at.Parent
	end
	return at ~= nil and at.Enabled
end
for _, g in me.PlayerGui:GetDescendants() do if g:IsA("GuiObject") and solid(g) then cover = g:GetFullName() break end end
return game:GetService("HttpService"):JSONEncode({ ready = if game:IsLoaded() then "ok" else "", person = me.Character ~= nil, queue = game:GetService("ContentProvider").RequestQueueSize, parts = #workspace:GetDescendants(), cover = cover })`;

const LONGEST = 12 * 60_000;
export interface Settled { seconds: number; parts: number; /** What still fills the screen. */ cover: string; ready: string; /** Nothing changed any more. */ calm: boolean; /** Whether the player stands in the world. Some games first show a menu. */ person: boolean; /** Some placed models lose their shape while playing. */ blocks: boolean }
/** Waits until the map stands there and nothing more is being loaded. Null when Studio gives no answer to that.
 *  A version with large map changes takes minutes: as long as it says how far it is and gets further, the time starts again. */
export async function settle(use: Use, side: 'Edit' | 'Client', most: number, needReady = true, every = 600, onStep?: (step: string) => void): Promise<Settled | null> {
  const t0 = Date.now(); let since = t0, step = '', last = '', same = 0, now = { ready: '', queue: 0, parts: 0, cover: '', person: true, blocks: false }, misses = 0;
  for (;;) {
    const said = await use('execute_luau', { datamodel_type: side, code: side === 'Edit' ? EDIT : CLIENT, timeout: 10 }, 20_000).then(text, () => '');
    let got: any; try { got = JSON.parse(said.slice(said.indexOf('{'), said.lastIndexOf('}') + 1)); } catch { /* not there yet */ }
    if (typeof got?.parts === 'number') { now = { cover: '', person: true, blocks: false, ...got }; const key = `${now.queue} ${now.parts} ${now.cover} ${now.person}`; same = key === last ? same + 1 : 0; last = key; if (got.step && got.step !== step) { step = got.step; since = Date.now(); onStep?.(step); } }
    else if (said && ++misses >= 3) return null; // it answers, but not this
    const calm = same >= 3 || (same >= 1 && now.queue === 0), out = (c: boolean) => ({ seconds: Math.round((Date.now() - t0) / 1000), parts: now.parts, cover: now.cover, ready: now.ready, calm: c, person: now.person, blocks: now.blocks });
    if (last && calm && (now.ready || !needReady) && !now.cover && (now.person || same >= 8)) return out(true);
    if (Date.now() - since > most || Date.now() - t0 > LONGEST) return last ? out(false) : null;
    await wait(every);
  }
}

/** A picture with everything in it: the first look only makes Studio load what that spot needs. */
export async function look(use: Use, side: 'Edit' | 'Client', from?: number[], at?: number[]): Promise<Content[]> {
  const take = () => use('screen_capture', { capture_id: `look_${Date.now()}`, datamodel_type: side, ...(from && at ? { camera_position: from, look_at_position: at } : {}) });
  if (!from || !at) return take();
  if (side === 'Client') await use('execute_luau', { datamodel_type: 'Server', code: `for _, p in game:GetService("Players"):GetPlayers() do pcall(function() p:RequestStreamAroundAsync(Vector3.new(${at.map(Number).join(', ')}), 5) end) end return "ok"`, timeout: 15 }, 20_000).catch(() => {});
  await take(); await settle(use, side, 12_000, false); return take();
}

export const pairs = (t: { pictures?: string | null }): Pair[] => { try { return JSON.parse(t.pictures || '[]'); } catch { return []; } };
export const complete = (l: Pair[]) => l.filter((p) => p.before && p.after);
/** What goes with a version: every finished pair, and the single pictures taken since the version before it, because older ones show older work. */
export const handed = (l: Pair[], since: number) => [...complete(l), ...l.filter((p) => p.shot && p.taken! > since)];
export const MAX_SHOTS = 20, MAX_SPOTS = 12;
/** Where the next picture of this name is taken from. The after picture always uses the view of the one before. */
export function viewOf(l: Pair[], name: string, before: boolean, given: { side: Pair['side']; from?: number[]; at?: number[]; on?: string }): Pair {
  l = l.filter((p) => !p.shot); const have = l.find((p) => p.name === name); if (!given.from !== !given.at) throw new Error('Give both from and at, or neither.');
  if (!before) { if (!have?.before) throw new Error(`There is no before picture called "${name}"${l.length ? `; there are: ${l.map((p) => p.name).join(', ')}` : ''}. Call open_studio with before: true and take that one first.`); return have; }
  if (given.side === 'Edit' && !given.from) throw new Error('Say where the camera is and what it looks at: from and at.');
  if (!have && l.length >= MAX_SPOTS) throw new Error(`${MAX_SPOTS} spots are enough. Use a name you already have.`);
  const same = have && JSON.stringify([have.side, have.from, have.at, have.on]) === JSON.stringify([given.side, given.from, given.at, given.on]);
  return { name, ...given, ...(same ? { after: have.after, opened: have.opened } : {}) };
}
