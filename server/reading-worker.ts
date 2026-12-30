// The program that reads .glb files for reading.ts, one after the other. It keeps the last few, because Studio asks for them part by part, and two windows ask in turns.
import { readFileSync } from 'node:fs';
import { arranged } from './arrange.ts';
import { readGlb, type Model } from './glb.ts';
import type { Job } from './reading.ts';
import { shapesOf } from './shapes.ts';

const KEEP = 4, open = new Map<string, Model>();
function model(path: string, key: string) {
  const m = open.get(key) ?? readGlb(readFileSync(path)); open.delete(key); open.set(key, m); if (open.size > KEEP) open.delete(open.keys().next().value!); return m;
}
function answer(j: Job): unknown {
  if (j.do === 'shapes') return shapesOf(j.studio, j.path, j.key);
  const m = model(j.path, j.key); if (j.do === 'list') return { pieces: m.pieces, groups: arranged(j.path, m.pieces) };
  const mesh = m.meshes.get(j.part), im = m.images.get(j.part); return mesh ? JSON.stringify(mesh) : im ? JSON.stringify({ w: im.w, h: im.h, rgba: im.rgba.toString('base64') }) : null;
}
process.on('message', ({ id, job }: { id: number; job: Job }) => { let out; try { out = { id, value: answer(job) }; } catch (e: any) { out = { id, error: String(e?.message ?? e) }; } process.send!(out); });
process.on('disconnect', () => process.exit()); // the app is gone
