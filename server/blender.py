"""Runs inside a hidden Blender, one per agent. Takes one JSON request per line and answers with one line.
Agents' code gets modeling only: no files, no internet, no other programs, no settings. Files are opened and written here, at paths the app checked."""
import ast, builtins, io, json, math, os, sys, traceback
import bpy, bmesh, mathutils
from mathutils import Vector

answers = os.fdopen(os.dup(1), 'w', encoding='utf-8', newline='\n')
os.dup2(2, 1)  # whatever Blender itself prints does not get between the answers

# ------------------------------------------------------------------ what agents' code may do
class Refused(Exception): pass
MODULES = {'bmesh': bmesh, 'mathutils': mathutils, 'math': math}
for _m in ('random', 'colorsys', 'itertools'): MODULES[_m] = __import__(_m)
OPS = {'mesh', 'object', 'curve', 'curves', 'surface', 'transform', 'uv', 'material', 'armature', 'pose', 'lattice', 'mball', 'view3d', 'geometry'}
BAD_OP = ('import', 'export', 'save', 'load', 'external', 'bake', 'script', 'file', 'drop', 'append', 'paste', 'preset')
BAD_ATTR = ('filepath', 'file_path', 'directory', 'base_path', 'driver', 'script', 'handler', 'librar', 'preferences', 'expression', 'text_editor')
BAD_NAME = {'load', 'save', 'save_render', 'texts', 'write', 'unpack', 'unpack_all', 'pack', 'reload', 'execute', 'invoke', 'as_module', 'mro', 'user_clear', 'filename', 'load_from', 'temp_data', 'sounds', 'movieclips', 'window_manager', 'keyconfigs', 'app', 'utils', 'msgbus'}

def fine(name):
    low = name.lower()
    if name.startswith('_') or low in BAD_NAME or any(b in low for b in BAD_ATTR) or low.startswith(('gi_', 'cr_', 'ag_', 'tb_', 'f_', 'co_', 'func_')): raise Refused(f'"{name}" is not available. This is for modeling only: no files, scripts, drivers or settings.')
    return name

class Some:
    """Shows only the listed parts of something of Blender."""
    __slots__ = ('_get',)
    def __init__(self, get): object.__setattr__(self, '_get', get)
    def __getattr__(self, name): return object.__getattribute__(self, '_get')(name)
    def __setattr__(self, name, value): raise Refused('That cannot be changed.')

def op_group(group):
    if group not in OPS: raise Refused(f'bpy.ops.{group} is not available. Use the tools blender_open, blender_look and blender_export for files and pictures.')
    real = getattr(bpy.ops, group)
    def one(name):
        if name.startswith('_') or any(b in name for b in BAD_OP): raise Refused(f'bpy.ops.{group}.{name} is not available.')
        op = getattr(real, name)
        def run(*a, **k):
            if any(b in x.lower() for x in k for b in ('filepath', 'directory', 'filename')): raise Refused('Files cannot be given here.')
            return op(*a, **k)
        return run
    return Some(one)
def a_type(name):
    if '_' in name: raise Refused(f'bpy.types.{name} is not available.')
    return getattr(bpy.types, name)
def of_bpy(name):
    if name == 'ops': return Some(op_group)
    if name == 'types': return Some(a_type)
    if name == 'data': return bpy.data
    if name == 'context': return bpy.context
    raise Refused(f'bpy.{name} is not available. There is bpy.data, bpy.context, bpy.ops and bpy.types.')
BPY = Some(of_bpy); MODULES['bpy'] = BPY

def bring(name, globals=None, locals=None, fromlist=(), level=0):
    top = name.split('.')[0]
    if level or top not in MODULES: raise Refused(f'import {name} is not available. There is bpy, bmesh, mathutils, math, random, colorsys and itertools.')
    for part in name.split('.')[1:]: fine(part)
    if top != 'bpy':
        __import__(name)
        if fromlist and '.' in name: return sys.modules[name]
    elif name != 'bpy': raise Refused('Use "import bpy".')
    return MODULES[top]
out = io.StringIO()
def tell(*a, sep=' ', end='\n', **_):
    if out.tell() < 20000: out.write(sep.join(str(x) for x in a) + end)
SAFE = {n: getattr(builtins, n) for n in '''abs all any bool bytes callable chr complex dict divmod enumerate filter float format frozenset hash int isinstance issubclass iter len list map max min next ord pow range repr reversed round set slice sorted str sum tuple zip
True False None Exception ValueError TypeError KeyError IndexError RuntimeError ZeroDivisionError AttributeError StopIteration AssertionError ReferenceError NameError ArithmeticError LookupError'''.split()}
SAFE.update(print=tell, __import__=bring, getattr=lambda o, n, *d: getattr(o, fine(n), *d), hasattr=lambda o, n: hasattr(o, fine(n)), setattr=lambda o, n, v: setattr(o, fine(n), v))

def check(code):
    tree = ast.parse(code, 'your code')
    for n in ast.walk(tree):
        if isinstance(n, ast.Attribute): fine(n.attr)
        elif isinstance(n, ast.Name) and n.id.startswith('__'): fine(n.id)
        elif isinstance(n, (ast.ClassDef, ast.Match, ast.AsyncFunctionDef, ast.Global)): raise Refused('Use plain functions and statements: no classes, match, async or global.')
        elif isinstance(n, ast.FunctionDef) and n.name.startswith('__'): fine(n.name)
        elif isinstance(n, ast.arg) and n.arg.startswith('__'): fine(n.arg)
        elif isinstance(n, ast.alias):
            for p in n.name.split('.') + ([n.asname] if n.asname else []): fine(p)
    return compile(tree, 'your code', 'exec')

# ------------------------------------------------------------------ the scene
space = {}
def fresh(): space.clear(); space.update(__builtins__=SAFE, bpy=BPY, bmesh=bmesh, mathutils=mathutils, Vector=Vector, math=math)
def clear():
    bpy.ops.wm.read_factory_settings(use_empty=False)
    for o in list(bpy.data.objects): bpy.data.objects.remove(o)
    for c in list(bpy.data.collections): bpy.data.collections.remove(c)
    bpy.data.orphans_purge(do_recursive=True)
    s = bpy.context.scene; s.unit_settings.system = 'METRIC'; s.unit_settings.scale_length = 1; fresh()
def object_mode():
    if bpy.context.view_layer.objects.active and bpy.context.mode != 'OBJECT':
        with view(): bpy.ops.object.mode_set(mode='OBJECT')
def view():
    for w in bpy.context.window_manager.windows:
        for a in w.screen.areas:
            if a.type == 'VIEW_3D':
                r = next(r for r in a.regions if r.type == 'WINDOW'); return bpy.context.temp_override(window=w, area=a, region=r)
    return bpy.context.temp_override()
SOLID = {'MESH', 'CURVE', 'SURFACE', 'FONT', 'META'}
def solids(names=None):
    l = [o for o in bpy.context.scene.objects if o.type in SOLID and not o.hide_render and o.visible_get()]
    if names:
        missing = [n for n in names if n not in bpy.context.scene.objects]
        if missing: raise Refused(f'There is no object called {missing[0]}.')
        l = [o for o in l if o.name in names]
    return l
def corners(objects):
    dg = bpy.context.evaluated_depsgraph_get(); pts = []
    for o in objects: e = o.evaluated_get(dg); pts += [e.matrix_world @ Vector(c) for c in e.bound_box]
    return pts
def info(names=None, faults=True):
    object_mode(); dg = bpy.context.evaluated_depsgraph_get(); lines, total = [], 0
    objects = solids(names)
    for o in objects[:200]:
        e = o.evaluated_get(dg); m = e.to_mesh(); m.calc_loop_triangles(); tris = len(m.loop_triangles); total += tris; notes = []
        if faults:
            b = bmesh.new(); b.from_mesh(m)
            openn = sum(1 for x in b.edges if len(x.link_faces) == 1); many = sum(1 for x in b.edges if len(x.link_faces) > 2); loose = sum(1 for x in b.verts if not x.link_faces); thin = sum(1 for f in b.faces if f.calc_area() < 1e-9)
            for n, w in ((openn, 'open edges'), (many, 'edges shared by more than two faces'), (loose, 'loose points'), (thin, 'faces without area')):
                if n: notes.append(f'{n} {w}')
            if not openn and not many and b.faces and b.calc_volume(signed=True) < 0: notes.append('faces point inward')
            b.free()
        e.to_mesh_clear()
        if tris > 20000: notes.append('OVER the limit of 20,000 triangles')
        if min(o.scale) < 0: notes.append('mirrored scale')
        p = corners([o]); lo = [min(q[i] for q in p) for i in range(3)]; hi = [max(q[i] for q in p) for i in range(3)]; f = lambda v: '(' + ', '.join(f'{x:.3f}' for x in v) + ')'
        lines.append(f'{o.name}: {tris} triangles, from {f(lo)} to {f(hi)}, pivot {f(o.matrix_world.translation)}, materials {", ".join(s.material.name for s in o.material_slots if s.material) or "none"}' + (f'. Check: {"; ".join(notes)}' if notes else ''))
    if len(objects) > 200: lines.append(f'and {len(objects) - 200} more')
    if not objects: return 'The scene has no visible objects.'
    p = corners(objects); d = [max(q[i] for q in p) - min(q[i] for q in p) for i in range(3)]
    return f'{len(objects)} objects, {total} triangles. Size {d[0]:.3f} x {d[1]:.3f} x {d[2]:.3f} m ({d[0]/.28:.1f} x {d[1]/.28:.1f} x {d[2]/.28:.1f} studs).\n' + '\n'.join(lines)

SIDES = {'front': (0, 1, 0), 'back': (0, -1, 0), 'left': (-1, 0, 0), 'right': (1, 0, 0), 'top': (0, .001, 1), 'bottom': (0, .001, -1), 'front-left': (-.8, 1, .55), 'front-right': (.8, 1, .55), 'back-left': (-.8, -1, .55), 'back-right': (.8, -1, .55)}
def look(file, side='front-right', camera=None, target=None, objects=None, width=900, height=700, transparent=False):
    object_mode(); shown = solids(objects)
    if not shown: raise Refused('There is nothing to look at.')
    s, made = bpy.context.scene, []; r = s.render; hidden = [o for o in s.objects if o not in shown and not o.hide_render]
    keep = [(x, k, getattr(x, k)) for x, k in ((s, 'camera'), (s, 'world'), (s, 'use_nodes'), (r, 'engine'), (r, 'film_transparent'), (r, 'resolution_x'), (r, 'resolution_y'), (r, 'resolution_percentage'), (r, 'filepath'), (r, 'use_compositing'), (r, 'use_sequencer'), (s.view_settings, 'view_transform'))] + [(r.image_settings, k, getattr(r.image_settings, k)) for k in ('file_format', 'color_mode')] + [(m, 'use_backface_culling', m.use_backface_culling) for m in bpy.data.materials]
    world = None
    try:
        for o in hidden: o.hide_render = True
        for m in bpy.data.materials: m.use_backface_culling = True  # Roblox does not draw the inside of a face either
        data = bpy.data.cameras.new('look'); cam = bpy.data.objects.new('look', data); s.collection.objects.link(cam); made.append((cam, data)); data.clip_start, data.clip_end, data.lens = .005, 5000, 60
        pts = corners(shown); mid = sum(pts, Vector()) / len(pts); r.resolution_x, r.resolution_y, r.resolution_percentage = width, height, 100
        aim = Vector(target) if target else mid
        if camera: cam.location = Vector(camera); way = aim - cam.location
        else: way = -Vector(SIDES[side])
        if way.length < 1e-6: raise Refused('camera and target are the same point.')
        cam.rotation_mode = 'QUATERNION'; cam.rotation_quaternion = way.to_track_quat('-Z', 'Y')
        if not camera:
            bpy.context.view_layer.update(); at, _ = cam.camera_fit_coords(bpy.context.evaluated_depsgraph_get(), [c for p in pts for c in p]); at = Vector(at); cam.location = at - way.normalized() * ((mid - at).length * .07)
        turn = cam.rotation_quaternion
        for power, d in ((2.7, (-.6, -.7, -1)), (1.1, (.9, -.1, -.6)), (1.0, (0, .6, .5))):
            l = bpy.data.lights.new('look', 'SUN'); l.energy = power; l.angle = .15; o = bpy.data.objects.new('look', l); o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = (turn @ Vector(d)).to_track_quat('-Z', 'Y'); s.collection.objects.link(o); made.append((o, l))
        world = bpy.data.worlds.new('look'); world.use_nodes = True; bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND'); bg.inputs[0].default_value = (.42, .46, .52, 1); bg.inputs[1].default_value = .65
        s.camera, s.world, s.use_nodes = cam, world, False; r.film_transparent, r.use_compositing, r.use_sequencer = transparent, False, False; s.view_settings.view_transform = 'Standard'
        for e in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE', 'BLENDER_WORKBENCH'):
            try: r.engine = e; break
            except TypeError: pass
        r.image_settings.file_format, r.image_settings.color_mode, r.filepath = 'PNG', 'RGBA' if transparent else 'RGB', file
        bpy.ops.render.render(write_still=True)
    finally:
        for o, d in made: bpy.data.objects.remove(o); (bpy.data.cameras if isinstance(d, bpy.types.Camera) else bpy.data.lights).remove(d)
        for x, k, v in keep: 
            try: setattr(x, k, v)
            except (TypeError, AttributeError): pass
        if world: bpy.data.worlds.remove(world)
        for o in hidden: o.hide_render = False
    return 'Seen from ' + (f'{list(camera)}' if camera else side)

def run(code):
    program = check(code); out.seek(0); out.truncate(); problem = ''
    try:
        with view(): exec(program, space)
    except Exception as e:
        line = next((f.lineno for f in reversed(traceback.extract_tb(e.__traceback__)) if f.filename == 'your code'), None)
        problem = f'{type(e).__name__}: {e}' + (f' (line {line}; the lines before it did take effect)' if line else '')
    said = out.getvalue()
    if problem: raise Refused((said + '\n' if said else '') + problem)
    return (said + '\n' if said else '') + info(faults=False).split('\n')[0]
def keep(file): object_mode(); bpy.ops.wm.save_as_mainfile(filepath=file, copy=True, compress=True)
STUD = .28  # scenes are in metres, a .glb for Roblox is in studs, the same as from Vertex Forge
def resize(roots, by):
    for o in roots: o.matrix_world = mathutils.Matrix.Scale(by, 4) @ o.matrix_world
    bpy.context.view_layer.update()
def opening(file, add=False):
    if file.lower().endswith('.blend'): bpy.ops.wm.open_mainfile(filepath=file, load_ui=False, use_scripts=False); fresh()
    else:
        if not add: clear()
        before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=file); resize([o for o in bpy.data.objects if o not in before and not o.parent], STUD)
    return info()
def export(glb, blend):
    object_mode(); objects = solids()
    if not objects: raise Refused('There is nothing to export.')
    for o in bpy.context.view_layer.objects: o.select_set(o in objects)
    keep(blend); report = info(); roots = [(o, o.matrix_basis.copy()) for o in bpy.context.scene.objects if not o.parent]; resize([o for o, _ in roots], 1 / STUD)
    try: bpy.ops.export_scene.gltf(filepath=glb, export_format='GLB', use_selection=True, export_apply=True, export_yup=True, export_cameras=False, export_lights=False, export_animations=False)
    finally:
        for o, m in roots: o.matrix_basis = m
        bpy.context.view_layer.update()
    return report

clear()
DO = {'run': run, 'look': look, 'info': info, 'keep': keep, 'open': opening, 'export': export}
def answer(v): answers.write(json.dumps(v) + '\n'); answers.flush()
answer({'ready': bpy.app.version_string})
for line in sys.stdin:
    q = json.loads(line)
    try: answer({'id': q['id'], 'ok': DO[q['do']](**q['with'])})
    except Refused as e: answer({'id': q['id'], 'error': str(e)[:6000]})
    except SyntaxError as e: answer({'id': q['id'], 'error': f'SyntaxError: {e.msg} (line {e.lineno}). Nothing was run.'})
    except Exception as e: traceback.print_exc(); answer({'id': q['id'], 'error': f'{type(e).__name__}: {e}'[:3000]})
