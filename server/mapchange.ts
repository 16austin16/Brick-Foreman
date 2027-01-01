// Changes to a game's map (terrain, buildings), handed in as files. A file is a small Luau program that returns a list of steps.
// It runs outside Roblox, so what reaches Studio is only data, checked here and carried out by map-apply.luau.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { inside } from './gate.ts';
import { runLuau } from './luau.ts';
import { turned } from './studio.ts';

export const MAPS = 'Assets/MapChanges';
export const isMap = (path: string) => path.startsWith(`${MAPS}/`) && !path.slice(MAPS.length + 1).includes('/') && /\.luau$/i.test(path);
const FILE = /^\d{2,3}-[A-Za-z0-9_-]{1,50}\.luau$/, GROUND = 'Asphalt Basalt Brick Cobblestone Concrete CrackedLava Glacier Grass Ground Ice LeafyGrass Limestone Mud Pavement Rock Salt Sand Sandstone Slate Snow WoodPlanks Water Air'.split(' ');
const SOLID = 'Plastic SmoothPlastic Neon Wood WoodPlanks Marble Slate Concrete Granite Brick Pebble Cobblestone Rock Sandstone Basalt CrackedLava Limestone Pavement CorrodedMetal DiamondPlate Foil Metal Grass LeafyGrass Sand Fabric Snow Mud Ground Asphalt Salt Ice Glacier Glass ForceField Cardboard Carpet CeramicTiles ClayRoofTiles RoofShingles Leather Plaster Rubber'.split(' ');
/** How things load and lose detail, by what can have it. Roblox lets Studio change these, but no script of the game. */
const LOADS: Record<string, string[]> = { LevelOfDetail: ['Automatic', 'StreamingMesh', 'Disabled', 'SLIM'], ModelStreamingMode: ['Default', 'Atomic', 'Persistent', 'PersistentPerPlayer', 'Nonatomic'], RenderFidelity: ['Automatic', 'Precise', 'Performance'] };
/** The same for the whole world. null: a distance. StreamingEnabled is true or false; Roblox's reference says no script can change it, but Studio lets a plugin. */
const WORLD: Record<string, string[] | null> = { StreamingTargetRadius: null, StreamingMinRadius: null, StreamingIntegrityMode: ['Default', 'Disabled', 'MinimumRadiusPause', 'PauseOutsideLoadedArea'], StreamOutBehavior: ['Default', 'LowMemory', 'Opportunistic'], PredictiveStreamingMode: ['Default', 'Enabled', 'Disabled'], StreamingEnabled: null };
const SETS = `Color, Material, Transparency, Reflectance, CanCollide, CastShadow, Size, Name, ${Object.keys(LOADS).join(', ')}`;
/** What a light can be told, and which lights know it. */
const LIGHT: Record<string, string[]> = { Color: ['Point', 'Spot', 'Surface'], Brightness: ['Point', 'Spot', 'Surface'], Range: ['Point', 'Spot', 'Surface'], Shadows: ['Point', 'Spot', 'Surface'], Enabled: ['Point', 'Spot', 'Surface'], Angle: ['Spot', 'Surface'], Face: ['Spot', 'Surface'] }, FACES = ['Top', 'Bottom', 'Left', 'Right', 'Front', 'Back'];
/** Names the app itself and Roblox keep for themselves. */
const OURS = /^(GameMaker|BrickForeman|RBX)/i;
/** Where a map change may reach. What is in the last two shows only when the game brings it into the world. */
const ROOTS = ['Workspace', 'ServerStorage', 'ReplicatedStorage'], ELSEWHERE = ['ServerScriptService', 'ReplicatedFirst', 'StarterGui', 'StarterPack', 'StarterPlayer', 'Lighting', 'SoundService', 'Players', 'Teams'];
export interface MapChange { name: string; key: string; about: string; changes: any[]; /** In words, for the owner. */ says: string }

/** Turns a table into JSON inside the sandbox. */
const JSON_OUT = `local function out(v, deep)
	if deep > 12 then error("too deeply nested", 0) end
	local t = type(v)
	if t == "number" then if v ~= v or v == math.huge or v == -math.huge then error("a number is not a real number", 0) end return string.format("%.7g", v)
	elseif t == "boolean" then return tostring(v)
	elseif t == "string" then return '"' .. string.gsub(v, '[%c"\\\\]', function(c) return string.format("\\\\u%04x", string.byte(c)) end) .. '"'
	elseif t == "vector" then return "[" .. out(v.x, 0) .. "," .. out(v.y, 0) .. "," .. out(v.z, 0) .. "]"
	elseif t ~= "table" then error("a " .. t .. " cannot be part of what it returns", 0) end
	local parts = {}
	if #v > 0 or next(v) == nil then for i = 1, #v do parts[i] = out(v[i], deep + 1) end return "[" .. table.concat(parts, ",") .. "]" end
	for k, x in v do table.insert(parts, out(tostring(k), 0) .. ":" .. out(x, deep + 1)) end
	return "{" .. table.concat(parts, ",") .. "}"
end
`, MARK = '@@map@@';

/** The file and everything it asks for by name, wherever in the project that is. */
export function needs(dir: string, first: string) {
  const out = new Map<string, string>(), add = (p: string, from: string) => {
    const full = [p, `${p}.luau`, `${p}.lua`].map((x) => inside(dir, join(dir, x))).find((f) => f && statSync(f, { throwIfNoEntry: false })?.isFile()); if (!full) throw new Error(`${from} needs ${p}, which is not in the project. Give paths from the project folder.`);
    const path = relative(dir, full).replaceAll('\\', '/'); if (out.has(path)) return; if (out.size >= 60) throw new Error(`${first} needs too many files`);
    const text = readFileSync(full, 'utf8'); if (text.length > 5e6) throw new Error(`${path} is too large`); out.set(path, text);
    if (/\.luau?$/i.test(path)) for (const m of text.matchAll(/\b(?:require|read)\s*\(?\s*["']([^"'\n]+)["']/g)) add(m[1].replace(/^\.\//, ''), path);
  };
  add(first, first); return [...out].map(([path, text]) => ({ path, text }));
}

const list = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** Only known steps with sensible numbers get through; whatever else is in there is an error, so nothing is silently left out. */
export function checkMap(file: string, v: any): { about: string; changes: any[]; says: string } {
  const top = (why: string): never => { throw new Error(`${file}: ${why}`); };
  if (!v || typeof v !== 'object' || typeof v.about !== 'string' || !v.about.trim() || !Array.isArray(v.changes)) top('must return { about = "one sentence for the owner", changes = { ... } }');
  if (!v.changes.length) top('has no changes'); if (v.changes.length > 5000) top(`has ${v.changes.length} changes; 5000 is the most`);
  let cells = 0, volume = 0; const count: Record<string, number> = {};
  const changes = v.changes.map((c: any, i: number) => {
    const bad = (why: string): never => top(`change ${i + 1}${typeof c?.op === 'string' ? ` (${c.op})` : ''}: ${why}`); if (!c || typeof c !== 'object' || Array.isArray(c)) bad('must be a table with "op"');
    const num = (x: unknown, most = 50_000): x is number => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) <= most, three = (x: unknown, most?: number): x is number[] => Array.isArray(x) && x.length === 3 && x.every((y) => num(y, most));
    const only = (...keys: string[]) => { const x = Object.keys(c).find((k) => k !== 'op' && !keys.includes(k)); if (x) bad(`does not know "${x}"; there are ${keys.join(', ')}`); };
    const spot = (k: string): number[] => three(c[k]) ? c[k] : bad(`"${k}" is { x, y, z } in studs`), size = (most = 2048): number[] => three(c.size, most) && c.size.every((x: number) => x > 0) ? c.size : bad(`"size" is { x, y, z } in studs, each above 0 and at most ${most}`);
    const cf = () => { const t = c.turn ?? 0; if (!num(t) && !three(t)) bad('"turn" is degrees around the up axis, or { x, y, z } degrees'); return [...spot('at'), ...turned(num(t) ? [0, t, 0] : t)]; };
    const one = (x: unknown, from: string[], k = 'material'): string => typeof x === 'string' && from.includes(x) ? x : bad(`"${k}" is one of ${from.join(', ')}`);
    const path = () => { const p = typeof c.path === 'string' ? c.path.split('.') : c.path; if (!Array.isArray(p) || !p.every((x) => typeof x === 'string' && x)) bad('"path" is like "Workspace.City.Tower", or a list of names when a name has a dot in it'); if (ELSEWHERE.includes(p[0])) bad(`cannot reach ${p[0]}; a path starts with ${ROOTS.join(', ')}`); const root = ROOTS.includes(p[0]) ? p.shift() : 'Workspace'; if (!p.length) bad(`"path" has to name something inside ${root}`); if (c.near !== undefined) spot('near'); return { path: p, ...(root === 'Workspace' ? {} : { root }), ...(c.near ? { near: c.near } : {}) }; };
    const props = (x: any, need = false) => { const o: any = {}; if (!x || typeof x !== 'object' || Array.isArray(x)) bad('"properties" is a table'); for (const [k, y] of Object.entries<any>(x)) {
      if (k === 'Color') o.Color = Array.isArray(y) && y.length === 3 && y.every((n) => num(n, 255) && n >= 0) ? y.map((n) => n / 255) : bad('"Color" is { r, g, b } from 0 to 255'); else if (k === 'Material') o.Material = one(y, SOLID, 'Material');
      else if (k === 'Transparency' || k === 'Reflectance') o[k] = num(y, 1) && y >= 0 ? y : bad(`"${k}" is from 0 to 1`); else if (k === 'CanCollide' || k === 'CastShadow') o[k] = typeof y === 'boolean' ? y : bad(`"${k}" is true or false`);
      else if (k === 'Size') o.Size = three(y, 2048) && y.every((n) => n > 0) ? y : bad('"Size" is { x, y, z }'); else if (k === 'Name') o.Name = typeof y === 'string' && y && y.length <= 100 ? y : bad('"Name" is a text'); else if (LOADS[k]) o[k] = one(y, LOADS[k], k); else bad(`cannot set "${k}"; there are ${SETS}${k in WORLD ? '. Streaming settings of the whole world are set with path = "Workspace"' : ''}`); }
      if (need && !Object.keys(o).length) bad('"properties" is empty'); return o; };
    /** Lights, tags and attributes for the thing itself. */
    const dress = () => {
      const o: any = {};
      if (c.lights !== undefined) { if (!Array.isArray(c.lights) || !c.lights.length || c.lights.length > 20) bad('"lights" is a list of 1 to 20 lights, like { { kind = "Point", Range = 20 } }'); o.lights = c.lights.map((l: any) => {
        if (!l || typeof l !== 'object' || Array.isArray(l)) bad('a light is a table with "kind"'); const kind = one(l.kind, LIGHT.Color, 'kind'), p: any = {}, know = ['kind', 'name', ...(c.op === 'part' ? [] : ['part']), ...(kind === 'Surface' ? [] : ['offset']), ...Object.keys(LIGHT).filter((k) => LIGHT[k].includes(kind))];
        for (const [k, y] of Object.entries<any>(l)) { if (!know.includes(k)) bad(`a ${kind} light does not know "${k}"; there are ${know.join(', ')}`);
          if (k === 'Color') p.Color = Array.isArray(y) && y.length === 3 && y.every((n) => num(n, 255) && n >= 0) ? y.map((n) => n / 255) : bad('"Color" is { r, g, b } from 0 to 255'); else if (k === 'Brightness') p[k] = num(y, 100) && y >= 0 ? y : bad('"Brightness" is from 0 to 100; 1 is usual'); else if (k === 'Range') p[k] = num(y, 60) && y > 0 ? y : bad('"Range" is at most 60 studs');
          else if (k === 'Angle') p[k] = num(y, 180) && y > 0 ? y : bad('"Angle" is at most 180 degrees'); else if (k === 'Face') p[k] = one(y, FACES, 'Face'); else if (k === 'Shadows' || k === 'Enabled') p[k] = typeof y === 'boolean' ? y : bad(`"${k}" is true or false`);
          else if (k === 'offset') { if (!three(y, 2048)) bad('"offset" is { x, y, z } from the middle of the part'); } else if (k !== 'kind' && (typeof y !== 'string' || !y || y.length > 100)) bad(`"${k}" of a light is a text`); }
        return { class: `${kind}Light`, name: l.name ?? `${kind}Light`, ...(l.part ? { part: l.part } : {}), ...(l.offset ? { offset: l.offset } : {}), properties: p }; }); }
      if (c.tags !== undefined) { if (!Array.isArray(c.tags) || !c.tags.length || c.tags.length > 20 || !c.tags.every((t: unknown) => typeof t === 'string' && /^[\w .:-]{1,60}$/.test(t) && !OURS.test(t))) bad('"tags" is a list of names for CollectionService, like { "UpdateSign" }'); o.tags = c.tags; }
      if (c.attributes !== undefined) { const a = c.attributes; if (!a || typeof a !== 'object' || Array.isArray(a) || !Object.keys(a).length || !Object.entries(a).every(([k, y]) => /^\w{1,60}$/.test(k) && !OURS.test(k) && (typeof y === 'boolean' || num(y, 1e15) || typeof y === 'string' && y.length <= 500))) bad('"attributes" is a table of names with a text, a number, or true or false'); o.attributes = a; }
      if (o.lights) count.lights = (count.lights ?? 0) + 1; if (o.tags || o.attributes) count.marks = (count.marks ?? 0) + 1; return o;
    };
    const shelf = () => { if (c.folder === undefined) return {}; if (typeof c.folder !== 'string' || !/^[\w ().-]{1,60}$/.test(c.folder)) bad('"folder" is a name of up to 60 letters, numbers, spaces, dots, dashes or brackets'); return { folder: c.folder }; };
    const all = c.op === 'set' && (c.path === 'Workspace' || (Array.isArray(c.path) && c.path.length === 1 && c.path[0] === 'Workspace')), loads = c.op === 'set' && !all && c.properties && typeof c.properties === 'object' && Object.keys(c.properties).every((k) => LOADS[k]), plain = c.op === 'set' && !all && c.properties === undefined && (c.lights || c.tags || c.attributes), kind = all ? 'world' : loads ? 'loads' : plain ? 'dressed' : c.op;
    count[kind] = (count[kind] ?? 0) + 1;
    switch (c.op) {
      case 'fill': { only('shape', 'at', 'size', 'turn', 'material'); const shape = one(c.shape ?? 'block', ['block', 'ball', 'cylinder', 'wedge'], 'shape'), s = size(); volume += s[0] * s[1] * s[2]; return { op: 'fill', shape, cf: cf(), size: s, material: one(c.material, GROUND) }; }
      case 'heights': {
        only('corner', 'step', 'rows', 'base', 'clear', 'material', 'under', 'mode'); if (!Array.isArray(c.corner) || c.corner.length !== 2 || !c.corner.every((x: unknown) => num(x))) bad('"corner" is { x, z } of the first height');
        if (![4, 8, 16, 32].includes(c.step)) bad('"step" is 4, 8, 16 or 32 studs between two heights'); const r = c.rows; if (!Array.isArray(r) || r.length < 2 || !Array.isArray(r[0]) || r[0].length < 2 || r.some((x: any) => !Array.isArray(x) || x.length !== r[0].length)) bad('"rows" is a list of rows along x, one for each step along z, all of the same length, at least 2 by 2');
        if (!r.every((x: any[]) => x.every((h) => h === false || num(h, 4000)))) bad('a height is a number, or false to leave the ground there as it is'); if (!num(c.base, 4000)) bad('"base" is the height the ground is filled from'); if (c.clear !== undefined && !num(c.clear, 4000)) bad('"clear" is the height up to which old ground above the new one is taken away');
        const highest = r.flat().reduce((m: number, h: any) => h === false ? m : Math.max(m, h), c.clear ?? c.base); if (r.flat().some((h: any) => h !== false && h < c.base)) bad('"base" has to be below every height'); const n = (r.length - 1) * (r[0].length - 1) * (c.step / 4) ** 2; cells += n; volume += n * 16 * (highest - c.base);
        return { op: 'heights', corner: c.corner, step: c.step, rows: r, base: c.base, ...(c.clear !== undefined ? { clear: c.clear } : {}), material: one(c.material, GROUND), ...(c.under !== undefined ? { under: one(c.under, GROUND, 'under') } : {}), mode: one(c.mode ?? 'set', ['set', 'raise'], 'mode') }; }
      case 'repaint': { only('from_corner', 'to_corner', 'from', 'material'); const a = spot('from_corner'), b = spot('to_corner'), lo = a.map((x, k) => Math.min(x, b[k])), hi = a.map((x, k) => Math.max(x, b[k])); volume += hi.reduce((m, x, k) => m * (x - lo[k]), 1); return { op: 'repaint', lo, hi, from: one(c.from, GROUND, 'from'), material: one(c.material, GROUND) }; }
      case 'remove': only('path', 'near'); return { op: 'remove', ...path() };
      case 'move': only('path', 'near', 'at', 'turn', 'by'); if (c.by !== undefined && c.at !== undefined) bad('give "at" with "turn", or only "by"'); return { op: 'move', ...path(), ...(c.by !== undefined ? { by: spot('by') } : { cf: cf() }) };
      case 'copy': { only('path', 'near', 'at', 'turn', 'name', 'scale', 'properties', 'lights', 'tags', 'attributes', 'folder'); for (const [k, use] of [['Size', 'scale'], ['Name', 'name']]) if (c.properties?.[k] !== undefined) bad(`a copy gets "${use}" instead of "${k}" in its properties`); if (c.name !== undefined && (typeof c.name !== 'string' || !c.name)) bad('"name" is a text'); const s = c.scale ?? 1, all: any = num(s) ? [s, s, s] : s; if (!three(all, 100) || !all.every((x) => x >= 0.01)) bad('"scale" is a number, or { x, y, z } for each of its own axes, from 0.01 to 100');
        return { op: 'copy', ...path(), cf: cf(), ...(c.name ? { name: c.name } : {}), ...(all.some((x: number) => x !== 1) ? { scale: all } : {}), ...(c.properties !== undefined ? { properties: props(c.properties, true) } : {}), ...dress(), ...shelf() }; }
      case 'set': {
        if (all) {
          only('path', 'properties'); const x = c.properties, o: any = {}; if (!x || typeof x !== 'object' || Array.isArray(x) || !Object.keys(x).length) bad('"properties" is a table with what to set'); const range = (k: string, y: any) => Number.isInteger(y) && y >= 64 && y <= 20_000 ? y : bad(`"${k}" is a whole number of studs from 64 to 20000`);
          for (const [k, y] of Object.entries<any>(x)) { if (!(k in WORLD)) bad(`cannot set "${k}" on Workspace; there are ${Object.keys(WORLD).join(', ')}`); o[k] = k === 'StreamingEnabled' ? typeof y === 'boolean' ? y : bad('"StreamingEnabled" is true or false') : WORLD[k] ? one(y, WORLD[k]!, k) : range(k, y); }
          if (o.StreamingMinRadius > o.StreamingTargetRadius) bad('"StreamingMinRadius" cannot be larger than "StreamingTargetRadius"'); return { op: 'world', properties: o };
        }
        only('path', 'near', 'properties', 'inside', 'was', 'lights', 'tags', 'attributes'); if (c.inside && (c.lights || c.tags || c.attributes)) bad('lights, tags and attributes go to the thing itself, so leave out "inside"; a light goes to every piece with the name in its "part"'); if (c.was !== undefined && !c.inside) bad('"was" goes with inside = true'); const was = c.was === undefined ? null : props(c.was, true), odd = was && Object.keys(was).find((k) => !LOADS[k] && !['Material', 'CanCollide', 'CastShadow', 'Name'].includes(k)); if (odd) bad(`"was" cannot look at ${odd}; there are Material, CanCollide, CastShadow, Name, ${Object.keys(LOADS).join(', ')}`);
        return { op: 'set', ...path(), properties: plain ? {} : props(c.properties, true), ...dress(), ...(c.inside ? { inside: true } : {}), ...(was ? { was } : {}) };
      }
      case 'part': only('name', 'shape', 'at', 'size', 'turn', 'properties', 'lights', 'tags', 'attributes', 'folder'); for (const k of Object.keys(LOADS)) if (c.properties?.[k] !== undefined) bad(`a part has no ${k}`); if (typeof c.name !== 'string' || !c.name) bad('"name" is a text'); return { op: 'part', name: c.name, shape: one(c.shape ?? 'Block', ['Block', 'Ball', 'Cylinder', 'Wedge', 'CornerWedge'], 'shape'), cf: cf(), properties: { Material: 'SmoothPlastic', ...props(c.properties ?? {}), Size: size() }, ...dress(), ...shelf() };
      case 'store': { only('id', 'same', 'name', 'at', 'turn', 'scale', 'shelf', 'folder'); if (typeof c.id !== 'string' || !/^\d{4,17}$/.test(c.id)) bad('"id" is the number from store_search as a text, like "8952512774"'); if (typeof c.same !== 'string' || !/^[0-9a-f]{8}$/.test(c.same)) bad('"same" is the mark that store_look gave'); if (typeof c.name !== 'string' || !/^[\w ().-]{1,60}$/.test(c.name)) bad('"name" is a name of up to 60 letters, numbers, spaces, dots, dashes or brackets');
        const scale = c.scale ?? 1; if (!num(scale, 20) || scale < 0.05) bad('"scale" is a number from 0.05 to 20'); if (c.shelf !== undefined && (c.shelf !== true || c.at !== undefined || c.turn !== undefined)) bad('give either "at", or shelf = true'); return { op: 'store', id: c.id, same: c.same, name: c.name, scale, ...(c.shelf ? { shelf: true } : { cf: cf(), ...shelf() }) }; }
      default: return bad('"op" is one of fill, heights, repaint, remove, move, copy, set, part, store');
    }
  });
  if (cells > 1_000_000) top('shapes more than 16 million square studs of ground at once; split it into several files'); if (volume > 8e8) top('fills too much ground at once; split it into several files, or raise "base"');
  const away = changes.filter((c: any) => c.root && c.op !== 'copy'); // a copy always stands in the map, wherever it was taken from
  const n = (k: string) => count[k] ?? 0, ground = n('fill') + n('heights') + n('repaint'), says = [ground && `changes the ground in ${list(ground, 'step')}`, n('part') && `adds ${list(n('part'), 'part')}`, n('store') && `puts in ${list(n('store'), 'thing')} from the Creator Store`, n('copy') && `copies ${list(n('copy'), 'thing')}`, n('move') && `moves ${list(n('move'), 'thing')}`, n('set') && `changes how ${list(n('set'), 'thing looks', 'things look')}`, n('lights') && `puts lights on ${list(n('lights'), 'thing')}`, n('marks') && `marks ${list(n('marks'), 'thing')} for the game's code`, n('loads') && `changes how ${list(n('loads'), 'thing loads', 'things load')} and how much detail shows from far away`, n('world') && 'changes how much of the map loads around a player', n('remove') && `removes ${list(n('remove'), 'thing')}`].filter(Boolean).join(', ')
    + (away.length ? `. ${away.length === changes.length ? 'All' : 'Some'} of it is stored away (${[...new Set(away.map((c: any) => c.root))].join(', ')}), so you see it only when the game brings it into the world` : '');
  const stays = changes.some((c: any) => c.properties?.RenderFidelity) ? '. Undo in Studio does not bring back the old render fidelity' : ''; // tried in Studio: it does not keep track of that one
  return { about: v.about.trim().slice(0, 300), changes, says: says + stays };
}

/** What files returned stays on this PC, so that a large plan is worked out once and not again after every start. */
let shelf = ''; const FULL = 300e6, running = new Map<string, Promise<any>>();
export function keepWork(folder: string) { mkdirSync(folder, { recursive: true }); shelf = folder; }
const kept = (id: string) => { if (!shelf) return undefined; const f = join(shelf, `${id}.json`); try { const v = JSON.parse(readFileSync(f, 'utf8')); utimesSync(f, new Date(), new Date()); return v; } catch { return undefined; } }; // not there, or cut off: worked out again
function keep(id: string, text: string) {
  if (!shelf) return; try {
    const f = join(shelf, `${id}.json`), half = `${f}.${process.pid}.new`; writeFileSync(half, text); renameSync(half, f); let size = 0; // the ones nobody asked for the longest go first
    for (const x of readdirSync(shelf).map((n) => ({ n: join(shelf, n), s: statSync(join(shelf, n)) })).sort((a, b) => b.s.mtimeMs - a.s.mtimeMs)) if ((size += x.s.size) > FULL) rmSync(x.n, { force: true });
  } catch { /* only slower next time */ }
}
/** Runs a file of the project and gives what it returned. Nothing is run again when `known` has the id, which stands for the file and all it uses: then `had` is what is there.
 *  It is handed over right here, because others can push it out of `known` before the caller gets to look again. */
export async function returned<T>(dir: string, path: string, known: { get: (id: string) => T | undefined }): Promise<{ id: string; value?: any; had?: T }> {
  const files = needs(dir, path).map((f) => ({ ...f, text: f.text.replaceAll('\r\n', '\n') })), id = createHash('sha1').update(JSON.stringify([JSON_OUT, files])).digest('hex'); const had = known.get(id); if (had !== undefined) return { id, had }; const old = kept(id); if (old !== undefined) return { id, value: old };
  let work = running.get(id); if (!work) { work = run(path, files, id).finally(() => running.delete(id)); running.set(id, work); } return { id, value: await work }; // several can ask at the same time
}
async function run(path: string, files: { path: string; text: string }[], id: string): Promise<any> {
  const r = await runLuau(`${JSON_OUT}return "${MARK}" .. out(require("${path}"), 0)`, files, 180), i = r.text.lastIndexOf(MARK); if (!r.ok || i < 0) throw new Error(`${path}: ${r.text.slice(0, 1500)}`);
  const text = r.text.slice(i + MARK.length), value = JSON.parse(text); keep(id, text); return value;
}
const made = new Map<string, MapChange>();
/** All map changes of a game folder, in the order they are made. */
export async function mapChanges(dir: string): Promise<MapChange[]> {
  const at = join(dir, MAPS), one = async (f: string): Promise<MapChange> => {
    const path = `${MAPS}/${f}`; if (!FILE.test(f)) throw new Error(`${path}: name it like 01-Hills.luau, with the next free number. Files it needs go in another folder.`);
    const { id, value, had } = await returned(dir, path, made); let m = had;
    if (!m) {
      const c = checkMap(path, value); m = { name: f.replace(/\.luau$/i, ''), key: createHash('sha1').update(JSON.stringify(c.changes)).digest('hex').slice(0, 16), ...c };
    }
    made.delete(id); made.set(id, m); // the ones nobody asked for the longest go first, and never those of this game
    for (const k of made.keys()) { if (made.size <= Math.max(60, names.length * 2)) break; made.delete(k); }
    return m;
  };
  const names = existsSync(at) ? readdirSync(at, { withFileTypes: true }).filter((x) => x.isFile() && /\.luau$/i.test(x.name)).map((x) => x.name).sort() : [];
  const all = await Promise.allSettled(names.map(one)), bad = all.find((r) => r.status === 'rejected'); if (bad) throw (bad as PromiseRejectedResult).reason; // the first file with a mistake, whichever ended first
  return all.map((r) => (r as PromiseFulfilledResult<MapChange>).value);
}
