// An agent that plays the game as a made-up person who knows nothing about it. It gets no files, no rules, no names of things in the game and no word
// about other work: only the picture on the screen, keys, the mouse and a diary. Everything it is told goes through here.
import { z } from 'zod';
import { type Area, DEVICES, type Device } from './devices.ts';
import { LOST } from './desk.ts';
import { imageSize } from './images.ts';
import type { Content } from './filetools.ts';
import type { AppTool } from './runner.ts';

export interface Play { /** What this person plays on. */ device: Device; /** The save it starts with, one of the game's test players. The agent is not told. */ save?: string; /** So long the game runs at most. */ minutes: number }
export const playOf = (t: { plays?: string | null }): Play | null => { try { return t.plays ? JSON.parse(t.plays) : null; } catch { return null; } };
export const PLAY = z.object({ device: z.enum(DEVICES).default('computer').describe('What this person plays on. Most players are on a phone'), test_player: z.string().max(100).optional().describe('Starts with the saves of this test player of the game, for someone who has played before. Leave out for a new player. The agent is not told'), minutes: z.number().int().min(5).max(60).default(30).describe('The game runs at most so long. The person may leave earlier') });

export const PLAYER = `You play a Roblox game as the made-up person in your brief, and you keep that person's diary. The people who make the game read it to learn what it is like for someone who sees it for the first time.

- You are that person from now on. What they like, how patient they are, how well they read and what they have to spend decide what you do. Do what they would do next, not what would be thorough, clever or helpful.
- You know nothing about this game except what you see on the screen. Nobody explains anything to you. Do not guess at how it was made, and do not use what you may know about similar games unless this person would know it too.
- You are not a tester. Do not go looking for faults, do not try everything, and do not finish anything only because it can be finished. If the person would walk past something, walk past it. If they would not understand a text or not read it at all, neither do you.
- Write in the diary with write_diary while you play, about once a minute and whenever something changes what the person feels or wants: what they see, what they want, what they do and why. What they decide against counts as much as what they do, so write that too, with the reason in their own words. Be honest: bored, confused, annoyed, proud or excited, as they would be. Write it when it happens, not afterwards from memory.
- All the money this person has for games is in your brief. Nothing real is paid here and what is paid for may not arrive, which is not the game's fault. When the person would really pay, press the button the way they would, close what Roblox itself shows, write down what it was, what it cost and what is left, and go on.
- Real time goes by in the game while you think, so the game waits for you more than for a person. Judge how long something takes by what had to be done for it, not by the clock.
- When the game cannot be opened, a picture stays black or a key does nothing at all, that may be this PC and not the game. Write it down as that.
- Stop when this person would stop, also after two minutes: because it got boring, annoying or too hard, because they have to go, or because they are satisfied. Then call leave_game and say why in their words. You are also told when the time is over.

Your tools: join_game starts the game. press_keys walks (W, A, S, D), jumps (Space), turns the view (Left and Right arrow) and presses whatever key the game names. point moves and clicks the mouse, or a finger on a phone, at a spot in the last picture, counted in its pixels from the top left. Both show you the screen afterwards. look and wait do that without doing anything. You have no files and cannot ask anyone.`;
/** Everything else it is told. Nothing of the game's rules, files, other work, not even the title of the task, which could give away what it is for. */
export const playBrief = (game: string, brief: string, p: Play, diary: string[]) => `The game: ${game}\nYou play on: ${p.device}\n\nWho you are:\n${brief}${diary.length ? `\n\nYou have played already. Your diary so far:\n${diary.map((x) => `- ${x}`).join('\n')}` : ''}`;

/** An ordinary player with plain clothes, for the test copy only. Otherwise everybody would look like the owner's own avatar, which can be anything and takes the player's mind off the game. A StarterHumanoidDescription does nothing in Studio (tried on 1 January 2027), a StarterCharacter does. It does not take over how the game lets players walk and jump, so that is copied. */
export const ORDINARY = `local P, S = game:GetService("Players"), game:GetService("StarterPlayer")
if S:FindFirstChild("StarterCharacter") then return "The game has its own" end
local d = Instance.new("HumanoidDescription")
local skin, legs = Color3.fromRGB(234, 184, 146), Color3.fromRGB(39, 54, 80)
d.HeadColor, d.LeftArmColor, d.RightArmColor = skin, skin, skin
d.TorsoColor, d.LeftLegColor, d.RightLegColor = Color3.fromRGB(52, 101, 164), legs, legs
d.Shirt, d.Pants, d.HairAccessory = 144076358, 144076760, "63690008"
local ok, m = pcall(function() return P:CreateHumanoidModelFromDescription(d, Enum.HumanoidRigType.R15) end)
if not ok then S.LoadCharacterAppearance = false return "Plain, because the clothes did not load" end
local h = m:FindFirstChildOfClass("Humanoid")
h.WalkSpeed, h.MaxSlopeAngle, h.UseJumpPower = S.CharacterWalkSpeed, S.CharacterMaxSlopeAngle, S.CharacterUseJumpPower
if S.CharacterUseJumpPower then h.JumpPower = S.CharacterJumpPower else h.JumpHeight = S.CharacterJumpHeight end
m.Name = "StarterCharacter"
m.Parent = S
return "ok"`;
export interface PlayDeps {
  play: Play; /** One of the app's own tools for Studio. */ use: (tool: string, args: object) => Promise<unknown>; /** The window is open and the game runs in it. */ open: () => boolean; /** Gives the player an ordinary look, once its copy is open. */ dress: () => Promise<unknown>;
  /** The player's whole screen, as the mouse counts it. */ screen: () => Promise<Area>;
  write: (text: string) => void; written: () => number; /** What went wrong on this PC, for the owner only. */ trouble: (text: string) => void; left: (why: string, minutes: number) => void | Promise<void>; wait?: (ms: number) => Promise<unknown>;
}
/** Kept between two runs of the same agent. `seen`: the last time the game was surely there, because a closed game does not count. */
export interface Clock { since: number | null; before: number; seen: number }
const KEY = z.string().max(20).describe('Like W, Space, E, LeftShift, Left'), MOODS = ['would leave', 'annoyed', 'it is okay', 'having fun', 'loves it'];
export function playerTools(d: PlayDeps, clock: Clock): AppTool[] {
  const rest = d.wait ?? ((ms: number) => new Promise((r) => setTimeout(r, ms))); let size: [number, number] | null = null, tries = 0;
  const at = () => { if (d.open()) clock.seen = Date.now(); return clock.seen; }, minutes = () => (clock.before + (clock.since ? Math.max(0, at() - clock.since) : 0)) / 60_000, pause = () => { clock.before = minutes() * 60_000; clock.since = null; };
  const over = (): Content[] => minutes() >= d.play.minutes ? [{ type: 'text', text: 'The time is over. Write the last thing in your diary and call leave_game. If the person would have gone on, say so.' }] : [];
  /** What the app's own tools say about an error names things a player does not know. */
  const safe = async (tool: string, args: object): Promise<Content[]> => { try { const r = await d.use(tool, args); return typeof r === 'string' ? [{ type: 'text', text: r }] : r as Content[]; } catch (e: any) { d.trouble(e.message); throw new Error(e.message === LOST ? 'This PC did not answer for a moment. That is not the game\'s fault. Look at the screen first, because some of it may have been done.' : d.open() ? 'That did not work on this PC. It is not the game\'s fault. Try it once more or do something else.' : 'The game is closed on this PC. That is not the game\'s fault. Call join_game.'); } };
  /** The app's own tools take at most 30 actions at once, and one step here can be several. A step is never cut in two, so no key stays down in between. */
  const send = async (tool: string, steps: object[][]) => { let now: object[] = []; for (const s of steps) { if (now.length + s.length > 30) { await safe(tool, { actions: now }); now = []; } now.push(...s); } if (now.length) await safe(tool, { actions: now }); };
  const inGame = () => { if (!clock.since || !d.open()) { pause(); throw new Error('You are not in the game. Call join_game.'); } };
  const see = async (sharp = false): Promise<Content[]> => {
    const got = await safe('studio_look', { side: 'Client', sharp }), im = got.find((x) => x.type === 'image'); if (im?.type === 'image') size = imageSize(Buffer.from(im.data, 'base64')) ?? size;
    return [im ?? { type: 'text', text: 'The screen looks exactly as in the last picture.' }, ...(im && size ? [{ type: 'text' as const, text: `The picture is ${size[0]} wide and ${size[1]} high.` }] : []), ...over()];
  };
  const spot = async (x: number, y: number) => { if (!size) throw new Error('Look at the screen first.'); if (x < 0 || y < 0 || x > size[0] || y > size[1]) throw new Error(`The last picture is ${size[0]} wide and ${size[1]} high, so that is outside the screen.`); const s = await d.screen(); return { x: Math.round(s.x + x * s.w / size[0]), y: Math.round(s.y + y * s.h / size[1]) }; };
  return [
    { name: 'join_game', description: 'Start the game. It can take a few minutes until it is there.', schema: {}, run: async () => {
      if (clock.since && d.open()) return ['You are in the game already.', ...await see()].map((x) => typeof x === 'string' ? { type: 'text' as const, text: x } : x); const again = clock.before > 0 || !!clock.since || d.written() > 0; pause();
      if (++tries > 3) throw new Error('The game does not start on this PC. Write that in your diary and call leave_game.');
      try { await d.use('open_studio', { ...(d.play.save ? { test_player: d.play.save } : {}) }); await Promise.resolve(d.use('studio_book', { minutes: d.play.minutes + 10 > 60 ? 60 : d.play.minutes + 10 })).catch(() => {}); if (d.play.device !== 'computer') await d.use('studio_device', { device: d.play.device, upright: false }); await d.dress().catch((e) => d.trouble(`The player keeps your own avatar: ${e.message}`)); await d.use('studio_play', { on: true }); }
      catch (e: any) { d.trouble(e.message); throw new Error('The game did not start on this PC. That is not the game\'s fault. Call join_game once more.'); }
      clock.since = clock.seen = Date.now(); size = null; tries = 0; return [{ type: 'text', text: again ? 'This PC had closed the game, so it starts from the beginning again. That is not the game\'s fault.' : 'You are in the game.' }, ...await see()];
    } },
    { name: 'look', description: 'Look at the screen.', schema: { closely: z.boolean().default(false).describe('true: a larger picture, only for text this person really tries to read') }, run: async ({ closely }) => { inGame(); return see(closely); } },
    { name: 'wait', description: 'Let the game go on without doing anything, then see the screen.', schema: { seconds: z.number().min(1).max(60) }, run: async ({ seconds }) => { inGame(); await rest(seconds * 1000); return see(); } },
    { name: 'press_keys', description: 'Press keys one after another, then see the screen.', schema: { keys: z.array(z.object({ key: KEY.optional(), with: z.array(KEY).max(2).optional().describe('Held down at the same time'), seconds: z.number().min(0.1).max(8).optional().describe('Hold it that long, such as for walking'), type: z.string().max(200).optional().describe('Types this text instead. Click the text box first') })).min(1).max(8) }, run: async ({ keys }) => {
      inGame(); const all: object[][] = []; for (const k of keys) {
        const actions: object[] = []; all.push(actions);
        if (!k.key === !k.type) throw new Error('Each needs either key or type.'); if (k.type) { actions.push({ action: 'textInput', text: k.type }); continue; }
        const held = [...(k.with ?? []), ...(k.seconds ? [k.key] : [])]; for (const x of held) actions.push({ action: 'keyDown', key_code: x }); if (k.seconds) actions.push({ action: 'wait', wait_time_ms: Math.round(k.seconds * 1000) }); else actions.push({ action: 'keyPress', key_code: k.key }); for (const x of held.reverse()) actions.push({ action: 'keyUp', key_code: x });
      }
      await send('studio_keys', all); await rest(600); return see();
    } },
    { name: 'point', description: 'Move and click the mouse, or tap with a finger, at spots in the last picture, one after another. Then see the screen.', schema: { steps: z.array(z.object({ do: z.enum(['click', 'right_click', 'move', 'hold', 'let_go', 'scroll_up', 'scroll_down']).describe('hold and let_go with a move between them drag something'), x: z.number(), y: z.number() })).min(1).max(8) }, run: async ({ steps }) => {
      inGame(); const WHAT: Record<string, object> = { click: { action: 'mouseButtonClick', mouse_button: 'left' }, right_click: { action: 'mouseButtonClick', mouse_button: 'right' }, move: { action: 'moveTo' }, hold: { action: 'mouseButtonDown', mouse_button: 'left' }, let_go: { action: 'mouseButtonUp', mouse_button: 'left' }, scroll_up: { action: 'scrollUp' }, scroll_down: { action: 'scrollDown' } }, all: object[][] = [];
      for (const s of steps) { const actions: object[] = []; all.push(actions); const at = await spot(s.x, s.y); if (s.do !== 'move') actions.push({ action: 'moveTo', ...at }, { action: 'wait', wait_time_ms: 120 }); actions.push({ ...WHAT[s.do], ...at }, { action: 'wait', wait_time_ms: 150 }); }
      await send('studio_mouse', all); await rest(600); return see();
    } },
    { name: 'write_diary', description: 'Write in the diary, in the words of this person.', schema: { text: z.string().min(1).max(1500), mood: z.number().int().min(1).max(5).describe('1: would leave now. 2: annoyed or bored. 3: it is okay. 4: having fun. 5: loves it') }, run: ({ text, mood }) => { d.write(`Minute ${Math.floor(minutes())}, ${MOODS[mood - 1]}: ${text.trim()}`); return minutes() >= d.play.minutes ? (over()[0] as { text: string }).text : 'Written.'; } },
    { name: 'leave_game', description: 'Stop playing, when this person would stop or when you are told that the time is over.', schema: { why: z.string().min(1).max(600).describe('In the words of this person'), again: z.enum(['yes', 'maybe', 'no']).describe('Would they play it again tomorrow?') }, run: async ({ why, again }) => {
      if (!d.written()) throw new Error('Your diary is still empty. Write down how it was first.'); const m = Math.floor(minutes()); pause(); d.write(`Minute ${m}, left the game: ${why.trim()} Would play again: ${again}.`); await d.left(why.trim(), m); return 'You left the game. End your turn now with one short sentence.'; } },
  ];
}
