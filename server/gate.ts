import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { sessionsDir } from './sessions.ts';

export type Verdict = { allow: true; input?: Record<string, unknown> } | { allow: false; reason: string };
export type Gate = (tool: string, input: Record<string, any>) => Verdict;
const no = (reason: string): Verdict => ({ allow: false, reason });

/** Resolve a path and return it only if it is really inside root (links followed), and not in .git. */
export function inside(root: string, p: string): string | null {
  const full = resolve(root, p);
  let probe = full; const tail: string[] = [];
  while (!existsSync(probe)) { const up = dirname(probe); if (up === probe) return null; tail.unshift(relative(up, probe)); probe = up; }
  const real = join(realpathSync.native(probe), ...tail);
  const rel = relative(realpathSync.native(root), real);
  if (rel.startsWith('..') || isAbsolute(rel) || /[:]/.test(rel)) return null;
  if (rel.split(/[\\/]/).some((s) => s.toLowerCase().replace(/[. ]+$/, '') === '.git')) return null;
  return full;
}

const FILE_TOOLS: Record<string, string> = { Read: 'file_path', Write: 'file_path', Edit: 'file_path', Glob: 'path', Grep: 'path' };

/** Tools of the user's Vertex Forge an agent may use. Left out on purpose: running code, app settings, other tabs, plugins, sharing. */
export const VF_TOOLS = new Set(`add_modifier apply_modifiers apply_transforms boolean check_mesh collection_create collection_list collection_move collection_set
create_box create_mesh create_primitive delete_objects duplicate_object export find_faces frame get_camera get_mesh_data get_object get_scene_info import
join_objects link_objects list_modifiers material_add material_assign material_library_list material_library_apply material_list material_remove material_set
material_types mesh_edit move_modifier nudge_coplanar online_textures_search online_texture_apply open_project origin_to_geometry raycast raycast_down
car_blueprint_load car_blueprint_set_view car_character_line car_check_fit car_curve_get car_curve_set car_curves_extract car_cut_panels car_info car_loft car_setup
recompute_normals_region redo remove_modifier rename_object render_view roblox_check roblox_set_collision roblox_set_material save_project select set_camera
set_material set_modifier set_shading set_transform set_visibility snap_boundary undo unlink_objects uv_bake uv_place vertex_color_paint
batch check_model edit_vertices measure mirror_half render_views smooth_area view_delete view_list view_save
check_patch check_views lay_patch mark_intended reduce_mesh collection_delete make_lattice_cage new_scene`.split(/\s+/));

/** Allowed as a step of a batch, whose own description names them. Not offered on their own: every tool on that list costs usage. */
const VF_STEPS = new Set('make_decal list_links list_lights create_light set_light set_props'.split(' '));

/** The Reviewer looks and measures but changes nothing. */
export const VF_LOOK = new Set('check_mesh check_model check_patch check_views find_faces frame get_camera get_mesh_data get_object get_scene_info material_list measure raycast raycast_down render_view render_views roblox_check set_camera view_list'.split(' '));

/** What the installed Vertex Forge can do. Older versions lack the tools that do many things in one call. */
function vfNames(mcpServer: string): string[] { try { return JSON.parse(readFileSync(join(dirname(mcpServer), 'commands.json'), 'utf8')).map((c: { name: string }) => c.name); } catch { return []; } }
const vfHas = (names: string[]) => (mcpServer: string) => { const l = vfNames(mcpServer); return names.every((n) => l.includes(n)); };
export const vfDoesMany = vfHas(['batch', 'measure', 'check_model', 'render_views']);
/** Newer still: it lays patches on surfaces, looks for slits and carries on with a long batch by itself. */
export const vfLaysPatches = vfHas(['lay_patch', 'check_patch', 'check_views', 'reduce_mesh', 'mark_intended']);
/** Settings of a Vertex Forge tool that name a file or a link, whatever the tool is. */
const FILE = /(^|_)(path|dir|file)$/i, LINK = /(^|_)url$/i;
const namesFile = (v: unknown): boolean => !!v && typeof v === 'object' && Object.entries(v).some(([k, x]) => (!Array.isArray(v) && (FILE.test(k) || LINK.test(k))) || namesFile(x));

/** Vertex Forge tools agents never get to see. The gate refuses them anyway; hiding them saves usage and wasted tries. */
export function hiddenVfTools(mcpServer: string, allowed = VF_TOOLS): string[] {
  return [...vfNames(mcpServer), /* none: then only the fixed ones are hidden */ ...VF_TOOLS, 'execute_js', 'run_command', 'list_commands', 'screenshot', 'instance_create', 'instance_list', 'instance_close', 'instance_show', 'app_window', 'app_update']
    .filter((n, i, all) => !allowed.has(n) && all.indexOf(n) === i).map((n) => `mcp__vertex-forge__${n}`);
}

/** Everything an agent does passes through here; anything not listed is refused. */
export function makeGate(root: string, o: { write: boolean; vfTab?: string; vfTools?: Set<string>; read?: string[] }): Gate {
  // Folders outside the project that may be looked at but never changed, such as the pictures of a saved style.
  const readable = (p: string) => (o.read ?? []).filter((r) => existsSync(r)).map((r) => inside(r, resolve(root, p))).find(Boolean) ?? null;
  // Claude Code saves an answer that is too long for the conversation here and tells the agent to read it there. Only this folder's own.
  const log = join(sessionsDir(), root.replace(/[^a-zA-Z0-9]/g, '-')), saved = (p: string) => { const full = existsSync(log) ? inside(log, resolve(root, p)) : null; return full && /^[^\\/]+[\\/]tool-results([\\/]|$)/.test(relative(log, full)) ? full : null; };
  const refused = (p: unknown, search: boolean) => typeof p !== 'string' ? 'Give the path as text.' : /[\\/]projects[\\/].*\.jsonl$/i.test(p) ? 'Logs of conversations cannot be read. Go by your summary, your notes and the files in your project folder.'
    : /(^|[\\/])\.git([\\/]|$)/i.test(p) ? 'The .git folder cannot be read. The files as they are now are in your project folder.'
    : `Only files inside your project folder can be used: ${root}.${search ? ' Leave path out to search all of it.' : ''}${o.read?.some((r) => existsSync(r)) ? ` You can also read ${o.read.filter((r) => existsSync(r)).slice(0, 6).join(', ')}.` : ''}`;
  let project = ''; // the file this agent's scene was opened from or saved to last
  return (tool, input) => {
    if (tool.startsWith('mcp__app__')) return { allow: true };
    if (tool in FILE_TOOLS) {
      if ((tool === 'Write' || tool === 'Edit') && !o.write) return no('You cannot change files. Create a task for an agent instead.');
      const p = input[FILE_TOOLS[tool]];
      if (p !== undefined && (typeof p !== 'string' || !(inside(root, p) || (tool !== 'Write' && tool !== 'Edit' && (readable(p) || saved(p)))))) return no(refused(p, tool === 'Glob' || tool === 'Grep'));
      for (const k of ['pattern', 'glob']) {
        if (tool === 'Grep' && k === 'pattern') continue;
        if (typeof input[k] === 'string' && (/(^|[\\/{,])\.\.([\\/},]|$)/.test(input[k]) || isAbsolute(input[k]) || /^[a-z]:/i.test(input[k]))) return no('Use a pattern relative to the project folder.');
      }
      return { allow: true };
    }
    const vf = tool.match(/^mcp__vertex-forge__(.+)$/)?.[1];
    if (vf && o.vfTab) {
      if (!(o.vfTools ?? VF_TOOLS).has(vf)) return no(!o.vfTools && VF_STEPS.has(vf) ? `Use "${vf}" as a step of batch.` : `"${vf}" is not available to agents.`);
      const next: Record<string, unknown> = { ...input, instance_id: o.vfTab }; // always the agent's own tab
      if (vf === 'batch') {
        const steps = input.steps ?? (typeof input.job === 'string' ? [] : null); // a long one goes on by itself and is asked for again by its name
        if (!Array.isArray(steps)) return no('Give steps: a list of {tool, params}.');
        const other = steps.map((s: any) => String(s?.tool)).find((n: string) => !(o.vfTools ?? VF_TOOLS).has(n) && (o.vfTools || !VF_STEPS.has(n))); if (other !== undefined) return no(`"${other}" is not available to agents.`);
        for (const [i, s] of steps.entries()) { const k = Object.keys(s?.params ?? {}).find((k) => FILE.test(k) || LINK.test(k)); if (k) return no(`Step ${i + 1} (${s.tool}): a batch cannot use files, so nothing was done. Take this step out and call ${s.tool} on its own for "${k}".`); }
      }
      for (const [k, v] of Object.entries(next)) if (v !== undefined && (LINK.test(k) ? typeof v !== 'string' || !/^data:image\//.test(v) : !FILE.test(k) && namesFile(v))) return no('Files can only be given in the tool\'s own path setting, and links cannot be used.');
      if (next.save_dir !== undefined && !o.write) return no('You cannot write files. Leave save_dir out; the pictures come back to you.');
      for (const k of Object.keys(next).filter((k) => FILE.test(k))) {
        if (next[k] === undefined) continue;
        const full = typeof next[k] === 'string' ? inside(root, next[k] as string) ?? ((k === 'path' && vf.startsWith('car_blueprint_')) || (k === 'photo_path' && vf === 'view_save') ? readable(next[k] as string) : null) : null;
        if (!full) return no(`${k} must be a path inside ${root}.${typeof next[k] === 'string' && readable(next[k] as string) ? ' Bring a copy of that picture into your project folder first.' : ''}`);
        next[k] = full;
      }
      if (vf === 'save_project' && !next.path && project) next.path = project;
      if (['export', 'save_project', 'import', 'open_project'].includes(vf) && !next.path) return no(`Give path: a file inside your project folder, such as ${vf === 'save_project' || vf === 'open_project' ? 'Assets/Source/Name.vforge' : 'Assets/Models/Name.glb'}.`);
      if (vf === 'save_project' || vf === 'open_project') project = next.path as string; else if (vf === 'new_scene') project = ''; // an empty scene never goes over the file by itself
      return { allow: true, input: next };
    }
    return no(`The tool ${tool} is not available.`);
  };
}
