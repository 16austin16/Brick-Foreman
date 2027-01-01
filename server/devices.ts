// How the game looks and is held on other devices: Studio's own device simulation, and a check of everything a player can press.
import type { Content } from './filetools.ts';

export const DEVICES = ['computer', 'small phone', 'phone', 'tablet', 'console'] as const;
/** Full HD is for filming: the shape of a video, with the menus of a computer. */
export type Device = (typeof DEVICES)[number] | 'full hd';
type Use = (name: string, args: object, ms?: number) => Promise<Content[]>; type Side = 'Edit' | 'Client';
/** What Studio calls them, best first. Its list changes with every update, so the last word is any device of that form. */
const LOOK_FOR: Record<Exclude<Device, 'computer'>, { form: string; names: string[] }> = {
  'small phone': { form: 'Phone', names: ['Samsung Galaxy A06', 'iPhone 7'] }, phone: { form: 'Phone', names: ['iPhone 17 Pro', 'iPhone 16 Pro', 'iPhone 16'] },
  tablet: { form: 'Tablet', names: ['iPad 10th Generation', 'iPad A16'] }, console: { form: 'Console', names: ['Xbox One', 'PS5'] }, 'full hd': { form: 'Desktop', names: ['HD 1080', 'HD 720'] },
};
const read = (c: Content[]) => { const s = c.map((x) => x.type === 'text' ? x.text : '').join('\n'); try { return JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1)); } catch { throw new Error(s.slice(0, 300) || 'Studio did not answer'); } };

/** Studio remembers how phones are held, also for the owner's own windows. So it is read before the first change and put back. */
let owners = '';
const turned = (how: string) => `pcall(function() S:SetOrientationAsync(Enum.ScreenOrientation.${how}) end)`, HOW = /^(LandscapeLeft|LandscapeRight|Portrait)$/;
/** Runs in the window before it closes, or before an upright phone is swapped for something else. */
const holdAsBefore = () => `if S:GetDeviceAsync() ~= "default" then ${turned(owners || 'LandscapeLeft')} task.wait(0.2) end`;
export const leaveDevice = () => `local S = game:GetService("StudioDeviceSimulatorService") ${holdAsBefore()} S:StopSimulationAsync() return "ok"`;

const SWITCH = (want: { form: string; names: string[] } | null, upright: boolean) => `local S, H = game:GetService("StudioDeviceSimulatorService"), game:GetService("HttpService")
local want = H:JSONDecode([==[${JSON.stringify(want ?? {})}]==])
local name, was = "computer", ""
if want.form then
	local found, any
	for _, id in S:GetDeviceListAsync() do
		local i = S:GetDeviceInfoAsync(id)
		if i.DeviceForm.Name == want.form then
			any = any or { id = id, name = i.Name }
			local at = table.find(want.names, i.Name)
			if at and (not found or at < found.at) then found = { id = id, name = i.Name, at = at } end
		end
	end
	found = found or any
	if not found then return H:JSONEncode({ error = "This Studio has no such device." }) end
	if want.form == "Console" or want.form == "Desktop" then ${holdAsBefore()} end
	S:SetDeviceAsync(found.id) task.wait(0.3)
	if want.form ~= "Console" and want.form ~= "Desktop" then
		pcall(function() was = S:GetOrientationAsync().Name end)
		S:SetOrientationAsync(Enum.ScreenOrientation.${upright ? 'Portrait' : 'LandscapeLeft'})
	end
	name = found.name
else
	${holdAsBefore()}
	S:StopSimulationAsync()
end
task.wait(0.6)
local v = workspace.CurrentCamera.ViewportSize
return H:JSONEncode({ name = name, was = was, x = math.round(v.X), y = math.round(v.Y) })`;

/** Shows the game on another device. It only lasts as long as this Studio window. */
export async function switchDevice(use: Use, side: Side, device: Device, upright: boolean): Promise<{ name: string; x: number; y: number }> {
  if (upright && (device === 'computer' || device === 'console')) throw new Error('Only phones and tablets can be held upright.');
  const got = read(await use('execute_luau', { datamodel_type: side, code: SWITCH(device === 'computer' ? null : LOOK_FOR[device], upright), timeout: 20 }, 40_000)); if (got.error) throw new Error(got.error);
  if (!owners && HOW.test(got.was)) owners = got.was; return got;
}

const DIGITS = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'], CALLED: Record<string, string> = { enter: 'Return', esc: 'Escape', spacebar: 'Space', ' ': 'Space', shift: 'LeftShift', ctrl: 'LeftControl', control: 'LeftControl', alt: 'LeftAlt', del: 'Delete', uparrow: 'Up', downarrow: 'Down', leftarrow: 'Left', rightarrow: 'Right', arrowup: 'Up', arrowdown: 'Down', arrowleft: 'Left', arrowright: 'Right', '/': 'Slash', '-': 'Minus', '=': 'Equals', ',': 'Comma', '.': 'Period' };
/** What a key is called in Studio, which takes only its own names: 1 is One, Enter is Return. */
export const keyName = (k: string) => /^\d$/.test(k) ? DIGITS[+k] : /^[a-z]$/.test(k) ? k.toUpperCase() : CALLED[k === ' ' ? k : k.toLowerCase().replace(/[\s_-]+(?=\w)/g, '')] ?? k;
/** Keys and text the way Studio's own tool wants them. It calls the text text_inputs, and says only "Argument 1 missing or nil" when that is not there. */
export const typed = (actions: { action: string; key_code?: string; text?: string }[]) => actions.map(({ text, key_code, ...a }) => ({ ...a, ...(key_code !== undefined ? { key_code: keyName(key_code) } : {}), ...(text !== undefined ? { text_inputs: text } : {}) }));

/** All of the player's screen, also beside a notch and under the top bar, which is what a picture shows. Counted like AbsolutePosition, so its top left corner is not 0, 0. */
const AREA = `local G = game:GetService("GuiService")
local v, top = workspace.CurrentCamera.ViewportSize, G:GetGuiInset().Y
local ok, r = pcall(function() return G:GetInsetArea(Enum.ScreenInsets.None) end)
local x, y, w, h = 0, -top, v.X, v.Y
if ok and r and r.Width > 0 then x, y, w, h = r.Min.X, r.Min.Y, r.Width, r.Height end`;
export interface Area { x: number; y: number; w: number; h: number }
export const screenArea = async (use: Use): Promise<Area> => read(await use('execute_luau', { datamodel_type: 'Client', code: `${AREA}\nreturn game:GetService("HttpService"):JSONEncode({ x = x, y = y, w = w, h = h })`, timeout: 10 }, 20_000));
/** On a device with a notch Studio counts the mouse from another corner than AbsolutePosition, and misses what it is told to click by name. Tried in Studio on 1 January 2027. This turns everything into places that are hit. */
export async function aimed<T extends { x?: number; y?: number; instance_path?: string }>(use: Use, actions: T[]): Promise<T[]> {
  const names = [...new Set(actions.flatMap((a) => a.instance_path ? [a.instance_path] : []))]; if (!names.length && !actions.some((a) => a.x !== undefined)) return actions;
  const got = read(await use('execute_luau', { datamodel_type: 'Client', timeout: 10, code: `${AREA}
local H, at = game:GetService("HttpService"), {}
for i, path in H:JSONDecode(${JSON.stringify(JSON.stringify(names))}) do
	local it = game
	for n, part in string.split((string.gsub(path, "^game%.", "")), ".") do
		if it then it = if n == 1 and part == "LocalPlayer" then game.Players.LocalPlayer elseif it == game.Players and part == "LocalPlayer" then it.LocalPlayer else it:FindFirstChild(part) end
	end
	local p = if it and it:IsA("GuiObject") then it.AbsolutePosition + it.AbsoluteSize / 2 elseif it and it:IsA("PVInstance") then workspace.CurrentCamera:WorldToScreenPoint(it:GetPivot().Position) else nil
	at[i] = if p then { p.X, p.Y } else false
end
return H:JSONEncode({ dx = -x, dy = -y - top, at = at })` }, 20_000)) as { dx: number; dy: number; at: ([number, number] | false)[] };
  return actions.map((a) => { const p = a.instance_path ? got.at[names.indexOf(a.instance_path)] : a.x !== undefined && a.y !== undefined ? [a.x, a.y] : false; if (!p) return a; const { instance_path: _, ...rest } = a; return { ...rest, x: Math.round(p[0] + got.dx), y: Math.round(p[1] + got.dy) } as T; });
}

const CHECK = (side: Side, touch: boolean, pad: boolean) => `local H, G = game:GetService("HttpService"), game:GetService("GuiService")
local v, inset = workspace.CurrentCamera.ViewportSize, G:GetGuiInset()
local root = ${side === 'Client' ? 'game:GetService("Players").LocalPlayer.PlayerGui' : 'game:GetService("StarterGui")'}
local out = { off = {}, small = {}, text = {}, over = {}, jump = {}, unpickable = {}, buttons = 0 }
local function name(g) return (string.gsub(g:GetFullName(), "^.*PlayerGui%.", "")) end
local function add(list, s) if #list < 12 then table.insert(list, s) end end
-- What of it is really on the screen, after everything around it has cut off its part
local function rect(g)
	local x0, y0 = g.AbsolutePosition.X, g.AbsolutePosition.Y
	local x1, y1 = x0 + g.AbsoluteSize.X, y0 + g.AbsoluteSize.Y
	local scrolled, at = false, g.Parent
	while at and at ~= root do
		if at:IsA("GuiObject") then
			if not at.Visible then return nil end
			if at:IsA("ScrollingFrame") then scrolled = true end
			if at.ClipsDescendants then
				local p, s = at.AbsolutePosition, at.AbsoluteSize
				x0, y0, x1, y1 = math.max(x0, p.X), math.max(y0, p.Y), math.min(x1, p.X + s.X), math.min(y1, p.Y + s.Y)
			end
		elseif at:IsA("ScreenGui") then
			if not at.Enabled then return nil end
		elseif at:IsA("BillboardGui") or at:IsA("SurfaceGui") then
			return nil
		end
		at = at.Parent
	end
	return x0, y0, x1, y1, scrolled
end
local spots = {}
for _, g in root:GetDescendants() do
	if not g:IsA("GuiObject") or not g.Visible or g:FindFirstAncestor("TouchGui") then continue end
	local press = g:IsA("GuiButton") and g.Active or g:IsA("TextBox")
	local words = (g:IsA("TextLabel") or g:IsA("TextButton")) and g.Text ~= "" and g.TextTransparency < 0.9
	if not press and not words then continue end
	local x0, y0, x1, y1, scrolled = rect(g)
	if not x0 then continue end
	local shown = x1 - x0 > 1 and y1 - y0 > 1
	if scrolled and not shown then continue end
	local left, top = -inset.X, -inset.Y
	if not scrolled and (g.AbsolutePosition.X < left - 2 or g.AbsolutePosition.Y < top - 2 or g.AbsolutePosition.X + g.AbsoluteSize.X > left + v.X + 2 or g.AbsolutePosition.Y + g.AbsoluteSize.Y > top + v.Y + 2) then add(out.off, name(g)) end
	if words and not g.TextFits and g.TextTruncate == Enum.TextTruncate.None then add(out.text, name(g) .. ": the text does not fit")
	elseif words and g.TextFits and g.TextBounds.Y > 0 and g.TextBounds.Y < 9 then add(out.text, name(g) .. ": only " .. math.round(g.TextBounds.Y) .. " pixels high") end
	if press and shown then
		out.buttons += 1
		local w, h = math.round(g.AbsoluteSize.X), math.round(g.AbsoluteSize.Y)
		if ${touch} and math.min(w, h) < 36 then add(out.small, name(g) .. ": " .. w .. " by " .. h) end
		if ${pad} and not g.Selectable then add(out.unpickable, name(g)) end
		for _, o in spots do
			if g:IsDescendantOf(o.g) or o.g:IsDescendantOf(g) then continue end
			local w2, h2 = math.min(x1, o.x1) - math.max(x0, o.x0), math.min(y1, o.y1) - math.max(y0, o.y0)
			if w2 > 4 and h2 > 4 then add(out.over, name(g) .. " and " .. name(o.g)) end
		end
		table.insert(spots, { g = g, x0 = x0, y0 = y0, x1 = x1, y1 = y1 })
	end
end
local touchGui = ${touch} and root:FindFirstChild("TouchGui")
local jump = touchGui and touchGui:FindFirstChild("JumpButton", true)
if jump and jump.Visible and touchGui.Enabled then
	local p, s = jump.AbsolutePosition, jump.AbsoluteSize
	for _, o in spots do if math.min(o.x1, p.X + s.X) - math.max(o.x0, p.X) > 4 and math.min(o.y1, p.Y + s.Y) - math.max(o.y0, p.Y) > 4 then add(out.jump, name(o.g)) end end
end
local picked = nil
pcall(function() picked = G.SelectedObject end)
out.picked = if picked then name(picked) else ""
return H:JSONEncode(out)`;

/** Finds what a player on this device could not press or read. In plain sentences, one per kind of problem. */
export async function checkScreen(use: Use, side: Side, device: Device): Promise<string> {
  const touch = device === 'small phone' || device === 'phone' || device === 'tablet', pad = device === 'console';
  const r = read(await use('execute_luau', { datamodel_type: side, code: CHECK(side, touch, pad && side === 'Client'), timeout: 20 }, 30_000)), l = (x: unknown): string[] => Array.isArray(x) ? x : []; // an empty list arrives as [] or {}
  const say = (list: unknown, what: string) => l(list).length ? [`- ${what}: ${l(list).join('; ')}`] : [];
  const bad = [...say(r.off, `Partly or wholly off the screen${touch ? ', or where the camera cutout is' : ''}`), ...say(r.over, 'On top of each other'), ...say(r.jump, "Under the phone's jump button"), ...say(r.small, 'Too small for a finger, which needs about 44 by 44'), ...say(r.text, 'Text that is hard to read'), ...say(r.unpickable, 'Cannot be picked with a controller (Selectable is off)')];
  const start = pad && side === 'Client' && r.buttons ? [r.picked ? `The controller has ${r.picked} picked.` : 'Nothing is picked for the controller. If a menu is open, its code should set GuiService.SelectedObject to its first button.'] : [];
  return [`${r.buttons} thing${r.buttons === 1 ? '' : 's'} to press on the screen now.`, ...start, bad.length ? `Look at these, some may be meant that way:\n${bad.join('\n')}` : 'Everything is on the screen, big enough and readable. That is measured; still look at the picture yourself.'].join('\n');
}
