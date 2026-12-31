// Short videos of an agent's work: Studio records what the player sees while the agent's steps are played, in one go.
import { copyFileSync, existsSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import type { Content } from './filetools.ts';

type Use = (name: string, args: object, ms?: number) => Promise<Content[]>;
/** One thing that happens while recording. Exactly one of wait, walk, walk_to, key, click and run. */
export interface Step { wait?: number; walk?: number[]; walk_to?: string; key?: string; hold?: number; click?: string; run?: string; side?: 'Client' | 'Server' }
export const MAX_SECONDS = 20, MAX_VIDEOS = 3; const MAX_BYTES = 90e6;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)), text = (c: Content[]) => c.map((x) => x.type === 'text' ? x.text : '').join('\n');
const KINDS = ['wait', 'walk', 'walk_to', 'key', 'click', 'run'] as const;
/** Where Studio leaves what it recorded for its tools. */
const kept = () => join(process.env.LOCALAPPDATA ?? '', 'Roblox', 'tmp-capture-storage');

export function checkSteps(steps: Step[]) {
  let planned = 0;
  for (const [i, s] of steps.entries()) {
    const has = KINDS.filter((k) => s[k] !== undefined); if (has.length !== 1) throw new Error(`Step ${i + 1} needs exactly one of: ${KINDS.join(', ')}.`);
    planned += s.wait ?? (s.key ? s.hold ?? 0 : 0);
  }
  if (planned > MAX_SECONDS) throw new Error(`That would take ${Math.round(planned)} seconds. Videos are at most ${MAX_SECONDS}; show the best moment.`);
}
const play = (s: Step, left: number): [string, object] => s.walk || s.walk_to ? ['character_navigation', { datamodel_type: 'Client', ...(s.walk_to ? { instance_path: s.walk_to } : { x: s.walk![0], y: s.walk![1], z: s.walk![2] }) }]
  : s.key ? ['user_keyboard_input', { datamodel_type: 'Client', actions: s.hold ? [{ action: 'keyDown', key_code: s.key }, { action: 'wait', wait_time_ms: Math.min(s.hold * 1000, left, 10_000) }, { action: 'keyUp', key_code: s.key }] : [{ action: 'keyPress', key_code: s.key }] }]
  : s.click ? ['user_mouse_input', { datamodel_type: 'Client', actions: [{ action: 'moveTo', instance_path: s.click }, { action: 'wait', wait_time_ms: 200 }, { action: 'mouseButtonClick', mouse_button: 'left', instance_path: s.click }] }]
  : ['execute_luau', { datamodel_type: s.side ?? 'Client', code: s.run, timeout: MAX_SECONDS }];
const CAMERA = (from: number[], at: number[]) => `local c = workspace.CurrentCamera c.CameraType = Enum.CameraType.Scriptable c.CFrame = CFrame.lookAt(Vector3.new(${from.map(Number).join(', ')}), Vector3.new(${at.map(Number).join(', ')})) return "ok"`;

export interface Recorded { /** Name in the folder given. */ file: string; seconds: number; stills: (Content & { type: 'image' })[]; /** Steps that went wrong or came too late. */ notes: string[]; /** Seconds before the camera began to move, when it is moved. */ lead: number }
/** Records while the steps are played, and moves the video into a folder of ours. */
export async function record(use: Use, steps: Step[], to: { dir: string; name: string }, view?: { from: number[]; at: number[] }, film?: { start: string; go: string; end: string }): Promise<Recorded> {
  checkSteps(steps); const stills: Recorded['stills'] = [], notes: string[] = [], client = (code: string) => use('execute_luau', { datamodel_type: 'Client', code, timeout: 10 }, 20_000);
  const still = async () => { if (stills.length >= 5) return; const im = (await use('screen_capture', { capture_id: `video_${Date.now()}`, datamodel_type: 'Client' }, 15_000).catch(() => [])).find((x) => x.type === 'image'); if (im?.type === 'image') stills.push(im); };
  if (view) await client(CAMERA(view.from, view.at));
  if (film) { const ready = text(await client(film.start)); if (!/\bok\b/.test(ready)) throw new Error(ready.slice(0, 300) || 'The camera could not be set up.'); }
  let said = '', seconds = 0, lead = 0;
  try {
    await use('video_capture', { datamodel_type: 'Client', is_start: true }, 20_000); const t0 = Date.now(); if (film) { await client(film.go).catch(() => { notes.push('The camera did not start to move.'); }); lead = (Date.now() - t0) / 1000; } const left = () => MAX_SECONDS * 1000 - (Date.now() - t0);
    try {
      for (const [i, s] of steps.entries()) {
        if (left() < 500) { notes.push(`The video was full before step ${i + 1}, so it ends there.`); break; }
        if (s.wait !== undefined) { const half = Math.min(s.wait * 1000, left()) / 2; await wait(half); if (s.wait >= 2) await still(); await wait(Math.min(half, Math.max(0, left()))); }
        else { const [name, args] = play(s, left()); let late: NodeJS.Timeout | undefined;
          await Promise.race([use(name, args, 60_000).catch((e: Error) => { notes.push(`Step ${i + 1} failed: ${e.message.slice(0, 200)}`); }), new Promise<void>((r) => { late = setTimeout(() => { notes.push(`Step ${i + 1} was still going when the video was full.`); r(); }, Math.max(0, left())); })]); clearTimeout(late); }
        await still();
      }
    } finally { seconds = Math.round((Date.now() - t0) / 100) / 10; said = text(await use('video_capture', { datamodel_type: 'Client', is_start: false }, 60_000)); }
  } finally { if (view || film) await client(film?.end ?? 'workspace.CurrentCamera.CameraType = Enum.CameraType.Custom return "ok"').catch(() => {}); }
  let video = ''; try { const r = JSON.parse(said.slice(said.indexOf('{'), said.lastIndexOf('}') + 1)); video = r.artifacts?.video ?? ''; } catch { /* said below */ }
  // Only a file that Studio itself just recorded is moved.
  const from = resolve(video || '.'); if (!video || !from.toLowerCase().startsWith(kept().toLowerCase() + sep) || !/\.mp4$/i.test(from) || !existsSync(from)) throw new Error(`Studio did not hand over a video: ${said.slice(0, 200) || 'no answer'}`);
  try { if (statSync(from).size > MAX_BYTES) throw new Error('The video got too large. Make it shorter.'); mkdirSync(to.dir, { recursive: true }); copyFileSync(from, join(to.dir, to.name)); }
  finally { if (/^[0-9a-f-]{36}$/i.test(basename(dirname(from)))) rmSync(dirname(from), { recursive: true, force: true }); }
  return { file: to.name, seconds, stills, notes, lead };
}
