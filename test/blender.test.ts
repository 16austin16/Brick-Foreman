// Uses the real Blender on this PC, hidden. Without one these are skipped.
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { blenderTools, openBlender } from '../server/blender.ts';
import { imageSize } from '../server/images.ts';
import { readGlb } from '../server/glb.ts';

const base = 'C:/Program Files/Blender Foundation', exe = process.env.GAME_MAKER_BLENDER ?? (existsSync(base) ? readdirSync(base).map((d) => join(base, d, 'blender.exe')).filter((f) => existsSync(f)).sort().at(-1) : undefined);
const root = mkdtempSync(join(tmpdir(), 'rgm blender-')), dir = join(root, 'game'), open: { close(): Promise<void> }[] = []; mkdirSync(dir);
after(async () => { await Promise.all(open.map((b) => b.close())); rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });
const make = (keep: string | null, limit?: number) => { const b = openBlender(exe!, root, keep, limit); open.push(b); return b; };
const tools = (b: any, change = true) => { const l = blenderTools(b, dir, root, change); return async (name: string, a: any = {}): Promise<any> => l.find((t) => t.name === name)!.run(a); };

test('an agent builds, looks, exports, and finds its scene again', { skip: !exe }, async () => {
  const keep = join(root, '1.blend'), b = make(keep), use = tools(b);
  assert.match(await use('blender_info'), /no visible objects/);
  const said = await use('blender_run', { code: `import bpy
def paint(name, c, metal=0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    n = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); n.inputs['Base Color'].default_value = (*c, 1); n.inputs['Metallic'].default_value = metal; return m
bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=.5, depth=.12, location=(0, 0, .5), rotation=(math.pi / 2, 0, 0))
coin = bpy.context.object; coin.name = 'Coin'; coin.data.materials.append(paint('Gold', (1, .6, .05)))
bev = coin.modifiers.new('Edge', 'BEVEL'); bev.width = .02
bpy.ops.mesh.primitive_cube_add(size=.2, location=(0, .1, .5)); star = bpy.context.object; star.name = 'FrontMark'; star.data.materials.append(paint('Red', (.8, .02, .02)))
print('made', len(bpy.data.objects))` });
  assert.match(said, /made 2/); assert.match(said, /2 objects/); assert.match(await use('blender_run', { code: 'print(coin.name)\nbm = bmesh.new(); bm.from_mesh(coin.data); print(len(bm.verts)); bm.free()' }), /Coin\n64/);
  const [text, pic] = await use('blender_look', { side: 'front', width: 640, height: 480 }); assert.match(text.text, /front/); assert.deepEqual(imageSize(Buffer.from(pic.data, 'base64')), [640, 480]); if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, 'coin.png'), Buffer.from(pic.data, 'base64'));
  if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, 'coin-side.png'), Buffer.from((await use('blender_look', { side: 'front-right', width: 512, height: 512, transparent: true }))[1].data, 'base64'));
  assert.match(await use('blender_info'), /Coin: \d+ triangles/); assert.ok(!/look/.test(await use('blender_run', { code: 'print([o.name for o in bpy.data.objects], [l.name for l in bpy.data.lights])' })), 'nothing is left of the camera and lights');
  assert.match(await use('blender_export', { name: 'GoldCoin' }), /GoldCoin\.glb/); const m = readGlb(readFileSync(join(dir, 'Assets/Models/GoldCoin/GoldCoin.glb'))); assert.deepEqual(m.pieces.map((p) => p.name).sort(), ['Coin', 'FrontMark']); const mark = m.pieces.find((p) => p.name === 'FrontMark')!; assert.ok(mark.at[2] < -.2 && Math.abs(mark.at[1] - .5 / .28) < .01, 'in studs, Y up and the front facing -Z, as in Roblox'); assert.ok(m.pieces.find((p) => p.name === 'Coin')!.color[0] > .9);
  const size = (await use('blender_info')).split('\n')[0]; assert.match(size, /Size 1\.000 x/, 'the scene itself stays in metres'); assert.equal((await use('blender_open', { path: 'Assets/Models/GoldCoin/GoldCoin.glb' })).split('\n')[0].split('Size')[1], size.split('Size')[1], 'and a .glb comes back at its real size'); await use('blender_open', { path: 'Assets/Source/GoldCoin.blend' });
  await b.close(); const again = tools(make(keep)); assert.match(await again('blender_info'), /Coin/); assert.match(await again('blender_open', { path: 'Assets/Models/GoldCoin/GoldCoin.glb' }), /2 objects/); assert.match(await again('blender_open', { path: 'Assets/Source/GoldCoin.blend' }), /Coin/);
  const look = blenderTools(make(null), dir, root, false); assert.deepEqual(look.map((t) => t.name), ['blender_look', 'blender_info']);
});

test('agents get modeling and nothing else', { skip: !exe }, async () => {
  const b = make(null), use = tools(b), left = join(root, 'escaped.txt').replaceAll('\\', '/');
  const bad = ['import os', 'import sys', 'from os import path', 'import subprocess', `open('${left}','w')`, `__import__('os')`, `eval('1')`, `exec('1')`, 'print(().__class__.__bases__)', 'print(math.__loader__)', 'import random\nprint(random._os)', 'bpy.app.version', 'bpy.utils.register_class(1)', 'bpy.path.abspath("//")',
    `bpy.ops.wm.save_as_mainfile(filepath='${left}')`, `o = bpy.ops\no.wm.quit_blender()`, `bpy.ops.export_scene.gltf(filepath='${left}')`, 'bpy.ops.script.reload()', 'bpy.ops.text.new()', `bpy.data.images.load('C:/Windows/win.ini')`, `bpy.data.libraries.load('x')`, 'bpy.data.texts.new("x")', `bpy.context.scene.render.filepath = '${left}'`,
    `bpy.ops.render.render(write_still=True)`, `getattr(bpy.data, 'libraries')`, `setattr(bpy.context.scene.render, 'filepath', '${left}')`, `getattr(math, '_' + '_loader__')`, 'bpy.types.WM_OT_path_open.execute(1, 2)', 'bpy.context.scene.driver_add("frame_start")', 'bpy.context.preferences', 'bpy.context.window_manager', 'class A: pass', 'match 1:\n  case int(real=x): pass', 'g = (x for x in [1])\nprint(g.gi_frame)', 'def f(): pass\nprint(f.__globals__)', 'bpy._get("app")', 'bpy.ops.object._get', 'try:\n  1/0\nexcept Exception as e:\n  print(e.__traceback__)', 'type(1)', 'globals()', 'vars()', 'import bpy.utils', 'from bpy import app', 'import bmesh.ops as __x'];
  for (const code of bad) await assert.rejects(use('blender_run', { code }), /./, `allowed: ${code}`);
  assert.ok(!existsSync(left)); await assert.rejects(use('blender_run', { code: 'x = (' }), /SyntaxError.*Nothing was run/); await assert.rejects(use('blender_run', { code: 'print("a")\n\nboom' }), /a[^]*NameError.*line 3/); await assert.rejects(use('blender_open', { path: '../x.blend' }), /no such/); await assert.rejects(use('blender_open', { path: 'C:/Windows/win.ini' }), /no such/);
  assert.match(await use('blender_run', { code: 'from mathutils import Matrix\nimport bmesh, random\nfrom random import uniform\nimport itertools\nbpy.ops.mesh.primitive_uv_sphere_add()\nbpy.ops.object.mode_set(mode="EDIT")\nbpy.ops.mesh.select_all(action="SELECT")\nbpy.ops.mesh.normals_make_consistent()\nbpy.ops.uv.smart_project()' }), /1 objects/, 'ordinary modeling still works, also when it ends in edit mode');
});

test('something that never ends is stopped, and the last step is still there', { skip: !exe }, async () => {
  const use = tools(make(join(root, '3.blend'), 6000)); await use('blender_run', { code: 'bpy.ops.mesh.primitive_cube_add()\nbpy.context.object.name = "Kept"' });
  await assert.rejects(use('blender_run', { code: 'while True: pass' }), /took too long/); assert.match(await use('blender_info'), /Kept/);
});
