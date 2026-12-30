// The real shapes of a game's models for test copies, as files in Studio's own content folder. Studio reads them like its built-in ones, also while playing,
// so nothing has to be on Roblox. Named by what is in them; ones nobody used for two weeks are cleared away.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync, crc32 } from 'node:zlib';
import { arranged } from './arrange.ts';
import { readGlb, type Image, type Mesh } from './glb.ts';

export const SHAPES = 'brick-foreman', KEEP = 14 * 86_400_000;
/** Roblox's own simple mesh format, version 2. */
export function meshFile(m: Mesh): Buffer {
  const n = m.verts.length / 3, start = 13 + 12, b = Buffer.alloc(start + n * 36 + m.tris.length * 4); b.write('version 2.00\n', 0, 'latin1'); b.writeUInt16LE(12, 13); b[15] = 36; b[16] = 12; b.writeUInt32LE(n, 17); b.writeUInt32LE(m.tris.length / 3, 21);
  let o = start; for (let i = 0; i < n; i++) { for (let c = 0; c < 3; c++) b.writeFloatLE(m.verts[3 * i + c], o + c * 4); for (let c = 0; c < 3; c++) b.writeFloatLE(m.normals[3 * i + c], o + 12 + c * 4); b.writeFloatLE(m.uvs[2 * i], o + 24); b.writeFloatLE(m.uvs[2 * i + 1], o + 28); b[o + 34] = b[o + 35] = 127; o += 36; }
  for (const t of m.tris) o = b.writeUInt32LE(t, o); return b;
}
export function pngFile(im: Image): Buffer {
  const row = im.w * 4, raw = Buffer.alloc((row + 1) * im.h); for (let y = 0; y < im.h; y++) im.rgba.copy(raw, y * (row + 1) + 1, y * row, (y + 1) * row);
  const chunk = (type: string, d: Buffer) => { const o = Buffer.alloc(12 + d.length); o.writeUInt32BE(d.length, 0); o.write(type, 4, 'latin1'); d.copy(o, 8); o.writeUInt32BE(crc32(o.subarray(4, 8 + d.length)) >>> 0, 8 + d.length); return o; };
  const head = Buffer.alloc(13); head.writeUInt32BE(im.w, 0); head.writeUInt32BE(im.h, 4); head[8] = 8; head[9] = 6; return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 1 })), chunk('IEND', Buffer.alloc(0))]);
}
/** What Studio needs to build one model: its pieces, or its parts when it has a list. `folder` is where the shapes lie, or null when they could not be written; then Studio asks for them one by one. */
export interface Shaped { pieces?: any[]; groups?: any[]; folder: string | null }
const known = new Map<string, Shaped>();
function at(studio: string | null, key: string) {
  const home = studio && existsSync(join(studio, 'content')) ? join(studio, 'content', SHAPES) : null, id = `${home}|${key}`;
  return { home, id, list: home && join(home, `${key}.json`), remember: (s: Shaped) => { if (known.size > 300) known.clear(); known.set(id, s); return s; } };
}
/** The same without reading the model, when its shapes were written before. */
export function shapesKnown(studio: string | null, key: string): Shaped | undefined {
  const { id, list, remember } = at(studio, key), old = known.get(id); if (old && (!list || existsSync(list))) { if (list) touch(list); return old; }
  if (list) try { const s = JSON.parse(readFileSync(list, 'utf8')); touch(list); return remember({ ...s, folder: SHAPES }); } catch { /* not there yet */ }
}
/** `studio`: the folder of the Studio that will open the copy. `key`: stands for the .glb and its list. */
export function shapesOf(studio: string | null, path: string, key: string): Shaped {
  const { home, list, remember } = at(studio, key), old = shapesKnown(studio, key); if (old) return old;
  const m = readGlb(readFileSync(path)), groups = arranged(path, m.pieces), out = groups ? { groups } : { pieces: m.pieces };
  if (home && list) try {
    mkdirSync(home, { recursive: true }); const put = (name: string, make: () => Buffer) => { const f = join(home, name); if (existsSync(f)) return touch(f); writeFileSync(`${f}.new`, make()); renameSync(`${f}.new`, f); };
    for (const [k, v] of m.meshes) put(`${k}.mesh`, () => meshFile(v)); for (const k of new Set(m.pieces.flatMap((p) => p.maps.color ?? []))) put(`${k}.png`, () => pngFile(m.images.get(k)!));
    writeFileSync(`${list}.new`, JSON.stringify({ ...out, files: [...m.meshes.keys()].map((k) => `${k}.mesh`).concat(m.pieces.flatMap((p) => p.maps.color ? [`${p.maps.color}.png`] : [])) })); renameSync(`${list}.new`, list); clear(home); return remember({ ...out, folder: SHAPES });
  } catch { /* no room or no right to write there: the slower way still works */ }
  return remember({ ...out, folder: null });
}
const touch = (f: string) => { try { const now = new Date(); if (now.getTime() - statSync(f).mtimeMs > 3_600_000) utimesSync(f, now, now); } catch { /* somebody else cleared it */ } };
/** Lists go when nobody asked for them for long, then the shapes that no list names any more. */
function clear(home: string) {
  const names = readdirSync(home), age = (n: string) => Date.now() - (statSync(join(home, n), { throwIfNoEntry: false })?.mtimeMs ?? Date.now()), used = new Set<string>();
  for (const n of names) if (n.endsWith('.json')) { if (age(n) > KEEP) rmSync(join(home, n), { force: true }); else try { for (const f of JSON.parse(readFileSync(join(home, n), 'utf8')).files) used.add(f); } catch { rmSync(join(home, n), { force: true }); } }
  for (const n of names) if (!n.endsWith('.json') && !used.has(n) && age(n) > KEEP) rmSync(join(home, n), { force: true });
}
