import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { inside } from './gate.ts';
import type { AppTool } from './runner.ts';

const HELPER = join(dirname(fileURLToPath(import.meta.url)), 'blender.py');

/** One hidden Blender for one agent, with nothing of the owner's own Blender: no add-ons, settings or open files. `keep` is where its scene stays between turns. */
export function openBlender(exe: string, home: string, keep: string | null, limit = 120_000) {
  type Waiting = Map<number, { ok: (v: string) => void; no: (e: Error) => void }>;
  let p: ChildProcess | undefined, ready: Promise<void> | undefined, waiting: Waiting = new Map(), next = 1, closed = false, line: Promise<unknown> = Promise.resolve();
  const letGo = (me?: ChildProcess) => { if (p === me) { p = undefined; ready = undefined; } };
  const start = () => ready ??= new Promise<void>((ok, no) => {
    const own = join(home, 'blender-home'); mkdirSync(own, { recursive: true }); const env: Record<string, string> = { BLENDER_USER_RESOURCES: own };
    for (const k of ['SystemRoot', 'SystemDrive', 'windir', 'TEMP', 'TMP', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'ProgramData', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE']) if (process.env[k]) env[k] = process.env[k]!;
    const me = p = spawn(exe, ['--background', '--factory-startup', '--disable-autoexec', '--offline-mode', '--python-exit-code', '3', '--python', HELPER], { env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }), mine: Waiting = waiting = new Map(); let err = '';
    const end = (why: string) => { letGo(me); clearTimeout(late); const e = new Error(why); no(e); for (const w of mine.values()) w.no(e); mine.clear(); };
    const late = setTimeout(() => { me.kill(); end('Blender did not start in time.'); }, 90_000);
    me.stdin!.on('error', () => {}); me.stderr!.on('data', (d) => { err = (err + d).slice(-1500); }); me.on('error', (e) => end(`Blender could not start: ${e.message}`)); me.on('exit', () => end(`Blender closed unexpectedly. ${err.trim().split('\n').at(-1) ?? ''}`.trim()));
    createInterface({ input: me.stdout! }).on('line', (l) => { let m: any; try { m = JSON.parse(l); } catch { return; } if (m.ready) { clearTimeout(late); ok(); return; } const w = mine.get(m.id); mine.delete(m.id); if (m.error !== undefined) w?.no(new Error(m.error)); else w?.ok(m.ok ?? ''); });
  });
  const send = (what: string, args: object) => new Promise<string>((ok, no) => {
    const id = next++, me = p, mine = waiting, late = setTimeout(() => { mine.delete(id); letGo(me); me?.kill(); no(new Error('That took too long, so Blender was restarted with your last saved step. Do it in smaller steps or with less geometry.')); }, limit);
    mine.set(id, { ok: (v) => { clearTimeout(late); ok(v); }, no: (e) => { clearTimeout(late); no(e); } }); me!.stdin!.write(JSON.stringify({ id, do: what, with: args }) + '\n');
  });
  const one = async (what: string, args: object) => {
    if (closed) throw new Error('Blender is closed.');
    if (!ready) { await start(); if (keep && existsSync(keep)) await send('open', { file: keep }); } else await ready;
    const r = await send(what, args); if (keep && (what === 'run' || what === 'open')) await send('keep', { file: keep }); return r;
  };
  return {
    /** One thing at a time, in order. */
    call: (what: 'run' | 'look' | 'info' | 'open' | 'export', args: object = {}) => { const r = line.then(() => one(what, args)); line = r.catch(() => {}); return r; },
    async close() { closed = true; const me = p; if (!me || me.exitCode !== null) return; const gone = new Promise((r) => me.once('exit', r)); me.stdin!.end(); const hard = setTimeout(() => me.kill(), 3000); await gone; clearTimeout(hard); },
  };
}
export type Blender = ReturnType<typeof openBlender>;

const xyz = z.array(z.number()).length(3);
/** What an agent sees of its Blender. The Reviewer only gets to look. */
export function blenderTools(b: Blender, dir: string, shots: string, change: boolean): AppTool[] {
  const own = (p: string) => { const f = inside(dir, p); if (!f || !existsSync(f) || !/\.(blend|glb)$/i.test(f)) throw new Error('There is no such .blend or .glb in your project folder.'); return f; };
  const look: AppTool = { name: 'blender_look', description: 'See the model as a picture, lit evenly. Without camera it fits everything (or the named objects) in view from the chosen side. Faces are only drawn from their outside, as in Roblox.',
    schema: { side: z.enum(['front', 'back', 'left', 'right', 'top', 'bottom', 'front-left', 'front-right', 'back-left', 'back-right']).default('front-right'), camera: xyz.optional().describe('Camera position, for close-ups'), target: xyz.optional().describe('Point to look at'), objects: z.array(z.string()).optional().describe('Show only these'), width: z.number().int().min(64).max(1920).default(900), height: z.number().int().min(64).max(1920).default(700), transparent: z.boolean().default(false).describe('No background, for using the picture in an image') },
    run: async (a) => { const file = join(shots, `look-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.png`); try { const said = await b.call('look', { ...a, file }); return [{ type: 'text', text: said }, { type: 'image', data: readFileSync(file).toString('base64'), mime: 'image/png' }]; } finally { rmSync(file, { force: true }); } } };
  const info: AppTool = { name: 'blender_info', description: 'Real sizes, triangles, pivots, materials and mesh faults of every object, or of the named ones.', schema: { names: z.array(z.string()).optional() }, run: (a) => b.call('info', a) };
  return !change ? [look, info] : [
    { name: 'blender_run', description: 'Run Python in your own Blender to build and change the model, with bpy (data, context, ops, types), bmesh, mathutils, math, random. Variables and functions stay between calls. No files, drivers, scripts or classes. Use print to read values.', schema: { code: z.string().max(60_000) }, run: ({ code }) => b.call('run', { code }) },
    look, info,
    { name: 'blender_open', description: 'Open a .blend, or a .glb, from your project folder in place of the current scene. add: true puts a .glb into the scene you have.', schema: { path: z.string(), add: z.boolean().default(false) }, run: ({ path, add }) => { const file = own(path); if (add && /\.blend$/i.test(file)) throw new Error('Only a .glb can be added.'); return b.call('open', { file, add }); } },
    { name: 'blender_export', description: 'Save the finished model for the game: Assets/Models/<Name>/<Name>.glb, and its Blender file as Assets/Source/<Name>.blend. Call it again after every change.', schema: { name: z.string().regex(/^[\w-]{1,60}$/).describe('Name of the model, like GoldCoin') },
      run: async ({ name }) => { const glb = inside(dir, join(dir, 'Assets', 'Models', name, `${name}.glb`)), blend = inside(dir, join(dir, 'Assets', 'Source', `${name}.blend`)); if (!glb || !blend) throw new Error('That name cannot be used.'); mkdirSync(dirname(glb), { recursive: true }); mkdirSync(dirname(blend), { recursive: true }); const said = await b.call('export', { glb, blend }); return `Saved Assets/Models/${name}/${name}.glb and Assets/Source/${name}.blend.\n${said}`; } },
  ];
}
