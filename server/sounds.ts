// Sounds made from code. An agent describes one in a file, as layers of simple waves and noise, in up to four versions; the app always turns the same file into the same sound.
// The owner listens and picks a version in Review. Only the owner puts an approved one on Roblox; its id then goes into the game's files.
import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as z from 'zod';
import { returned } from './mapchange.ts';
import type { AppTool } from './runner.ts';
import { tick } from './synth.ts';

export const SOUNDS = 'Assets/Sounds', SOUND_IDS = `${SOUNDS}/ids.json`;
export const isSound = (path: string) => path.startsWith(`${SOUNDS}/`) && !path.slice(SOUNDS.length + 1).includes('/') && /\.luau$/i.test(path);
/** One number, or points of a time in seconds and a value. */
export type Curve = number | [number, number][];
export interface Filter { kind: 'low' | 'high' | 'band'; pitch: Curve; q: number }
export interface Layer {
  wave: (typeof WAVES)[number]; at: number; /** null: as long as the loop. */ length: number | null; pitch: Curve; volume: Curve; attack: number; release: number; decay: number; harmonics: number[]; filter: Filter[]; drive: number;
  fm?: { ratio: number; depth: number; decay: number }; vibrato?: { rate: number; depth: number }; tremolo?: { rate: number; depth: number }; echo?: { time: number; again: number; mix: number }; every?: { seconds: number; times: number; fade: number; pitch: number };
  cylinders: number; uneven: number; rough: number;
}
export interface Take { /** What is different about it, for the owner. */ about: string; volume: number; layers: Layer[]; room?: { size: number; mix: number } }
export interface Sound { name: string; about: string; loop: boolean; /** Only of a loop; anything else ends by itself. */ seconds: number; takes: Take[] }
/** What can be made into a file: one version of a sound. */
export interface Recipe { loop: boolean; seconds: number; take: Take }
/** What the app measured, since agents cannot hear. */
export interface Heard { seconds: number; /** The shape of it, 0 to 1. */ bars: number[]; loud: number; bright: number; pitch: number; low: number; high: number; starts: number[]; loudest: number }

export const WAVES = ['sine', 'triangle', 'square', 'saw', 'noise', 'pink', 'brown', 'engine'] as const;
const MOST = 30, LAYERS = 24, TAKES = 4, WORK = 240, MADE = 1; // MADE goes up when the same file would sound different
const HISS = ['noise', 'pink', 'brown'];

/** Reads what a file returned. Every mistake is named, with where it is. */
export function readSound(file: string, v: any): Omit<Sound, 'name'> {
  const bad = (why: string): never => { throw new Error(`${file}: ${why}`); }, isList = (x: any): x is any[] => Array.isArray(x), empty = (x: any) => isList(x) && !x.length;
  const known = (x: any, where: string, names: string[]) => { if (!x || typeof x !== 'object' || (isList(x) && x.length)) bad(`${where} is a table with ${names.join(', ')}`); const no = Object.keys(x).find((k) => !names.includes(k)); if (no) bad(`${where} does not know "${no}"; there are ${names.join(', ')}`); };
  const num = (x: any, where: string, min: number, max: number, start?: number): number => { if (x === undefined && start !== undefined) return start; if (typeof x !== 'number' || !Number.isFinite(x) || x < min || x > max) bad(`${where} is a number from ${min} to ${max}`); return x; };
  const curve = (x: any, where: string, min: number, max: number, start?: number): Curve => {
    if (!isList(x)) return num(x, where, min, max, start); if (x.length < 2 || x.length > 200) bad(`${where} is one number, or 2 to 200 points like { { 0, 800 }, { 0.2, 300 } }, each a time in seconds and a value`);
    return x.map((p: any, i: number) => { if (!isList(p) || p.length !== 2) bad(`${where}: point ${i + 1} is { seconds, value }`); num(p[0], `${where}: the time of point ${i + 1}`, 0, MOST); num(p[1], `${where}: the value of point ${i + 1}`, min, max); if (i && p[0] <= x[i - 1][0]) bad(`${where}: point ${i + 1} comes at or before the one before it`); return [p[0], p[1]] as [number, number]; });
  };
  known(v, 'What it returns', ['about', 'loop', 'seconds', 'versions']); if (typeof v.about !== 'string' || !v.about.trim()) bad('"about" is one plain sentence for the owner'); if (v.loop !== undefined && typeof v.loop !== 'boolean') bad('"loop" is true or false');
  const loop = v.loop === true, seconds = loop ? num(v.seconds, '"seconds", how long a loop is,', 0.2, MOST) : 0; if (!loop && v.seconds !== undefined) bad('"seconds" is only for loops; anything else ends when its last layer does');
  if (!isList(v.versions) || !v.versions.length || v.versions.length > TAKES) bad(`"versions" is a list of 1 to ${TAKES}`);
  const takes = v.versions.map((t: any, n: number): Take => {
    const at = `version ${n + 1}`; known(t, at, ['about', 'volume', 'layers', 'room']); if (typeof t.about !== 'string' || !t.about.trim()) bad(`${at}: "about" says in a few words what is different about it`);
    if (!isList(t.layers) || !t.layers.length || t.layers.length > LAYERS) bad(`${at}: "layers" is a list of 1 to ${LAYERS}`); let work = 0;
    const layers = t.layers.map((l: any, i: number): Layer => {
      const w = `${at}, layer ${i + 1}`; known(l, w, ['wave', 'at', 'length', 'pitch', 'volume', 'attack', 'release', 'decay', 'harmonics', 'filter', 'drive', 'fm', 'vibrato', 'tremolo', 'echo', 'every', 'rpm', 'cylinders', 'uneven', 'rough']);
      const wave = l.wave ?? 'sine'; if (!WAVES.includes(wave)) bad(`${w}: "wave" is one of ${WAVES.join(', ')}`); const engine = wave === 'engine', hiss = HISS.includes(wave), whole = loop && l.length === undefined;
      if (whole && l.at) bad(`${w}: give a "length", or leave "at" out so that it lasts the whole loop`); if (whole && (l.decay !== undefined || l.echo || l.every)) bad(`${w}: decay, echo and every need a "length"; without one it lasts the whole loop`);
      if (engine ? l.pitch !== undefined : l.rpm !== undefined || l.cylinders !== undefined || l.uneven !== undefined || l.rough !== undefined) bad(`${w}: ${engine ? 'an engine has "rpm" instead of "pitch"' : 'rpm, cylinders, uneven and rough are only for the wave "engine"'}`); if (hiss && (l.pitch !== undefined || l.vibrato || l.fm || l.harmonics)) bad(`${w}: noise has no pitch; give it a "filter" instead`);
      if (l.harmonics !== undefined && (wave !== 'sine' || !isList(l.harmonics) || !l.harmonics.length || l.harmonics.length > 32)) bad(`${w}: "harmonics" is a list of 1 to 32 volumes, for the wave "sine"`); if (l.fm && wave !== 'sine') bad(`${w}: "fm" is only for the wave "sine"`);
      const length = whole ? null : num(l.length, `${w}: "length" in seconds`, 0.002, MOST), start = num(l.at, `${w}: "at"`, 0, MOST, 0); if (loop && start >= seconds) bad(`${w}: starts after the end of the loop`); if (loop && length && length > seconds) bad(`${w}: is longer than the loop`);
      const list = l.filter === undefined || empty(l.filter) ? [] : isList(l.filter) ? l.filter : [l.filter]; if (list.length > 3) bad(`${w}: at most 3 filters`);
      const out: Layer = {
        wave, at: start, length, pitch: engine ? curve(l.rpm, `${w}: "rpm"`, 100, 20_000) : hiss ? 0 : curve(l.pitch, `${w}: "pitch" in Hz`, 10, 18_000), volume: curve(l.volume, `${w}: "volume"`, 0, 1, 1), attack: num(l.attack, `${w}: "attack"`, 0, MOST, 0.002), release: num(l.release, `${w}: "release"`, 0, MOST, 0.01), decay: num(l.decay, `${w}: "decay"`, 0, MOST, 0),
        harmonics: (l.harmonics ?? []).map((x: any, k: number) => num(x, `${w}: volume ${k + 1} of "harmonics"`, 0, 1)), drive: num(l.drive, `${w}: "drive"`, 0, 20, 0), cylinders: num(l.cylinders, `${w}: "cylinders"`, 1, 16, 4), uneven: num(l.uneven, `${w}: "uneven"`, 0, 1, 0.15), rough: num(l.rough, `${w}: "rough"`, 0, 1, 0.2),
        filter: list.map((f: any) => { known(f, `${w}: "filter"`, ['kind', 'pitch', 'q']); if (!['low', 'high', 'band'].includes(f.kind)) bad(`${w}: the kind of a filter is low, high or band: what it lets through`); return { kind: f.kind, pitch: curve(f.pitch, `${w}: "pitch" of the filter`, 10, 20_000), q: num(f.q, `${w}: "q" of the filter`, 0.3, 40, 0.7) }; }),
      };
      if (!Number.isInteger(out.cylinders)) bad(`${w}: "cylinders" is a whole number`);
      if (l.fm) { known(l.fm, `${w}: "fm"`, ['ratio', 'depth', 'decay']); out.fm = { ratio: num(l.fm.ratio, `${w}: "ratio" of fm`, 0.01, 30), depth: num(l.fm.depth, `${w}: "depth" of fm`, 0, 30), decay: num(l.fm.decay, `${w}: "decay" of fm`, 0, MOST, 0) }; }
      for (const k of ['vibrato', 'tremolo'] as const) if (l[k]) { known(l[k], `${w}: "${k}"`, ['rate', 'depth']); out[k] = { rate: num(l[k].rate, `${w}: "rate" of ${k}`, 0.05, 200), depth: num(l[k].depth, `${w}: "depth" of ${k}`, 0, k === 'vibrato' ? 24 : 1) }; }
      if (l.echo) { known(l.echo, `${w}: "echo"`, ['time', 'again', 'mix']); out.echo = { time: num(l.echo.time, `${w}: "time" of the echo`, 0.005, 2), again: num(l.echo.again, `${w}: "again" of the echo`, 0, 0.9, 0.3), mix: num(l.echo.mix, `${w}: "mix" of the echo`, 0, 1, 0.3) }; }
      if (l.every) { known(l.every, `${w}: "every"`, ['seconds', 'times', 'fade', 'pitch']); out.every = { seconds: num(l.every.seconds, `${w}: "seconds" of every`, 0.005, MOST), times: num(l.every.times, `${w}: "times" of every`, 2, 200), fade: num(l.every.fade, `${w}: "fade" of every`, 0, 1, 1), pitch: num(l.every.pitch, `${w}: "pitch" of every`, 0.25, 4, 1) }; if (!Number.isInteger(out.every.times)) bad(`${w}: "times" of every is a whole number`); }
      if (whole) for (const [c, what] of [[out.pitch, engine ? 'rpm' : 'pitch'], [out.volume, 'volume'], ...out.filter.map((f) => [f.pitch, 'pitch of the filter'])] as [Curve, string][]) if (typeof c !== 'number' && Math.abs(c[0][1] - c.at(-1)![1]) > 1e-3 * Math.abs(c[0][1]) + 1e-9) bad(`${w}: it lasts the whole loop, so its ${what} has to end where it starts; now it would jump`);
      const end = start + (out.every ? out.every.seconds * (out.every.times - 1) : 0) + (length ?? 0); if (end > MOST) bad(`${w}: ends after ${MOST} seconds, the longest a sound can be`); work += (length ?? seconds) * (out.every?.times ?? 1); return out;
    });
    if (work > WORK) bad(`${at}: is too much at once; use fewer repeats or shorter layers`); if (t.room) known(t.room, `${at}: "room"`, ['size', 'mix']);
    return { about: t.about.trim().slice(0, 120), volume: num(t.volume, `${at}: "volume"`, 0.05, 1, 1), layers, ...(t.room && { room: { size: num(t.room.size, `${at}: "size" of the room`, 0, 1, 0.4), mix: num(t.room.mix, `${at}: "mix" of the room`, 0, 1, 0.2) } }) };
  });
  return { about: v.about.trim().slice(0, 300), loop, seconds, takes };
}
const read = new Map<string, Omit<Sound, 'name'>>(), saysLoop = (dir: string, name: string, at: string) => /\bloop\s*=\s*true\b/.test(readFileSync(join(dir, at, `${name}.luau`), 'utf8'));
export const soundFiles = (dir: string, folder = SOUNDS) => { const at = join(dir, folder); return existsSync(at) ? readdirSync(at, { withFileTypes: true }).filter((x) => x.isFile() && /\.luau$/i.test(x.name)).map((x) => x.name.replace(/\.luau$/i, '')).sort() : []; };
/** Those of a trailer are in a folder of their own, because they are not for the game. */
export async function sounds(dir: string, only?: string[], at = SOUNDS): Promise<Sound[]> {
  const names = soundFiles(dir, at).filter((n) => !only || only.includes(n)), out: Sound[] = []; if (names.length > 300) throw new Error(`${at} has more than 300 sounds`);
  for (const name of names) {
    const path = `${at}/${name}.luau`; if (!/^[A-Za-z][A-Za-z0-9_]{0,49}$/.test(name)) throw new Error(`${path}: name it like DoorChime.luau, with only letters, numbers and _`);
    const { id, value } = await returned(dir, path, read); if (!read.has(id)) { const s = readSound(path, value); if (saysLoop(dir, name, at) !== s.loop) throw new Error(`${path}: ${s.loop ? 'write "loop = true" just like that at the top of what it returns' : '"loop = true" may only be in the file when it is a loop'}, because the app reads it there for the Sound in the game`); if (read.size > 400) read.clear(); read.set(id, s); } out.push({ ...read.get(id)!, name });
  }
  return out;
}
export const recipe = (s: Pick<Sound, 'loop' | 'seconds' | 'takes'>, version: number): Recipe => ({ loop: s.loop, seconds: s.seconds, take: s.takes[Math.min(version, s.takes.length) - 1] });
/** Stands for how it sounds, not for what is said about it. */
export const keyOf = ({ loop, seconds, take: { about: _, ...take } }: Recipe) => createHash('sha1').update(JSON.stringify([MADE, loop, seconds, take])).digest('hex').slice(0, 16);

/** What the owner picked, and which version is on Roblox under which id. `of` is the key of the one that was sent. */
export interface Picked { version: number; asset?: string; of?: string }
export function soundIds(dir: string): Record<string, Picked> {
  try { const v = JSON.parse(readFileSync(join(dir, SOUND_IDS), 'utf8')); return Object.fromEntries(Object.entries<any>(v).filter(([n, x]) => /^\w{1,50}$/.test(n) && Number.isInteger(x?.version) && x.version > 0).map(([n, x]) => [n, { version: x.version, ...(/^\d{4,20}$/.test(x.asset) && typeof x.of === 'string' ? { asset: x.asset, of: x.of } : {}) }])); } catch { return {}; }
}
/** Adds ReplicatedStorage.MadeSounds to a project. One that is not on Roblox yet is there without an id, so it is silent. */
export function withSounds(project: any, dir: string) {
  const names = soundFiles(dir); if (!names.length) return project; const ids = soundIds(dir), at = (project.tree.ReplicatedStorage ??= {}), folder = (at.MadeSounds ??= { $className: 'Folder' });
  for (const n of names) folder[n] ??= { $className: 'Sound', $properties: { Looped: saysLoop(dir, n, SOUNDS), ...(ids[n]?.asset ? { SoundId: `rbxassetid://${ids[n].asset}` } : {}) } }; return project;
}

const making = new Map<string, Promise<Heard>>(), line: (() => void)[] = []; let tidied = false, busy = 0; const AT_ONCE = 3;
/** Works in a program of its own, since it takes seconds and the app would answer nobody in that time. */
async function work<T>(job: object): Promise<T> {
  if (busy >= AT_ONCE) await new Promise<void>((go) => line.push(go)); else busy++; // whoever is done hands its place on
  return new Promise<T>((ok, no) => {
    const c = fork(fileURLToPath(new URL('./sound-worker.ts', import.meta.url)), [], { env: { ELECTRON_RUN_AS_NODE: '1', ...(process.env.SystemRoot && { SystemRoot: process.env.SystemRoot }) }, stdio: ['ignore', 'ignore', 'ignore', 'ipc'], execArgv: [], windowsHide: true } as any), late = setTimeout(() => { c.kill(); no(new Error('Making the sound took too long')); }, 90_000);
    c.once('message', (m: any) => { clearTimeout(late); c.kill(); if (m.error) no(new Error(m.error)); else ok(m); }); c.once('error', no); c.once('exit', () => { clearTimeout(late); no(new Error('The sound could not be made')); }); c.send(job);
  }).finally(() => { const next = line.shift(); if (next) next(); else busy--; });
}
/** Makes the file of one version, unless it is there already. It can always be made again, so old ones are thrown away. */
export function make(folder: string, r: Recipe): Promise<Heard & { file: string; key: string }> {
  const key = keyOf(r), file = join(folder, `${key}.wav`), info = join(folder, `${key}.json`); mkdirSync(folder, { recursive: true });
  if (!tidied) { tidied = true; for (const f of readdirSync(folder)) if (/^[0-9a-f]{16}\.(wav|json)$/.test(f) && Date.now() - (statSync(join(folder, f), { throwIfNoEntry: false })?.mtimeMs ?? 0) > 30 * 864e5) rmSync(join(folder, f), { force: true }); }
  let p = making.get(key); if (!p) { p = (async () => { if (existsSync(file) && existsSync(info)) try { return JSON.parse(readFileSync(info, 'utf8')) as Heard; } catch { /* half written: made again */ } return (await work<{ heard: Heard }>({ recipe: r, file, info })).heard; })().finally(() => making.delete(key)); making.set(key, p); }
  return p.then((h) => ({ ...h, file, key }));
}
/** All versions in one picture: the shape of each, and below it which pitches it has over time. */
export const draw = async (files: string[]) => Buffer.from((await work<{ png: string }>({ files })).png, 'base64');

const hz = (n: number) => n >= 1000 ? `${Math.round(n / 100) / 10} kHz` : `${Math.round(n)} Hz`, sec = (n: number) => `${Math.round(n * 100) / 100} s`;
/** For the owner. */
export const saysOf = (s: Pick<Sound, 'loop' | 'takes'>, seconds: number) => `${Math.round(seconds * 10) / 10 || 0.1} seconds${s.loop ? ', over and over' : ''}`;
/** For the agent. */
export function told(h: Heard, loop: boolean): string {
  const odd: string[] = []; if (!loop && h.starts.length && h.starts[0] > 0.05) odd.push(`it starts with ${sec(h.starts[0])} of silence, so it will feel late`); if (h.loud < -26) odd.push('it is quiet next to its loudest moment: small speakers may lose most of it'); if (h.low > 0.85) odd.push('nearly all of it is below 200 Hz, which phones and laptops cannot play: add something higher'); if (h.high > 0.75) odd.push('nearly all of it is above 4 kHz, which is sharp on the ears'); if (!loop && h.seconds > 4) odd.push('it is long for an effect');
  return `${sec(h.seconds)}, average loudness ${Math.round(h.loud)} dB, strongest pitch ${hz(h.pitch)}, brightness ${hz(h.bright)}, ${Math.round(h.low * 100)}% below 200 Hz, ${Math.round(h.high * 100)}% above 4 kHz, loudest at ${sec(h.loudest)}, ${h.starts.length ? `sounds begin at ${h.starts.slice(0, 12).map(sec).join(', ')}${h.starts.length > 12 ? ` and ${h.starts.length - 12} more` : ''}` : 'no clear beginnings'}.${odd.length ? ` Check: ${odd.join('; ')}.` : ''}`;
}

/** What a version in Review brings, as it was handed in. picked: the owner's choice. */
export interface HandedSound { name: string; about: string; loop: boolean; seconds: number; takes: Take[]; picked?: number }
export interface HeardSound { name: string; about: string; loop: boolean; picked: number | null; takes: { about: string; key: string; seconds: number; bars: number[]; says: string }[] }

/** For the agent that makes sounds. */
export const soundTool = (dir: string, folder: string, at = SOUNDS): AppTool => ({
  name: 'make_sound', description: `Make a sound from code, free of charge and without Studio. Without a name: explains how to write the file. With the name of a file in ${at}: makes every version of it and gives a picture and measurements of each, since you cannot hear them.`, schema: { name: z.string().max(60).default('').describe('Its file name without .luau, or nothing for the explanation') },
  run: async ({ name }) => {
    name = String(name).replace(/\.luau$/i, ''); if (!name) return at === SOUNDS ? HOW : HOW.slice(0, HOW.indexOf('\n\nIn the game:')).replaceAll(SOUNDS, at); const there = soundFiles(dir, at); if (!there.includes(name)) throw new Error(`There is no ${at}/${name}.luau${there.length ? `; there are ${there.join(', ')}` : ''}.`);
    const [s] = await sounds(dir, [name], at), made = await Promise.all(s.takes.map((_, i) => make(folder, recipe(s, i + 1)))), png = await draw(made.map((m) => m.file)), same = made.findIndex((m, i) => made.findIndex((x) => x.key === m.key) < i);
    return [{ type: 'text', text: `${name}: ${s.about}${s.loop ? ' A loop.' : ''}\n${made.map((m, i) => `${i + 1}. ${s.takes[i].about}: ${told(m, s.loop)}`).join('\n')}${same >= 0 ? `\nVersion ${same + 1} sounds exactly like an earlier one: change it or take it out.` : ''}${made.length < 2 ? '\nThe owner picks by ear, so give a second version that differs.' : ''}\nIn the picture, from the top, each version has its shape and below it its pitches over time, 50 Hz at the bottom to 16 kHz at the top; the dotted lines are 200 Hz, 1 kHz and 5 kHz. Upright lines are ${made.map((m) => `${tick(m.seconds)} s`).join(', ')} apart.` }, { type: 'image', data: png.toString('base64'), mime: 'image/png' }];
  },
});

export const SOUNDING = `\n- Sounds: you can make simple ones from code, such as clicks, chimes, alerts, a cash register, beeps, hums, wind, whooshes or an engine note, as files in ${SOUNDS}. Call make_sound without a name first: it explains how. The owner listens to them in Review and picks a version. For real recordings, such as voices, animals, music or a crash, this is the wrong way.`;
export const HOW = `A sound is a file ${SOUNDS}/DoorChime.luau, a Luau program that runs outside Roblox and returns:
{ about = "one plain sentence for the owner", loop = false, versions = {
  { about = "soft", room = { size = 0.3, mix = 0.15 }, layers = {
    { wave = "sine", pitch = 880, length = 0.9, decay = 0.8, harmonics = { 1, 0.4, 0.15 }, volume = 0.8 },
    { wave = "sine", at = 0.18, pitch = 660, length = 1.2, decay = 1.1, harmonics = { 1, 0.4, 0.15 } },
    { wave = "noise", length = 0.02, decay = 0.02, filter = { kind = "high", pitch = 3000 }, volume = 0.2 },
  } }, { about = "brighter, like a real bell", layers = { ... } } } }
Give 2 to 4 versions that really differ, the one you would take first. The owner picks one by ear.

Layers play together. Each has wave: ${WAVES.join(', ')}, and:
- at, length: seconds. For a loop, a layer without length lasts the whole loop and joins without a gap; what has a length and runs over the end goes on at the beginning.
- pitch in Hz, volume 0 to 1. Both can move: { { 0, 900 }, { 0.12, 300 } } are points of seconds and value.
- attack, release: seconds to fade in and out. decay: seconds until it has died away, for anything that is struck or plucked.
- harmonics: volumes of the 1st, 2nd, 3rd overtone and so on, for sine. fm = { ratio = 3.5, depth = 4, decay = 0.3 }: metal and bells, for sine.
- filter = { kind = "low", pitch = 1200, q = 0.7 }, or a list of up to 3. kind says what gets through: low, high or band; q above 5 rings. Its pitch can move, too. Noise becomes wind, steam, a whoosh or a scrape only through this.
- vibrato = { rate = 6, depth = 0.3 } in semitones, tremolo = { rate = 20, depth = 0.5 }, drive = 0 to 20 for grit, echo = { time = 0.12, again = 0.3, mix = 0.3 }.
- every = { seconds = 0.1, times = 3, fade = 0.8, pitch = 1.2 }: repeats the layer, each time quieter and higher.
- wave "engine": rpm instead of pitch, cylinders, uneven 0 to 1 (how much the cylinders differ: a lumpy idle), rough 0 to 1. Put a low filter on it, and one or two band filters on a second copy for the exhaust.
A loop also needs seconds = 2, its length. A version can have volume and room. The app brings each version to the same full loudness, so layer volumes only count against each other. At most ${MOST} seconds, one speaker.

What makes it sound good: nearly every real sound has a short bright beginning, a body and a tail, so use a layer for each. Let pitch and filter move a little. Few layers that differ beat many alike. Small speakers play nothing below 200 Hz, so give deep sounds something above it.

You cannot hear it. Call make_sound with the name: you get a picture and measurements for each version. Compare them with what the real thing would have, and say honestly in your summary that nobody has listened yet.

In the game: ReplicatedStorage.MadeSounds.<Name> is a Sound; clone it to where it should be heard and set Volume and RollOff in code. It has an id only after the owner put it on Roblox with a click on the Roblox page. Until then SoundId is "" and it is silent, also in your test copy: check there that the script reaches Play, never wait for it to load or end, and let the game go on without it. Say that in the summary. Never touch ids.json.`;
