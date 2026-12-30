import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { readGlb } from '../server/glb.ts';
import { part, pieces, readerId, shapes } from '../server/reading.ts';

const dir = mkdtempSync(join(tmpdir(), 'rgm-reading-')); after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
/** A flat sheet of n by n squares. */
function sheet(name: string, n: number) {
  const at: number[] = [], up: number[] = [], tris: number[] = []; for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) { at.push(x, 0, y); up.push(0, 1, 0); }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const a = y * (n + 1) + x; tris.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2); }
  const v = Buffer.from(new Float32Array([...at, ...up]).buffer), i = Buffer.from(new Uint32Array(tris).buffer), bin = Buffer.concat([v, i]), count = at.length / 3;
  const j = JSON.stringify({ asset: { version: '2.0' }, nodes: [{ name, mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2 }] }], accessors: [{ bufferView: 0, componentType: 5126, count, type: 'VEC3', min: [0, 0, 0], max: [n, 0, n] }, { bufferView: 1, componentType: 5126, count, type: 'VEC3' }, { bufferView: 2, componentType: 5125, count: tris.length, type: 'SCALAR' }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: v.length / 2 }, { buffer: 0, byteOffset: v.length / 2, byteLength: v.length / 2 }, { buffer: 0, byteOffset: v.length, byteLength: i.length }], buffers: [{ byteLength: bin.length }] }), text = Buffer.from(j.padEnd(Math.ceil(j.length / 4) * 4));
  const head = Buffer.alloc(20), mid = Buffer.alloc(8); head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + text.length + bin.length, 8); head.writeUInt32LE(text.length, 12); head.write('JSON', 16); mid.writeUInt32LE(bin.length, 0); mid.write('BIN\0', 4);
  const b = Buffer.concat([head, text, mid, bin]), path = join(dir, `${name}.glb`); writeFileSync(path, b); return { path, key: `key-${name}`, b };
}

test('models are read outside the app: windows can ask in turns, and a reader that stops is replaced', async () => {
  const all = ['A', 'B'].map((n) => sheet(n, 95));
  const lists = await Promise.all(all.map((m) => pieces(m.path, m.key))); assert.deepEqual(lists.map((l) => l.pieces[0].name), ['A', 'B']); assert.equal(lists[0].groups, null);
  for (let i = 0; i < 3; i++) for (const [k, m] of all.entries()) { const key = lists[k].pieces[0].key; assert.deepEqual(JSON.parse((await part(m.path, m.key, key))!), readGlb(m.b).meshes.get(key)); }
  assert.equal(await part(all[0].path, all[0].key, 'nothing'), null);
  const broken = join(dir, 'broken.glb'); writeFileSync(broken, 'nope'.repeat(9)); await assert.rejects(pieces(broken, 'broken'), /^Error: it is not a \.glb file$/);
  const first = readerId()!, asked = pieces(all[0].path, 'again'); process.kill(first); assert.equal((await asked).pieces.length, 1); assert.notEqual(readerId(), first);
  const studio = join(dir, 'studio'); mkdirSync(join(studio, 'content'), { recursive: true }); const s = await shapes(studio, all[1].path, all[1].key); assert.equal(s.folder, 'brick-foreman'); assert.ok(readdirSync(join(studio, 'content/brick-foreman')).some((f) => f.endsWith('.mesh')));
  const now = readerId()!; rmSync(all[1].path); assert.deepEqual(await shapes(studio, all[1].path, all[1].key), { ...s, ...(await shapes(studio, all[1].path, all[1].key)) }, 'known shapes need no model file'); assert.equal(readerId(), now);
});
