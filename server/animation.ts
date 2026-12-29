// Animations for players and NPCs, handed in as files: poses at certain times. A file is a small Luau program that returns them.
// In test copies Studio plays them under a temporary id. Only the owner puts an approved one on Roblox; its id then goes into the game's files.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { returned } from './mapchange.ts';

export const ANIMS = 'Assets/Animations', ANIM_IDS = `${ANIMS}/ids.json`;
export const isAnim = (path: string) => path.startsWith(`${ANIMS}/`) && !path.slice(ANIMS.length + 1).includes('/') && /\.luau$/i.test(path);
/** Which part hangs on which, for today's Roblox characters (R15). */
export const RIG: Record<string, string> = { LowerTorso: 'HumanoidRootPart', UpperTorso: 'LowerTorso', Head: 'UpperTorso', RightUpperArm: 'UpperTorso', RightLowerArm: 'RightUpperArm', RightHand: 'RightLowerArm', LeftUpperArm: 'UpperTorso', LeftLowerArm: 'LeftUpperArm', LeftHand: 'LeftLowerArm', RightUpperLeg: 'LowerTorso', RightLowerLeg: 'RightUpperLeg', RightFoot: 'RightLowerLeg', LeftUpperLeg: 'LowerTorso', LeftLowerLeg: 'LeftUpperLeg', LeftFoot: 'LeftLowerLeg' };
const EASES: Record<string, (x: number) => number> = { linear: (x) => x, smooth: (x) => x * x * (3 - 2 * x), in: (x) => x * x, out: (x) => 1 - (1 - x) ** 2, hold: (x) => x < 1 ? 0 : 1 };
const PRIORITIES = ['Idle', 'Movement', 'Action', 'Action2'], FPS = 30, MOST = 20;
/** One moment: when, and per part its move in studs and its turn as a quaternion. */
export type Frame = [number, Record<string, number[]>];
export interface Anim { name: string; key: string; about: string; loop: boolean; priority: string; seconds: number; parts: string[]; frames: Frame[]; /** In words, for the owner. */ says: string; /** What looks wrong but may be meant. */ odd: string[] }

const r = (v: number) => Math.round(v * 1e5) / 1e5 + 0;
/** Turned about X, then the new Y, then the new Z, as CFrame.Angles does it. */
export function quaternion(turn: number[]) {
  const [x, y, z] = turn.map((d) => d * Math.PI / 360), [cx, sx, cy, sy, cz, sz] = [Math.cos(x), Math.sin(x), Math.cos(y), Math.sin(y), Math.cos(z), Math.sin(z)];
  return [sx * cy * cz + cx * sy * sz, cx * sy * cz - sx * cy * sz, cx * cy * sz + sx * sy * cz, cx * cy * cz - sx * sy * sz];
}
/** Reads what a file returned. Everything in between two poses is worked out here, so it looks the same everywhere. */
export function readAnimation(file: string, v: any): Omit<Anim, 'name' | 'key'> {
  const bad = (why: string): never => { throw new Error(`${file}: ${why}`); }, num = (x: unknown, most: number): x is number => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) <= most, three = (x: unknown, most: number): x is number[] => Array.isArray(x) && x.length === 3 && x.every((y) => num(y, most));
  if (!v || typeof v !== 'object' || typeof v.about !== 'string' || !v.about.trim() || !Array.isArray(v.keys)) bad('must return { about = "one sentence for the owner", loop = false, keys = { { time = 0, pose = { ... } }, ... } }');
  const extra = Object.keys(v).find((k) => !['about', 'loop', 'priority', 'keys'].includes(k)); if (extra) bad(`does not know "${extra}"; there are about, loop, priority and keys`);
  const loop = v.loop === true, priority = v.priority ?? 'Action'; if (!PRIORITIES.includes(priority)) bad(`"priority" is one of ${PRIORITIES.join(', ')}`); if (v.keys.length < 2 || v.keys.length > 400) bad('needs 2 to 400 keys');
  type Key = { t: number; turn: number[]; move: number[]; ease: (x: number) => number }; const tracks = new Map<string, Key[]>(); let last = -1;
  v.keys.forEach((k: any, i: number) => {
    const no = (why: string): never => bad(`key ${i + 1}: ${why}`); if (!k || typeof k !== 'object' || !num(k.time, MOST) || k.time < 0) no(`"time" is in seconds, from 0 to ${MOST}`); if (k.time <= last) no('comes at or before the one before it'); if (!i && k.time !== 0) no('the first one has to be at time 0'); last = k.time;
    const ease = k.ease ?? 'smooth'; if (!Object.hasOwn(EASES, ease)) no(`"ease" is one of ${Object.keys(EASES).join(', ')}`); if (!k.pose || typeof k.pose !== 'object' || (Array.isArray(k.pose) && k.pose.length)) no('"pose" is a table like { RightUpperArm = { 90, 0, 0 } }');
    for (const [part, p] of Object.entries<any>(k.pose)) {
      if (!Object.hasOwn(RIG, part)) no(`there is no part called ${part}; there are ${Object.keys(RIG).join(', ')}`); const turn = Array.isArray(p) ? p : p?.turn ?? [0, 0, 0], move = Array.isArray(p) ? [0, 0, 0] : p?.move ?? [0, 0, 0];
      if (!three(turn, 1080)) no(`${part}: the turn is { x, y, z } in degrees`); if (!three(move, 20)) no(`${part}: "move" is { x, y, z } in studs, at most 20`);
      if (!tracks.has(part)) tracks.set(part, k.time > 0 ? [{ t: 0, turn: [0, 0, 0], move: [0, 0, 0], ease: EASES.linear }] : []); tracks.get(part)!.push({ t: k.time, turn, move, ease: EASES[ease] });
    }
  });
  const seconds = last, parts = Object.keys(RIG).filter((p) => tracks.has(p)); if (seconds < 0.1) bad('has to last at least 0.1 seconds'); if (!parts.length) bad('moves nothing');
  const at = (l: Key[], t: number) => { const i = l.findIndex((k) => k.t >= t - 1e-9); if (i < 0) return l.at(-1)!; const b = l[i], a = l[i - 1]; if (!a || Math.abs(b.t - t) < 1e-9) return b; const x = b.ease((t - a.t) / (b.t - a.t)), mix = (p: number[], q: number[]) => p.map((n, j) => n + (q[j] - n) * x); return { turn: mix(a.turn, b.turn), move: mix(a.move, b.move) }; };
  if (loop) for (const p of parts) { const a = at(tracks.get(p)!, 0), b = at(tracks.get(p)!, seconds), qa = quaternion(a.turn), qb = quaternion(b.turn); if (a.move.some((n, i) => Math.abs(n - b.move[i]) > 0.02) || Math.abs(qa.reduce((s, n, i) => s + n * qb[i], 0)) < 0.9999) bad(`it loops, so ${p} has to be the same in the last key as in the first; now it would jump`); }
  const times = [...new Set([...Array.from({ length: Math.ceil(seconds * FPS) }, (_, i) => r(i / FPS)), ...v.keys.map((k: any) => r(k.time))])].filter((t, i, l) => t <= seconds).sort((a, b) => a - b).filter((t, i, l) => !i || t - l[i - 1] > 0.004 || t === r(seconds));
  const frames = times.map((t): Frame => [t, Object.fromEntries(parts.map((p) => { const x = at(tracks.get(p)!, t); return [p, [...x.move, ...quaternion(x.turn)].map(r)]; }))]);
  const odd: string[] = [], range = (p: string) => (tracks.get(p) ?? []).map((k) => k.turn[0]); for (const s of ['Right', 'Left']) { if (range(`${s}LowerArm`).some((x) => x < -10)) odd.push(`the ${s.toLowerCase()} elbow bends backwards (its x should be above 0)`); if (range(`${s}LowerLeg`).some((x) => x > 10)) odd.push(`the ${s.toLowerCase()} knee bends forwards (its x should be below 0)`); }
  return { about: v.about.trim().slice(0, 300), loop, priority, seconds: r(seconds), parts, frames, odd, says: `${Math.round(seconds * 10) / 10} second${Math.round(seconds * 10) === 10 ? '' : 's'}${loop ? ', over and over' : ''}` };
}
const made = new Map<string, Anim>();
export async function animations(dir: string): Promise<Anim[]> {
  const at = join(dir, ANIMS), out: Anim[] = []; const files = existsSync(at) ? readdirSync(at, { withFileTypes: true }).filter((x) => x.isFile() && /\.luau$/i.test(x.name)).map((x) => x.name).sort() : []; if (files.length > 200) throw new Error(`${ANIMS} has more than 200 animations`);
  for (const f of files) {
    const path = `${ANIMS}/${f}`, name = f.replace(/\.luau$/i, ''); if (!/^[A-Za-z][A-Za-z0-9_]{0,49}$/.test(name)) throw new Error(`${path}: name it like CarryBox.luau, with only letters, numbers and _`);
    const { id, value } = await returned(dir, path, made); if (!made.has(id)) { const a = readAnimation(path, value); if (made.size > 200) made.clear(); made.set(id, { name, key: createHash('sha1').update(JSON.stringify([a.loop, a.priority, a.frames])).digest('hex').slice(0, 16), ...a }); } out.push({ ...made.get(id)!, name });
  }
  return out;
}
/** Which approved animation is on Roblox under which id. `of` is the version that was sent. */
export function animationIds(dir: string): Record<string, { asset: string; of: string }> {
  try { const v = JSON.parse(readFileSync(join(dir, ANIM_IDS), 'utf8')); return Object.fromEntries(Object.entries<any>(v).filter(([n, x]) => /^\w{1,50}$/.test(n) && /^\d{4,20}$/.test(x?.asset) && typeof x.of === 'string')); } catch { return {}; }
}
/** Adds ReplicatedStorage.Animations to a project, with every animation that is on Roblox. */
export function withAnimations(project: any, dir: string) {
  const ids = Object.entries(animationIds(dir)).filter(([n]) => existsSync(join(dir, ANIMS, `${n}.luau`))); if (!ids.length) return project;
  const at = (project.tree.ReplicatedStorage ??= {}), folder = (at.Animations ??= { $className: 'Folder' }); for (const [n, x] of ids) folder[n] ??= { $className: 'Animation', $properties: { AnimationId: `rbxassetid://${x.asset}` } }; return project;
}
const matrix = ([x, y, z, a, b, c, w]: number[]) => [x, y, z, 1 - 2 * (b * b + c * c), 2 * (a * b - c * w), 2 * (a * c + b * w), 2 * (a * b + c * w), 1 - 2 * (a * a + c * c), 2 * (b * c - a * w), 2 * (a * c - b * w), 2 * (b * c + a * w), 1 - 2 * (a * a + b * b)].map(r);
/** The animation as a Rojo project of its own, which makes the .rbxm file that Roblox takes. */
export function animationProject(a: Anim) {
  const frame = ([, poses]: Frame) => { const node = (part: string): any => { const kids = Object.keys(RIG).filter((p) => RIG[p] === part && (p in poses || Object.keys(RIG).some((q) => q in poses && above(q, p)))); const p = poses[part]; return { $className: 'Pose', $properties: { Weight: p ? 1 : 0, ...(p ? { CFrame: matrix(p) } : {}) }, ...Object.fromEntries(kids.map((k) => [k, node(k)])) }; }; return node('HumanoidRootPart'); };
  return { name: a.name, tree: { $className: 'KeyframeSequence', $properties: { Loop: a.loop, Priority: a.priority }, ...Object.fromEntries(a.frames.map((f, i) => [`Keyframe${i + 1}`, { $className: 'Keyframe', $properties: { Time: f[0] }, HumanoidRootPart: frame(f) }])) } };
}
const above = (part: string, p: string): boolean => RIG[part] === p || (!!RIG[part] && RIG[part] in RIG && above(RIG[part], p));
/** What Studio needs to make it. */
export const forStudio = (a: Anim) => ({ name: a.name, loop: a.loop, priority: a.priority, frames: a.frames });
export const makeAnimation = () => readFileSync(new URL('./animation-make.luau', import.meta.url), 'utf8').replaceAll('\r', '').replace('__RIG__', () => `{ ${Object.entries(RIG).map(([k, v]) => `${k} = "${v}"`).join(', ')} }`);
const long = (s: string) => { let eq = '='; while (s.includes(`]${eq}]`) || s.endsWith(`]${eq}`)) eq += '='; return `[${eq}[${s}]${eq}]`; };
/** Figures in a row, each at a later moment, so that one picture shows the whole movement: from the front below, from the side above. Right side orange, left side blue. */
export const MOMENTS = 7;
export const moments = (a: Anim) => Array.from({ length: MOMENTS }, (_, i) => r(a.seconds * i / (a.loop ? MOMENTS : MOMENTS - 1)));
export const strip = (a: Anim) => `local H = game:GetService("HttpService")
local make = (function() ${makeAnimation()}
end)()
local old = workspace:FindFirstChild("BrickForemanStrip") if old then old:Destroy() end
local box = Instance.new("Folder") box.Name = "BrickForemanStrip" box.Parent = workspace
local anim = Instance.new("Animation") anim.AnimationId = game:GetService("KeyframeSequenceProvider"):RegisterKeyframeSequence(make(H:JSONDecode(${long(JSON.stringify(forStudio(a)))})))
local rig: any = game:GetService("Players"):CreateHumanoidModelFromDescriptionAsync(Instance.new("HumanoidDescription"), Enum.HumanoidRigType.R15)
local colors = rig:FindFirstChildOfClass("BodyColors") if colors then colors:Destroy() end
local head = rig:FindFirstChild("Head")
for _, p in rig:GetDescendants() do if p:IsA("BasePart") then p.Color = if string.find(p.Name, "^Right") then Color3.fromRGB(235, 140, 60) elseif string.find(p.Name, "^Left") then Color3.fromRGB(80, 140, 230) else Color3.fromRGB(205, 205, 200) p.Material = Enum.Material.SmoothPlastic end end
rig.Humanoid.DisplayDistanceType = Enum.HumanoidDisplayDistanceType.None
local up, low = rig.Humanoid.HipHeight + rig.HumanoidRootPart.Size.Y / 2, {}
for row = 0, 1 do
	local base = 3000 + row * 8.5
	local floor = Instance.new("Part") floor.Anchored = true floor.Color = Color3.fromRGB(70, 74, 80) floor.Material = Enum.Material.SmoothPlastic floor.Size = Vector3.new(${MOMENTS * 6 + 2}, 0.3, 8) floor.Position = Vector3.new(0, base - 0.15, 0) floor.Parent = box
	for i, t in { ${moments(a).join(', ')} } do
		local m = rig:Clone()
		m.HumanoidRootPart.Anchored = true
		m:PivotTo(CFrame.new((${(MOMENTS + 1) / 2} - i) * 6, base + up, 0) * CFrame.Angles(0, if row == 1 then math.rad(90) else 0, 0))
		m.Parent = box
		local an = m.Humanoid:FindFirstChildOfClass("Animator") or Instance.new("Animator", m.Humanoid)
		local tr = an:LoadAnimation(anim)
		tr:Play(0)
		for _ = 1, 50 do if tr.Length > 0 then break end task.wait(0.1) end
		if tr.Length == 0 then return H:JSONEncode({ error = "Studio did not play it" }) end
		tr:AdjustSpeed(0)
		tr.TimePosition = t
		an:StepAnimations(0)
		local y = math.huge
		for _, p in m:GetChildren() do if p:IsA("BasePart") and p.Name ~= "HumanoidRootPart" then local s, c = p.Size / 2, p.CFrame y = math.min(y, c.Y - math.abs(c.RightVector.Y) * s.X - math.abs(c.UpVector.Y) * s.Y - math.abs(c.LookVector.Y) * s.Z) end end
		if row == 0 then table.insert(low, math.round((y - base) * 100) / 100) end
	end
end
rig:Destroy()
workspace.CurrentCamera.FieldOfView = 25
return H:JSONEncode({ low = low })`;
export const STRIP_VIEW = { from: [0, 3008, -52], at: [0, 3006.7, 0] };
export const STRIP_AWAY = 'local b = workspace:FindFirstChild("BrickForemanStrip") if b then b:Destroy() end workspace.CurrentCamera.FieldOfView = 70 return "ok"';

export const ANIMATING = `\n- Character animations, for players and NPCs. First ask yourself whether one is needed: Roblox already gives every character walking, running, jumping, falling, climbing, swimming, sitting, holding a tool, and the emotes wave, point, cheer, laugh and dance (Humanoid:PlayEmote). Doors, lifts, wheels and other things that are not characters are moved with code (TweenService), not with an animation. For anything else a character should do, write one: a file Assets/Animations/CarryBox.luau, a Luau program that runs outside Roblox and returns
  { about = "one plain sentence for the owner", loop = true, priority = "Action", keys = { { time = 0, pose = { RightUpperArm = { 80, 0, 10 }, LowerTorso = { turn = { 0, 0, 0 }, move = { 0, -0.1, 0 } } } }, { time = 0.4, ease = "smooth", pose = { ... } } } }.
  Each part turns { x, y, z } degrees against the part it hangs on, from standing upright with the arms down. x above 0 swings an arm, a leg or a hand forward and bends an elbow; a knee bends with x below 0; the torso and head lean back with x above 0. z above 0 lifts the right arm or leg out to the side, z below 0 the left one. y twists. "move" in studs is mostly for LowerTorso: it carries the whole body, so lower it when the knees bend, or the feet float. Parts: ${Object.keys(RIG).join(', ')}. ease is how it gets to that key: smooth, linear, in, out or hold. A part you never name keeps doing what it did, such as walking legs. For a loop the last key equals the first. Priorities: Idle, Movement, Action.
  Make it look alive: wind up before a big move, let it swing past and settle, move hips, chest and head along with the arms, and give the two sides slightly different times. Then look with studio_animation, which shows the whole movement as a row of figures, and fix it until it reads clearly. In your code use ReplicatedStorage.Animations.<Name>, an Animation, with the character's Animator: LoadAnimation. It is there in your test copy; in the real game only after the owner has put it on Roblox with a click on the Roblox page, so wait for it with a time limit, WaitForChild(name, 5), and let the game go on without it. Say that in the summary. Only for R15 characters. Never touch ids.json. Then play it in the game and record a studio_video of it.`;
