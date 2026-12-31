// A trailer for the game's page on Roblox: agents film shots in Studio, and the desktop app cuts them into one video.
import { readFileSync } from 'node:fs';
import type { Content } from './filetools.ts';

/** In seconds. Roblox takes videos of up to 30 seconds. */
export const LONGEST = 30, SHORTEST = 5, MAX_FILMED = 16, TRAILERS = 'Assets/Trailers';
const WIDTH = 1920, HEIGHT = 1080, FPS = 30, BITRATE = 12e6;

export interface Key { at: number; from: number[]; look: number[]; fov?: number }
export interface Camera { keys: Key[]; follow?: string; hide?: boolean; /** Leave the camera to the game. */ still?: boolean }
const v = (p: number[]) => `Vector3.new(${p.map(Number).join(', ')})`;
/** What runs in the player's Studio: put the camera at its first point, let it go, and give it back. */
export function filming(c: Camera) {
  const k = c.keys; if (!k.length) throw new Error('Give the camera at least one point.'); if (k.length > 1 && k.some((x, i) => i && x.at <= k[i - 1].at)) throw new Error('The points of the camera have to be in order of time, each later than the one before.');
  const same = k.findIndex((x) => x.from.every((n, i) => Math.abs(n - x.look[i]) < 0.01)); if (same >= 0) throw new Error(`Point ${same + 1} of the camera looks at the place where it stands.`);
  const path = c.follow?.replace(/^game\./, '').split('.'), start = readFileSync(new URL('./film.luau', import.meta.url), 'utf8')
    .replace('__KEYS__', () => `{ ${k.map((x) => `{ ${Number(x.at)}, ${v(x.from)}, ${v(x.look)}, ${Number(x.fov ?? 60)} }`).join(', ')} } :: { any }`).replace('__FOLLOW__', () => path ? `{ ${path.map((p) => JSON.stringify(p)).join(', ')} } :: any` : 'nil :: any').replace('__HIDE__', String(!!c.hide)).replace('__PLAIN__', String(!!c.still));
  return { start, go: 'workspace:SetAttribute("FilmStart", os.clock()) return "ok"', end: `pcall(function() game:GetService("RunService"):UnbindFromRenderStep("BrickForemanFilm") end)
local cam, Tags = workspace.CurrentCamera, game:GetService("CollectionService")
local fov = workspace:GetAttribute("FilmFov")
if fov then cam.FieldOfView = fov end
for _, gui in Tags:GetTagged("BrickForemanFilmHid") do gui.Enabled = true Tags:RemoveTag(gui, "BrickForemanFilmHid") end
for kind in string.gmatch(workspace:GetAttribute("FilmHid") or "", "%a+") do game:GetService("StarterGui"):SetCoreGuiEnabled((Enum.CoreGuiType :: any)[kind], true) end
for _, name in { "FilmStart", "FilmFov", "FilmHid" } do workspace:SetAttribute(name, nil) end
return "ok"` };
}

/** Something filmed for a trailer: a file in data/shots. The camera began to move after `lead` seconds. */
export interface Shot { name: string; file: string; seconds: number; lead: number }
export const shotsOf = (t: { film?: string | null }): Shot[] => { try { return JSON.parse(t.film || '[]'); } catch { return []; } };
export interface CutShot { shot: string; from: number; seconds: number; caption: string; fade: boolean }
export interface CutSound { sound: string; version?: number; at: number; volume: number; seconds?: number }
export interface Cut { shots: CutShot[]; sounds: CutSound[]; logo: string; logo_seconds: number }
/** What the desktop app joins. All files as full paths; a sound that goes on repeats by itself. */
export interface Joining { width: number; height: number; fps: number; bitrate: number; clips: { file: string; start: number; seconds: number; fade: boolean; caption: string }[]; sounds: { file: string; at: number; volume: number; loop: boolean; seconds?: number }[]; logo?: { file: string; seconds: number }; out: string }
export interface Joined { seconds: number; bytes: number; /** 0 to 1: the loudest moment before it was evened out. */ loud: number; /** Twelve pictures from start to end, and one for the owner, as JPG. */ sheet: string; poster: string }

const FADE = 0.4, one = (n: number) => String(Math.round(n * 10) / 10);
/** Checks a cut against what was filmed. Gives when each shot starts, and the length of the whole. */
export function lay(cut: Cut, filmed: Shot[]) {
  let at = 0; const starts: number[] = [], clips = cut.shots.map((c, i) => {
    const s = filmed.find((x) => x.name === c.shot); if (!s) throw new Error(`There is no shot "${c.shot}".${filmed.length ? ` You filmed: ${filmed.map((x) => x.name).join(', ')}.` : ' Film some with film_shot first.'}`);
    const long = s.seconds - s.lead; if (c.from + c.seconds > long + 0.05) throw new Error(`"${c.shot}" is ${one(long)} seconds long, so ${one(c.seconds)} seconds from ${one(c.from)} on do not fit.`);
    if (i && c.fade) at -= Math.min(FADE, c.seconds / 2); starts.push(at); at += c.seconds; return { file: s.file, start: c.from + s.lead, seconds: c.seconds, fade: c.fade, caption: c.caption.trim() };
  });
  if (at < SHORTEST || at > LONGEST) throw new Error(`Together that is ${one(at)} seconds. A trailer has ${SHORTEST} to ${LONGEST}; Roblox takes none that is longer.`);
  if (cut.logo && cut.logo_seconds >= at / 2) throw new Error('The logo would cover half of the trailer.');
  const late = cut.sounds.find((s) => s.at >= at); if (late) throw new Error(`"${late.sound}" would start at ${one(late.at)}, after the trailer has ended (${one(at)}).`);
  return { clips, starts, seconds: at };
}
export const joining = (clips: Joining['clips'], sounds: Joining['sounds'], logo: Joining['logo'], out: string): Joining => ({ width: WIDTH, height: HEIGHT, fps: FPS, bitrate: BITRATE, clips, sounds, logo, out });

/** Added for the agent whose task is a trailer. */
export const TRAILING = `

This task is a trailer: a video of ${SHORTEST} to ${LONGEST} seconds for the game's page on Roblox. You film shots in Studio with film_shot and join them with make_trailer. You change nothing in the game; the only files you may add are in ${TRAILERS}.
- Plan first: 5 to 9 shots of 2 to 5 seconds, each showing one thing players do, not only scenery. The best moment comes first, because people decide in the first two seconds. Vary close and wide, and let something move in every shot: the camera, a car, a player.
- Work: open_studio, studio_play, bring the game to the moment (a test player with progress helps), rehearse, then film_shot. Look at its pictures: is the thing in the middle, well lit, not hidden by a wall, tree or menu, with no error on the screen? If not, film it again under the same name. Film a little more than you need at both ends.
- Camera: follow keeps it with a car or player; its points are then seen from that object, with -Z ahead of it, X to its right and Y up. Slow, simple moves look best: along, around or slowly closer. Keep it clear of the ground and of things that stand by the road. Hide the menus, unless the shot is about one.
- Roblox looks at every video, allows 3 uploads a month, and counts refused ones too. So: only what is really in the game, looking as it does there. No voices, no music with lyrics, nothing from outside the game. At most 3 short captions, only for what one does, like "Repair cars and sell them": no praise, prices, offers or calls to play.
- Sound: the shots are silent, because your Studio is. Put sounds under them with make_trailer: those of the game in Assets/Sounds, new ones made with make_sound, which for this task go into ${TRAILERS}/Sounds and stay out of the game (a quiet steady beat as a loop, a whoosh at a cut, engines, a cash register), or a sound file the owner put into the project. Never take music from elsewhere. You cannot hear, so keep it simple and say in your summary that nobody has listened yet.
- End with the logo, when the project has one with a see-through background; ask where it is only if you cannot find it.
- Look at the twelve pictures make_trailer gives back and change the cut until it is good; that is quick, and needs no Studio, so call close_studio before. The owner plays the finished video in Review. In the summary, list the shots in order in one line each.`;
