import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { loadConfig } from '../server/config.ts';
import { openDb } from '../server/db.ts';
import { studioDesk } from '../server/desk.ts';
import { Engine } from '../server/engine.ts';
import { filming, type Joining, lay, type Shot } from '../server/film.ts';
import type { Content } from '../server/filetools.ts';
import { findRojo } from '../server/rojo.ts';
import type { Runner, RunResult } from '../server/runner.ts';
// @ts-expect-error plain JavaScript of the desktop app
import { mux } from '../desktop/mp4.mjs';

const root = mkdtempSync(join(tmpdir(), 'rgm-film-')), was = process.env.LOCALAPPDATA; after(() => { process.env.LOCALAPPDATA = was; rmSync(root, { recursive: true, force: true, maxRetries: 5 }); });
const say = (v: unknown): Content[] => [{ type: 'text', text: typeof v === 'string' ? v : JSON.stringify(v) }];

test('a cut has to fit what was filmed and what Roblox takes', () => {
  const filmed: Shot[] = [{ name: 'Truck', file: 'a.mp4', seconds: 8.1, lead: 0.1 }, { name: 'Shop', file: 'b.mp4', seconds: 5, lead: 0 }], shot = (shot: string, from: number, seconds: number, fade = false) => ({ shot, from, seconds, fade, caption: '' }), cut = (shots: any[], x = {}) => ({ shots, sounds: [], logo: '', logo_seconds: 2, ...x });
  const l = lay(cut([shot('Truck', 1, 4), shot('Shop', 0, 3, true), shot('Truck', 5, 3)]), filmed); assert.equal(Math.round(l.seconds * 10) / 10, 9.6); assert.deepEqual(l.starts.map((x) => Math.round(x * 10) / 10), [0, 3.6, 6.6]); assert.equal(l.clips[0].start, 1.1, 'without the moment before the camera moved');
  assert.throws(() => lay(cut([shot('Boat', 0, 3)]), filmed), /no shot "Boat"\. You filmed: Truck, Shop/); assert.throws(() => lay(cut([shot('Shop', 3, 3)]), filmed), /5 seconds long, so 3 seconds from 3 on do not fit/);
  assert.throws(() => lay(cut([shot('Shop', 0, 3)]), filmed), /5 to 30/); assert.throws(() => lay(cut(Array.from({ length: 8 }, () => shot('Shop', 0, 4))), filmed), /32 seconds/);
  assert.throws(() => lay(cut([shot('Shop', 0, 5)], { logo: 'x.png', logo_seconds: 3 }), filmed), /cover half/); assert.throws(() => lay(cut([shot('Shop', 0, 5)], { sounds: [{ sound: 'Bell', at: 6, volume: 1 }] }), filmed), /after the trailer has ended/);
});
test('the camera gets its points in order, stays with a thing, and is given back', () => {
  const f = filming({ keys: [{ at: 0, from: [1, 2, 3], look: [0, 0, 0] }, { at: 2, from: [4, 5, 6], look: [0, 1, 0], fov: 40 }], follow: 'game.Workspace.My "Car"', hide: true });
  assert.match(f.start, /\{ 0, Vector3\.new\(1, 2, 3\), Vector3\.new\(0, 0, 0\), 60 \}, \{ 2, Vector3\.new\(4, 5, 6\), Vector3\.new\(0, 1, 0\), 40 \}/); assert.match(f.start, /\{ "Workspace", "My \\"Car\\"" \} :: any, true, false/); assert.ok(!/__[A-Z]+__/.test(f.start)); assert.match(f.end, /Unbind/); assert.match(filming({ keys: [{ at: 0, from: [0, 0, 0], look: [0, 0, 1] }], still: true }).start, /nil :: any, false, true/);
  assert.throws(() => filming({ keys: [{ at: 1, from: [0, 0, 0], look: [1, 0, 0] }, { at: 1, from: [0, 0, 1], look: [1, 0, 0] }] }), /order of time/); assert.throws(() => filming({ keys: [{ at: 0, from: [0, 1, 0], look: [0, 1, 0] }] }), /Point 1 .* looks at the place where it stands/);
});
test('pictures and sound go into one file, and the index says where each is', () => {
  const part = (n: number, fill: number) => { const sizes = Array.from({ length: n }, (_, i) => 10 + i); return { sizes, keys: [0, 20], data: Buffer.concat(sizes.map((s, i) => Buffer.alloc(s, fill + i % 7))), description: Buffer.from([1, 2, 3, 4]) }; }, video = part(40, 1), audio = { ...part(63, 100), rate: 48000, channels: 2 };
  const file: Buffer = mux({ width: 64, height: 36, fps: 30, video, audio }), names: string[] = []; for (let i = 0; i < file.length; i += file.readUInt32BE(i)) names.push(file.toString('latin1', i + 4, i + 8)); assert.deepEqual(names, ['ftyp', 'moov', 'mdat']);
  // Read it back the way a player does: chunk by chunk.
  const tables = (name: string) => { const out: number[] = []; for (let i = file.indexOf(name, 0, 'latin1'); i >= 0; i = file.indexOf(name, i + 4, 'latin1')) out.push(i + 8); return out; };
  [video, audio].forEach((t, k) => {
    const co = tables('stco')[k], sc = tables('stsc')[k], runs = Array.from({ length: file.readUInt32BE(sc) }, (_, i) => [file.readUInt32BE(sc + 4 + i * 12), file.readUInt32BE(sc + 8 + i * 12)]), got: Buffer[] = []; let n = 0;
    for (let c = 1; c <= file.readUInt32BE(co); c++) { let at = file.readUInt32BE(co + c * 4); const per = runs.filter((r) => r[0] <= c).at(-1)![1]; for (let i = 0; i < per; i++, n++) { got.push(file.subarray(at, at + t.sizes[n])); at += t.sizes[n]; } }
    assert.equal(n, t.sizes.length); assert.ok(Buffer.concat(got).equals(t.data));
  });
  assert.throws(() => mux({ width: 64, height: 36, fps: 30, video: { ...video, sizes: [1] } }), /do not fit/);
});
test('a trailer is filmed, joined with sounds and the logo, handed in without the Reviewer, and kept for the Roblox page', async () => {
  process.env.LOCALAPPDATA = root; const cfg = loadConfig({ dataDir: join(root, 'data'), libraryDir: join(root, 'library'), gamesDir: join(root, 'games'), review: true }), db = openDb(join(cfg.dataDir, 't.db')), open: string[] = [], lua: string[] = [], jobs: Joining[] = []; let n = 0, brief = '', system = '', wrong = '';
  const use = async (name: string, args: any = {}): Promise<Content[]> => {
    if (name === 'screen_capture') return [{ type: 'image', data: Buffer.from(`still ${++n}`).toString('base64'), mime: 'image/jpeg' }];
    if (name === 'video_capture') { if (args.is_start) return say('Success'); const dir = join(root, 'Roblox', 'tmp-capture-storage', 'mcp', `E35EBED6-8579-40DF-A493-${String(++n).padStart(12, '0')}`); mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, 'x.mp4'), 'a video'); return say({ artifacts: { video: join(dir, 'x.mp4') } }); }
    if (name === 'execute_luau') lua.push(args.code); if (name === 'execute_luau' && /DeviceSimulator/.test(args.code)) return say({ name: 'HD 1080', x: 1919, y: 1079 }); return say('ok');
  };
  const desk = studioDesk({ changed: () => {}, found: () => true, start: (f) => { open.push(f); return { alive: () => true, close: async () => { open.length = 0; } }; }, connect: async () => ({ close: () => {}, call: async (name, args) => name === 'list_roblox_studios' ? say({ studios: open.map((file) => ({ id: 'w', file })) }) : use(name, args) }) });
  const runner: Runner = (o) => { const call = async (name: string, a: any = {}) => o.tools.find((t) => t.name === name)!.run(a), work = async () => {
    if (o.tools.some((t) => t.name === 'create_task')) { if (brief) return; await assert.rejects(async () => call('create_task', { title: 'T', agent: 'modeler', brief: 'b', depends_on: [], styles: [], trailer: true }), /filmed by a scripter/); brief = String(await call('create_task', { title: 'Trailer for the page', agent: 'scripter', brief: 'b', depends_on: [], styles: [], trailer: true })); return; }
    if (!o.tools.some((t) => t.name === 'submit_for_review')) assert.fail('nobody checks a trailer'); system = o.system; const hand = () => call('submit_for_review', { summary: 's', how_to_check: 'h', method: '' });
    if (!o.tools.some((t) => t.name === 'film_shot')) return; assert.ok(!o.tools.some((t) => t.name === 'how_to_measure'), 'a trailer changes no code');
    const wait = (s: number) => [{ wait: s }]; await assert.rejects(call('film_shot', { name: 'A', steps: wait(1), camera: [], follow: '', hide_menus: true }), /open_studio first/); await call('open_studio'); await call('studio_play', { on: true });
    db.update('tasks', 1, { film: JSON.stringify([{ name: 'Truck', file: '1-1-long.mp4', seconds: 6, lead: 0 }]) }); writeFileSync(join(cfg.dataDir, 'shots', '1-1-long.mp4'), 'x');
    await call('film_shot', { name: 'Shop', steps: wait(0.2), camera: [{ at: 0, from: [0, 5, 9], look: [0, 0, 0], fov: 60 }], follow: 'Workspace.Car', hide_menus: true }); assert.ok(lua.some((c) => /"form":"Desktop"/.test(c)) && lua.some((c) => /BrickForemanFilm/.test(c) && /"Car"/.test(c)));
    writeFileSync(join(o.cwd, 'notes.md'), 'x'); mkdirSync(join(o.cwd, 'Assets/Trailers/Sounds'), { recursive: true }); writeFileSync(join(o.cwd, 'Assets/Trailers/Sounds/Beat.luau'), 'return { about = "A beat.", loop = true, versions = { { about = "a", seconds = 1, layers = { { wave = "sine", pitch = 200, length = 0.2, decay = 0.2 } } } } }'.replace('loop = true, versions = { { about = "a", seconds = 1,', 'loop = true, seconds = 1, versions = { { about = "a",')); writeFileSync(join(o.cwd, 'Assets/Trailers/logo.png'), 'x');
    assert.match(String(await call('make_sound', { name: '' })), /Assets\/Trailers\/Sounds\/DoorChime/); const cut = { shots: [{ shot: 'Truck', from: 0, seconds: 5.5, caption: 'Repair cars', fade: false }], sounds: [{ sound: 'Beat', at: 0, volume: 0.5 }], logo: 'Assets/Trailers/logo.png', logo_seconds: 2 };
    await assert.rejects(hand(), /changes nothing in the game.*notes\.md/s); rmSync(join(o.cwd, 'notes.md')); await assert.rejects(hand(), /no finished trailer/); await assert.rejects(call('make_trailer', { ...cut, sounds: [{ sound: 'Horn', at: 0, volume: 1 }] }), /no sound Horn. There are: Beat/); await assert.rejects(call('make_trailer', { ...cut, logo: '../../x.png' }), /no picture/);
    await call('make_trailer', cut); const out = await call('make_trailer', cut) as Content[]; assert.match((out[0] as any).text, /5\.5 seconds/); assert.equal(out[1].type, 'image'); await call('close_studio'); await hand(); };
    return { push: () => false, stop: () => {}, done: work().then((): RunResult => ({ ok: true, stopped: false, undelivered: [] }), (e): RunResult => { wrong = e.stack; return { ok: false, stopped: false, error: e.stack, undelivered: [] }; }) }; };
  const engine = new Engine({ cfg, db, runner, desk, rojo: findRojo(), trends: {} as any, vf: {} as any, trailer: async (job) => { jobs.push(job); writeFileSync(job.out, 'joined'); return { seconds: 5.5, bytes: 6, loud: 0.5, sheet: 'aa', poster: 'bb' }; } }), game = await engine.createGame('Film'); engine.chat(game.id, 'A trailer please');
  for (let i = 0; i < 1500 && !wrong && !['review', 'failed'].includes(db.get<{ status: string }>('SELECT status FROM tasks')?.status ?? ''); i++) await new Promise((r) => setTimeout(r, 20)); assert.equal(wrong, ''); assert.match(brief, /Created task 1/); assert.equal(engine.task(1).status, 'review', engine.task(1).error ?? ''); assert.match(system, /This task is a trailer/);
  const j = jobs.at(-1)!; assert.equal(j.width, 1920); assert.match(j.clips[0].file, /1-1-long\.mp4$/); assert.equal(j.clips[0].caption, 'Repair cars'); assert.equal(j.sounds[0].loop, true); assert.match(j.sounds[0].file, /\.wav$/); assert.match(j.logo!.file, /logo\.png$/);
  const shots = join(cfg.dataDir, 'shots'), films = () => readdirSync(shots).filter((f) => f.startsWith('trailer-') && f.endsWith('.mp4')), r = db.get<{ id: number; pictures: string; checks: string }>('SELECT * FROM reviews')!, [p] = JSON.parse(r.pictures); assert.equal(p.trailer, true); assert.deepEqual(films(), [p.video], 'the first cut is gone'); assert.match(r.checks, /upload it yourself/);
  assert.deepEqual(engine.trailers(game.id), []); await engine.decide(r.id, 'approve', ''); const [t] = engine.trailers(game.id); assert.equal(t.video, p.video); assert.equal(t.name, 'Trailer for the page'); assert.ok(existsSync(join(game.path, 'Assets/Trailers/Trailer1.json'))); assert.equal(readFileSync(engine.trailerFile(game.id, t.video), 'utf8'), 'joined'); assert.throws(() => engine.trailerFile(game.id, '../t.db'), /no longer/);
  engine.oldVideos(Date.now() + 40 * 86_400_000); assert.deepEqual(films(), [p.video], 'an approved trailer stays'); db.update('tasks', 1, { status: 'undone' }); engine.oldVideos(Date.now() + 40 * 86_400_000); assert.deepEqual(films(), []);
  for (let i = 0; i < 200 && engine.state(game.id).leadBusy; i++) await new Promise((r) => setTimeout(r, 20)); await new Promise((r) => setTimeout(r, 500)); engine.shutdown(); await desk.shutdown(); await new Promise((r) => setTimeout(r, 200)); db.close();
});
