// Takes a .glb apart into what Roblox can build: meshes of one material each, in studs, and plain pixels.
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { inflateSync } from 'node:zlib';

const jpeg = createRequire(import.meta.url)('./vendor/jpeg-decoder.cjs') as (b: Buffer, o: object) => { width: number; height: number; data: Uint8Array };
export interface Image { w: number; h: number; rgba: Buffer }
export interface Mesh { verts: number[]; normals: number[]; uvs: number[]; tris: number[] }
/** at: middle of the mesh in the model; pivot: where its own origin is, seen from that middle. */
export interface Piece { name: string; /** The object in the .glb it is a piece of, and what its material is called there. */ object: string; look: string; key: string; at: number[]; pivot: number[]; color: number[]; metal: boolean; transparency: number; doubleSided: boolean; alpha: boolean; maps: Partial<Record<'color' | 'normal' | 'roughness' | 'metalness', string>> }
export interface Model { pieces: Piece[]; meshes: Map<string, Mesh>; images: Map<string, Image> }
export const MAX_TRIS = 20_000, MAX_IMAGE = 1024;

const sha = (...b: (Buffer | string)[]) => { const h = createHash('sha1'); for (const x of b) h.update(x); return h.digest('hex').slice(0, 20); };

export function decodePng(b: Buffer): Image {
  let i = 8, w = 0, h = 0, type = 0, palette: Buffer | undefined, clear: Buffer | undefined; const data: Buffer[] = [];
  while (i + 8 <= b.length) {
    const n = b.readUInt32BE(i), t = b.toString('latin1', i + 4, i + 8), d = b.subarray(i + 8, i + 8 + n); i += 12 + n;
    if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); type = d[9]; if (d[8] !== 8 || d[12]) throw new Error('a picture in it is a kind of PNG this app cannot read (only 8-bit, not interlaced)'); }
    else if (t === 'PLTE') palette = d; else if (t === 'tRNS') clear = d; else if (t === 'IDAT') data.push(d);
  }
  const ch = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[type], row = w * ch;
  if (!ch || !w || !h || w * h > 8192 * 8192) throw new Error('a picture in it cannot be read');
  const raw = inflateSync(Buffer.concat(data), { maxOutputLength: (row + 1) * h }), px = Buffer.alloc(row * h);
  if (raw.length < (row + 1) * h) throw new Error('a picture in it is cut off');
  for (let y = 0; y < h; y++) {
    const from = y * (row + 1) + 1, f = raw[from - 1], o = y * row;
    if (f === 0) raw.copy(px, o, from, from + row);
    else if (f === 1) for (let x = 0; x < row; x++) px[o + x] = raw[from + x] + (x >= ch ? px[o + x - ch] : 0);
    else if (f === 2) for (let x = 0; x < row; x++) px[o + x] = raw[from + x] + (y ? px[o + x - row] : 0);
    else for (let x = 0; x < row; x++) {
      const l = x >= ch ? px[o + x - ch] : 0, u = y ? px[o + x - row] : 0; if (f === 3) { px[o + x] = raw[from + x] + ((l + u) >> 1); continue; }
      const c = y && x >= ch ? px[o + x - row - ch] : 0, a = Math.abs(u - c), bb = Math.abs(l - c), cc = Math.abs(l + u - c - c); px[o + x] = raw[from + x] + (a <= bb && a <= cc ? l : bb <= cc ? u : c);
    }
  }
  const rgba = Buffer.alloc(w * h * 4, 255);
  for (let k = 0; k < w * h; k++) {
    const s = k * ch, o = k * 4;
    if (type === 3) { const q = px[s] * 3; rgba[o] = palette![q]; rgba[o + 1] = palette![q + 1]; rgba[o + 2] = palette![q + 2]; rgba[o + 3] = clear?.[px[s]] ?? 255; }
    else if (ch < 3) { rgba[o] = rgba[o + 1] = rgba[o + 2] = px[s]; if (ch === 2) rgba[o + 3] = px[s + 1]; }
    else { rgba[o] = px[s]; rgba[o + 1] = px[s + 1]; rgba[o + 2] = px[s + 2]; if (ch === 4) rgba[o + 3] = px[s + 3]; }
  }
  return { w, h, rgba };
}
function shrink(im: Image, max: number): Image {
  if (im.w <= max && im.h <= max) return im;
  const k = Math.max(im.w, im.h) / max, w = Math.max(1, Math.round(im.w / k)), h = Math.max(1, Math.round(im.h / k)), rgba = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = Math.floor(x * im.w / w), x1 = Math.max(x0 + 1, Math.floor((x + 1) * im.w / w)), y0 = Math.floor(y * im.h / h), y1 = Math.max(y0 + 1, Math.floor((y + 1) * im.h / h)), n = (x1 - x0) * (y1 - y0), o = (y * w + x) * 4; let r = 0, g = 0, b = 0, a = 0;
    for (let v = y0; v < y1; v++) for (let q = (v * im.w + x0) * 4, end = q + (x1 - x0) * 4; q < end; q += 4) { r += im.rgba[q]; g += im.rgba[q + 1]; b += im.rgba[q + 2]; a += im.rgba[q + 3]; }
    rgba[o] = Math.round(r / n); rgba[o + 1] = Math.round(g / n); rgba[o + 2] = Math.round(b / n); rgba[o + 3] = Math.round(a / n);
  }
  return { w, h, rgba };
}
/** A picture of one colour needs no size. */
const small = (im: Image): Image => { for (let i = 4; i < im.rgba.length; i++) if (Math.abs(im.rgba[i] - im.rgba[i % 4]) > 3) return im; return { w: 8, h: 8, rgba: Buffer.concat(Array(64).fill(im.rgba.subarray(0, 4))) }; };
type Table = [/** which channel */ number, (v: number) => number];
/** Each channel comes from one channel of the picture, so 256 answers are enough for all its pixels. */
const map = (im: Image, ...f: Table[]): Image => { const s = im.rgba, rgba = Buffer.allocUnsafe(s.length), [r, g, b, a] = f.map(([, g]) => Uint8Array.from({ length: 256 }, (_, v) => Math.max(0, Math.min(255, Math.round(g(v)))))), [x, y, z, w] = f.map(([from]) => from); for (let i = 0; i < s.length; i += 4) { rgba[i] = r[s[i + x]]; rgba[i + 1] = g[s[i + y]]; rgba[i + 2] = b[s[i + z]]; rgba[i + 3] = a[s[i + w]]; } return { ...im, rgba }; };
const grey = (from: number, by: number): Table[] => [...Array<Table>(3).fill([from, (v) => v * by]), [from, () => 255]];
const toSrgb = (v: number) => v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055, toLinear = (v: number) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;

type M4 = number[]; // column by column, as in the file
const mul = (a: M4, b: M4): M4 => Array.from({ length: 16 }, (_, i) => { const r = i % 4, c = i - r; return a[r] * b[c] + a[r + 4] * b[c + 1] + a[r + 8] * b[c + 2] + a[r + 12] * b[c + 3]; });
function local(n: any): M4 {
  if (n.matrix) return n.matrix;
  const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1], [a, b, c] = n.scale ?? [1, 1, 1], [tx, ty, tz] = n.translation ?? [0, 0, 0];
  return [(1 - 2 * (y * y + z * z)) * a, 2 * (x * y + z * w) * a, 2 * (x * z - y * w) * a, 0, 2 * (x * y - z * w) * b, (1 - 2 * (x * x + z * z)) * b, 2 * (y * z + x * w) * b, 0, 2 * (x * z + y * w) * c, 2 * (y * z - x * w) * c, (1 - 2 * (x * x + y * y)) * c, 0, tx, ty, tz, 1];
}
/** How far a model reaches around its origin, without reading its surface. */
export function glbBox(b: Buffer) {
  const j = JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12))), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const walk = (i: number, up: M4, depth: number) => {
    if (depth > 64) throw new Error('its parts are nested too deep'); const node = j.nodes[i], m = mul(up, local(node));
    if (node.mesh !== undefined) for (const pr of j.meshes[node.mesh].primitives) { const a = j.accessors[pr.attributes.POSITION], ends = [a.min, a.max]; for (let k = 0; k < 8; k++) { const [x, y, z] = [ends[k & 1][0], ends[k >> 1 & 1][1], ends[k >> 2][2]]; for (let c = 0; c < 3; c++) { const v = m[c] * x + m[c + 4] * y + m[c + 8] * z + m[c + 12]; lo[c] = Math.min(lo[c], v); hi[c] = Math.max(hi[c], v); } } }
    for (const c of node.children ?? []) walk(c, m, depth + 1);
  };
  for (const i of j.scenes?.[j.scene ?? 0]?.nodes ?? j.nodes.map((_: unknown, k: number) => k)) walk(i, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], 0);
  if (![...lo, ...hi].every(Number.isFinite)) throw new Error('it has no geometry in it'); return { lo, hi };
}
const r5 = (v: number) => Math.round(v * 1e5) / 1e5;

export function readGlb(b: Buffer): Model {
  if (b.length < 20 || b.readUInt32LE(0) !== 0x46546c67) throw new Error('it is not a .glb file');
  const n = b.readUInt32LE(12), j = JSON.parse(b.toString('utf8', 20, 20 + n)), bin = b.subarray(28 + n);
  if (j.extensionsRequired?.length) throw new Error(`it uses ${j.extensionsRequired.join(', ')}, which this app cannot read. Export it without compression.`);
  const view = (i: number) => { const v = j.bufferViews[i], o = v.byteOffset ?? 0; return bin.subarray(o, o + v.byteLength); };
  const accessor = (i: number): number[][] => {
    const a = j.accessors[i], size = ({ SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 } as Record<string, number>)[a.type];
    if (a.sparse || a.bufferView === undefined || !size) throw new Error('its geometry is stored in a way this app cannot read');
    const bytes = ({ 5121: 1, 5123: 2, 5125: 4, 5126: 4 } as Record<number, number>)[a.componentType], v = view(a.bufferView), step = j.bufferViews[a.bufferView].byteStride ?? bytes * size, scale = a.normalized ? 1 / (bytes === 1 ? 255 : 65535) : 1;
    if (!bytes) throw new Error('its geometry is stored in a way this app cannot read');
    const one = (o: number) => (a.componentType === 5126 ? v.readFloatLE(o) : bytes === 4 ? v.readUInt32LE(o) : bytes === 2 ? v.readUInt16LE(o) : v[o]) * scale;
    const out: number[][] = new Array(a.count), from = a.byteOffset ?? 0; for (let k = 0; k < a.count; k++) { const o = from + k * step, l: number[] = new Array(size); for (let c = 0; c < size; c++) l[c] = one(o + c * bytes); out[k] = l; } return out;
  };
  const pixels = new Map<number, Image>(), images = new Map<string, Image>(), meshes = new Map<string, Mesh>(), pieces: Piece[] = [];
  const texture = (t: any): Image | undefined => {
    const i = t && j.textures[t.index].source; if (i === undefined) return;
    if (!pixels.has(i)) { const raw = view(j.images[i].bufferView); let im: Image; if (raw.readUInt16BE(0) === 0xffd8) { const d = jpeg(raw, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 512 }); im = { w: d.width, h: d.height, rgba: Buffer.from(d.data) }; } else im = decodePng(raw); pixels.set(i, small(shrink(im, MAX_IMAGE))); }
    return pixels.get(i);
  };
  const keep = (im: Image) => { const key = sha(`${im.w}x${im.h}`, im.rgba); images.set(key, im); return key; };
  const looks = new Map<number, Omit<Piece, 'name' | 'object' | 'look' | 'key' | 'at' | 'pivot'>>();
  const look = (i = -1) => {
    if (looks.has(i)) return looks.get(i)!;
    const m = j.materials?.[i] ?? {}, p = m.pbrMetallicRoughness ?? {}, [r, g, bl, a] = p.baseColorFactor ?? [1, 1, 1, 1], maps: Piece['maps'] = {}, base = texture(p.baseColorTexture), nor = texture(m.normalTexture), mr = texture(p.metallicRoughnessTexture);
    const metal = p.metallicFactor ?? 1, rough = p.roughnessFactor ?? 1, alpha = (m.alphaMode ?? 'OPAQUE') !== 'OPAQUE';
    // One flat colour is just a colour in Roblox: nothing to upload.
    const flat = (im?: Image) => !im || im.w === 8 && im.h === 8 && small(im).rgba.equals(im.rgba) && im.rgba.subarray(4, 8).equals(im.rgba.subarray(0, 4));
    let paint = [toSrgb(r), toSrgb(g), toSrgb(bl)]; const only = base && !nor && !alpha && flat(base) && flat(mr);
    if (only) paint = [r, g, bl].map((f, c) => toSrgb(toLinear(base.rgba[c] / 255) * f));
    if ((base || nor) && !only) {
      const lin = [r, g, bl], tint = (v: number, f: number) => f === 1 ? v : toSrgb(toLinear(v / 255) * f) * 255;
      maps.color = keep(map(base ?? { w: 8, h: 8, rgba: Buffer.alloc(256, 255) }, [0, (v) => tint(v, lin[0])], [1, (v) => tint(v, lin[1])], [2, (v) => tint(v, lin[2])], [3, (v) => alpha ? v * a : 255]));
      if (nor) maps.normal = keep(nor);
      const src = mr ?? { w: 8, h: 8, rgba: Buffer.alloc(256, 255) };
      maps.roughness = keep(small(map(src, ...grey(1, rough)))); maps.metalness = keep(small(map(src, ...grey(2, metal))));
    }
    let shine = metal; if (mr) { let sum = 0; for (let k = 2; k < mr.rgba.length; k += 4) sum += mr.rgba[k]; shine *= sum / (mr.rgba.length / 4) / 255; }
    const v = { color: paint.map(r5), metal: shine > 0.5, transparency: alpha && !maps.color ? r5(1 - a) : 0, doubleSided: !!m.doubleSided, alpha, maps };
    looks.set(i, v); return v;
  };
  const walk = (i: number, up: M4, depth: number) => {
    if (depth > 64) throw new Error('its parts are nested too deep');
    const node = j.nodes[i], m = mul(up, local(node)), flip = m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]) < 0;
    // Directions follow the surface, also when a part is stretched: use the cofactors, not the matrix itself.
    const cof = [m[5] * m[10] - m[6] * m[9], m[6] * m[8] - m[4] * m[10], m[4] * m[9] - m[5] * m[8], m[2] * m[9] - m[1] * m[10], m[0] * m[10] - m[2] * m[8], m[1] * m[8] - m[0] * m[9], m[1] * m[6] - m[2] * m[5], m[2] * m[4] - m[0] * m[6], m[0] * m[5] - m[1] * m[4]].map((v) => flip ? -v : v);
    const name = node.name || j.meshes?.[node.mesh]?.name || 'Part';
    if (node.mesh !== undefined) for (const pr of j.meshes[node.mesh].primitives) {
      if ((pr.mode ?? 4) !== 4) continue;
      const P = accessor(pr.attributes.POSITION), N = pr.attributes.NORMAL === undefined ? null : accessor(pr.attributes.NORMAL), U = pr.attributes.TEXCOORD_0 === undefined ? null : accessor(pr.attributes.TEXCOORD_0), I = pr.indices === undefined ? P.map((_, k) => k) : accessor(pr.indices).map((x) => x[0]);
      const label = `${name}`, used = new Map<number, number>(), pos: number[][] = [], mesh: Mesh = { verts: [], normals: [], uvs: [], tris: [] };
      for (const v of I) {
        if (!used.has(v)) {
          used.set(v, pos.length); const [x, y, z] = P[v], [a, b2, c] = N?.[v] ?? [0, 1, 0];
          pos.push([m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]]);
          const d = [cof[0] * a + cof[3] * b2 + cof[6] * c, cof[1] * a + cof[4] * b2 + cof[7] * c, cof[2] * a + cof[5] * b2 + cof[8] * c], l = Math.hypot(...d) || 1;
          mesh.normals.push(...d.map((q) => r5(q / l))); mesh.uvs.push(r5(U?.[v]?.[0] ?? 0), r5(U?.[v]?.[1] ?? 0));
        }
        mesh.tris.push(used.get(v)!);
      }
      if (!mesh.tris.length) continue;
      if (mesh.tris.length / 3 > MAX_TRIS) throw new Error(`"${label}" has ${Math.round(mesh.tris.length / 3).toLocaleString('en-US')} triangles of one material. Roblox takes at most ${MAX_TRIS.toLocaleString('en-US')} in one mesh.`);
      if (flip) for (let t = 0; t < mesh.tris.length; t += 3) [mesh.tris[t + 1], mesh.tris[t + 2]] = [mesh.tris[t + 2], mesh.tris[t + 1]];
      const lo = [0, 1, 2].map((c) => pos.reduce((v, p) => Math.min(v, p[c]), Infinity)), hi = [0, 1, 2].map((c) => pos.reduce((v, p) => Math.max(v, p[c]), -Infinity)), mid = lo.map((v, c) => (v + hi[c]) / 2);
      for (const p of pos) mesh.verts.push(...p.map((v, c) => r5(v - mid[c])));
      const key = sha(JSON.stringify(mesh)), taken = pieces.filter((p) => p.name === label || p.name.startsWith(`${label}_`)).length; meshes.set(key, mesh);
      pieces.push({ name: taken ? `${label}_${taken + 1}` : label, object: label, look: j.materials?.[pr.material]?.name ?? '', key, at: mid.map(r5), pivot: [12, 13, 14].map((k, c) => r5(m[k] - mid[c])), ...look(pr.material) });
    }
    for (const c of node.children ?? []) walk(c, m, depth + 1);
  };
  const scene = j.scenes?.[j.scene ?? 0]; for (const i of scene?.nodes ?? (j.nodes ?? []).map((_: unknown, k: number) => k)) walk(i, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], 0);
  if (!pieces.length) throw new Error('it has no geometry in it');
  return { pieces, meshes, images };
}
