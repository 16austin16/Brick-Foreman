// Answers of Vertex Forge get shorter before agents read them, without losing what they say.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { imageSize, overview } from '../server/images.ts';
import { shorter, shorterAnswer } from '../server/shorter.ts';

const paint = { slot: 0, faces: 12, name: 'Paint', key: null, color: '#c4cf2e', roughness: 0.35, metalness: 0, opacity: 1, doubleSided: false, map: null, normalMap: null, specMap: null, uv: { mode: 'stored', scale: 1 }, shader: 'default', emissive: 0, gta: null }, faces = [{ face: 601, center: [0.904687, 0.626995, -0.76078], normal: [-0.998922, -0.039801, -0.023894] }, { face: 675, center: [0.9, 0.6, 0.6], normal: [0, 1, 0] }];
test('materials keep what is special about them, and lists of faces keep every place', () => {
  const glass = { ...paint, name: 'Glass', opacity: 0.4, metalness: 0.2, uv: { mode: 'stored', scale: 2 }, emissive: 1 };
  assert.deepEqual(JSON.parse(shorter(JSON.stringify([paint, glass], null, 2))), [{ slot: 0, faces: 12, name: 'Paint', color: '#c4cf2e', roughness: 0.35 }, { slot: 0, faces: 12, name: 'Glass', color: '#c4cf2e', roughness: 0.35, metalness: 0.2, opacity: 0.4, uv: { mode: 'stored', scale: 2 }, emissive: 1 }]);
  const inBatch = JSON.parse(shorter(JSON.stringify({ ok: true, results: [{ step: 1, tool: 'find_faces', result: faces }, { step: 2, tool: 'material_list', result: [paint] }] }))); assert.deepEqual(inBatch.results[0].result, { columns: 'face, center x y z, normal x y z', faces: [[601, 0.904687, 0.626995, -0.76078, -0.999, -0.04, -0.024], [675, 0.9, 0.6, 0.6, 0, 1, 0]] }); assert.equal(inBatch.results[1].result[0].opacity, undefined);
});
test('everything else keeps all it says, and what is no JSON stays as it is', () => {
  const scene = { objects: [{ name: 'Hood', opacity: 1, map: null, bounds: { min: [-0.954437, 0, 1e-7], max: [1, 2, 3] } }], note: 'ünï "x"' }; assert.deepEqual(JSON.parse(shorter(JSON.stringify(scene, null, 2))), scene, 'only materials leave something out');
  for (const t of ['Saved to a.glb', '[not json', '{"a":1}', '', '# Title\n{"a": 1}']) assert.equal(shorter(t), t);
  const more = [{ ...faces[0], area: 2 }, faces[1]]; assert.deepEqual(JSON.parse(shorter(JSON.stringify(more, null, 2))), more, 'faces that say more are not put in columns'); assert.deepEqual(JSON.parse(shorter(JSON.stringify(paint.uv, null, 2))), paint.uv);
});
test('pictures of an answer stay, whichever way it is given', () => {
  const pic = { type: 'image', data: 'x', mimeType: 'image/png' }, long = { type: 'text', text: '{\n  "a": 1\n}' }, short = { type: 'text', text: '{"a":1}' };
  assert.deepEqual(shorterAnswer([pic, long]), [pic, short]); assert.deepEqual(shorterAnswer({ content: [long, pic], isError: false }), { content: [short, pic], isError: false }); assert.equal(shorterAnswer(long.text), short.text);
  for (const same of [[pic, short], 'Saved', undefined, null, 5, { ok: 1 }]) assert.equal(shorterAnswer(same), undefined);
});
test('photos go into one picture, four in a row, with their ids', () => {
  const d = overview(Array.from({ length: 6 }, (_, i) => ({ label: `c${i}<`, data: Buffer.from('x'), type: 'jpg' as const }))); assert.deepEqual([d.width, d.height, d.jpg, d.pictures.length], [1520, 570, true, 6]); assert.match(d.svg, /href="picture:5" x="383" y="288"/); assert.match(d.svg, />c5&lt;<\/text>/); assert.equal(overview([{ label: 'a', data: Buffer.from('x'), type: 'png' }, { label: 'b', data: Buffer.from('x'), type: 'png' }]).width, 760); assert.equal(imageSize(Buffer.from('x')), null);
});
