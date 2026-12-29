// How one .glb becomes many models in a game, such as a car with doors that come off: a list beside it, <Name>.parts.json.
// It is read and checked here. Studio only gets finished instructions, carried out by arrange.luau.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import type { Piece } from './glb.ts';

export const partsFile = (glb: string) => glb.replace(/\.glb$/i, '.parts.json');
export const isPartsFile = (path: string) => /^Assets\/Models\/.*\.parts\.json$/i.test(path);
/** The Luau that builds and puts in what `arrange` worked out; for the plugin and for test copies. */
export const arrangeLuau = () => readFileSync(new URL('./arrange.luau', import.meta.url), 'utf8').replaceAll('\r', '');

type Value = ['is', string | number | boolean] | ['cf' | 'c3' | 'v3', number[]];
export interface ReadyPiece extends Piece { material: string; collide: boolean; shape: string; attributes: Record<string, Value> }
export interface ReadyModel { name: string; attributes: Record<string, Value>; pieces: ReadyPiece[]; models: ReadyModel[] }
export interface Group extends ReadyModel { path: string[] }
export interface PartsList { materials: Record<string, any>; models: any[]; leave_out: string[] }

const MATERIALS = 'Plastic SmoothPlastic Neon Wood WoodPlanks Marble Slate Concrete Granite Brick Pebble Cobblestone Rock Sandstone Basalt CrackedLava Limestone Pavement CorrodedMetal DiamondPlate Foil Metal Grass LeafyGrass Sand Fabric Snow Mud Ground Asphalt Salt Ice Glacier Glass ForceField Cardboard Carpet CeramicTiles ClayRoofTiles RoofShingles Leather Plaster Rubber'.split(' ');
const COLLISION: Record<string, string> = { none: 'Box', box: 'Box', hull: 'Hull', default: 'Default', precise: 'PreciseConvexDecomposition' }, HOMES = ['ReplicatedStorage', 'ServerStorage'], MOST = 400;
const NAME = /^[^./\\\0-\x1f]{1,80}$/, KEY = /^(?!RBX)[A-Za-z0-9_.\/-]{1,80}$/, OURS = /^GameMaker/;
/** The name an agent gave a material; Blender adds .001 to a second one. */
const plain = (material: string) => material.replace(/\.\d{3}$/, '');

/** The text of a model's list, or null when the model goes in as it is. */
export const partsText = (glb: string) => existsSync(partsFile(glb)) ? readFileSync(partsFile(glb), 'utf8') : null;
/** A list changes what a model is in the game, so it is part of telling two versions apart. */
export const keyWith = (key: string, text: string | null) => text === null ? key : createHash('sha1').update(key).update(text.replaceAll('\r', '')).digest('hex').slice(0, 20);

export function readParts(file: string, text: string): PartsList {
  const bad = (why: string): never => { throw new Error(`${file}: ${why}`); }; let v: any; try { v = JSON.parse(text.replace(/^\uFEFF/, '')); } catch (e: any) { bad(`is not valid JSON (${e.message})`); }
  if (!v || typeof v !== 'object' || !Array.isArray(v.models) || !v.models.length) bad('needs "models": [{ "name": "Car_Hood", "in": "ReplicatedStorage.Assets.Parts", "object": "Car_Hood" }, ...]');
  const extra = Object.keys(v).find((k) => !['materials', 'models', 'leave_out'].includes(k)); if (extra) bad(`does not know "${extra}"; there are materials, models and leave_out`);
  if (v.materials !== undefined && (typeof v.materials !== 'object' || !v.materials || Array.isArray(v.materials))) bad('"materials" is { "Paint": { "material": "SmoothPlastic", "color": "b8bcc2" } }');
  if (v.leave_out !== undefined && (!Array.isArray(v.leave_out) || !v.leave_out.every((x: unknown) => typeof x === 'string'))) bad('"leave_out" is a list of object names'); if (v.models.length > MOST) bad(`has over ${MOST} models`);
  return { materials: v.materials ?? {}, models: v.models, leave_out: v.leave_out ?? [] };
}

/** Works out every model with its pieces, or says everything that is wrong at once. */
export function arrange(file: string, list: PartsList, pieces: Piece[]): Group[] {
  const wrong: string[] = [], say = (s: string) => { if (!wrong.includes(s)) wrong.push(s); }, num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) < 1e6, nums = (x: any, n: number): x is number[] => Array.isArray(x) && x.length === n && x.every(num);
  const objects = new Map<string, Piece[]>(); for (const p of pieces) objects.set(p.object, [...objects.get(p.object) ?? [], p]);
  const used = new Set<string>(), known = (o: any, at: string, keys: string[]) => { const x = Object.keys(o).find((k) => !keys.includes(k)); if (x) say(`${at}: does not know "${x}"; there are ${keys.join(', ')}`); };
  const values = (o: any, at: string): Record<string, Value> => {
    const out: Record<string, Value> = {}; if (o === undefined) return out; if (!o || typeof o !== 'object' || Array.isArray(o)) { say(`${at}: "attributes" is { "Slot": "Hood" }`); return out; }
    for (const [k, v] of Object.entries<any>(o)) {
      if (!KEY.test(k) || OURS.test(k)) say(`${at}: "${k}" cannot be the name of an attribute`);
      else if (typeof v === 'string' || typeof v === 'boolean' || num(v)) out[k] = ['is', v];
      else if (nums(v?.at, 3)) { const t = v.turn ?? [0, 0, 0]; if (!nums(t, 3)) { say(`${at}: ${k}: "turn" is [x, y, z] in degrees`); continue; } out[k] = ['cf', [...v.at, ...turned(t)]]; }
      else if (nums(v?.cframe, 12)) out[k] = ['cf', v.cframe]; else if (nums(v?.vector, 3)) out[k] = ['v3', v.vector]; else if (hex(v?.color)) out[k] = ['c3', hex(v.color)!];
      else say(`${at}: ${k}: is a text, a number, true or false, { "at": [x, y, z], "turn": [x, y, z] } for a place, { "vector": [x, y, z] } or { "color": "ff8800" }`);
    }
    return out;
  };
  const looks = new Map<string, any>(); for (const [name, m] of Object.entries<any>(list.materials)) {
    const at = `material ${name}`; if (!m || typeof m !== 'object') { say(`${at}: is { "material": "SmoothPlastic", "color": "b8bcc2", "transparency": 0 }`); continue; } known(m, at, ['material', 'color', 'transparency', 'attributes']);
    if (m.material !== undefined && !MATERIALS.includes(m.material)) say(`${at}: "${m.material}" is not one of ${MATERIALS.join(', ')}`); if (m.color !== undefined && !hex(m.color)) say(`${at}: "color" is six digits, like "b8bcc2"`);
    if (m.transparency !== undefined && !(num(m.transparency) && m.transparency >= 0 && m.transparency <= 1)) say(`${at}: "transparency" is 0 to 1`); looks.set(name, { ...m, color: hex(m.color), attributes: values(m.attributes, at) });
  }
  const from = (object: any, collision: any, at: string): ReadyPiece[] => {
    if (typeof object !== 'string' || !objects.has(object)) { say(`${at}: the .glb has no object "${object}"`); return []; }
    if (used.has(object)) say(`${at}: "${object}" is used twice`); used.add(object); if (!Object.hasOwn(COLLISION, collision)) { say(`${at}: "collision" is one of ${Object.keys(COLLISION).join(', ')}`); return []; }
    return objects.get(object)!.map((p, i) => { const l = looks.get(plain(p.look)) ?? {}; return { ...p, name: i ? `Piece${i + 1}` : 'Main', color: l.color ?? p.color, transparency: l.transparency ?? p.transparency, material: l.material ?? (p.metal ? 'Metal' : 'SmoothPlastic'), collide: collision !== 'none', shape: COLLISION[collision],
      attributes: { ...(p.look && { Material: ['is', plain(p.look)] as Value }), ...l.attributes } }; });
  };
  const out: Group[] = [], places = new Set<string>();
  list.models.forEach((m, i) => {
    const at = `model ${i + 1}${typeof m?.name === 'string' ? ` (${m.name})` : ''}`; if (!m || typeof m !== 'object') return say(`${at}: is { "name": ..., "in": ..., "object": ... }`);
    known(m, at, ['name', 'in', 'object', 'collision', 'attributes', 'parts']); if (typeof m.name !== 'string' || !NAME.test(m.name)) return say(`${at}: "name" is a text without dots or slashes`);
    const path = typeof m.in === 'string' ? m.in.split('.') : []; if (path.length < 2 || !HOMES.includes(path[0]) || !path.every((x: string) => NAME.test(x))) say(`${at}: "in" is a folder in ${HOMES.join(' or ')}, like "ReplicatedStorage.Assets.Parts"`);
    else if (path[0] === 'ReplicatedStorage' && path[1] === 'Models') say(`${at}: ReplicatedStorage.Models belongs to the app; name the folder where the game's code looks for this`);
    const where = `${m.in}.${m.name}`; if (places.has(where)) say(`${at}: ${where} is in the list twice`); places.add(where); if (!m.object === !m.parts) return say(`${at}: has either "object", or "parts" for a model made of several`);
    const attributes = values(m.attributes, at), models: ReadyModel[] = [], names = new Set<string>();
    if (m.parts !== undefined) { if (!Array.isArray(m.parts) || !m.parts.length) return say(`${at}: "parts" is [{ "object": "Body_Shell", "collision": "precise" }, ...]`); if (m.collision !== undefined) say(`${at}: "collision" goes with each of its parts`);
      for (const p of m.parts) { const as = `${at}, part ${p?.name ?? p?.object}`; if (!p || typeof p !== 'object') { say(`${as}: is { "object": "Body_Shell" }`); continue; } known(p, as, ['name', 'object', 'collision', 'attributes']); const name = p.name ?? p.object;
        if (typeof name !== 'string' || !NAME.test(name) || names.has(name)) say(`${as}: needs a "name" of its own without dots or slashes`); names.add(name); models.push({ name, attributes: values(p.attributes, as), pieces: from(p.object, p.collision ?? 'hull', as), models: [] }); } }
    out.push({ name: m.name, path, attributes, pieces: m.object ? from(m.object, m.collision ?? 'hull', at) : [], models });
  });
  for (const o of list.leave_out) if (!objects.has(o)) say(`leave_out: the .glb has no object "${o}"`);
  const rest = [...objects.keys()].filter((o) => !used.has(o) && !list.leave_out.includes(o)); if (rest.length) say(`these objects of the .glb are in no model and not in "leave_out": ${rest.slice(0, 40).join(', ')}`);
  const seen = new Set(pieces.map((p) => plain(p.look))), idle = [...looks.keys()].filter((n) => !seen.has(n)); if (idle.length) say(`the .glb has no material ${idle.join(', ')}. It has: ${[...seen].filter(Boolean).join(', ') || 'none with a name'}`);
  if (wrong.length) throw new Error(`${file}:\n- ${wrong.slice(0, 25).join('\n- ')}${wrong.length > 25 ? `\n- and ${wrong.length - 25} more` : ''}`);
  return out;
}
const hex = (x: unknown) => typeof x === 'string' && /^#?[0-9a-f]{6}$/i.test(x) ? [0, 2, 4].map((i) => Math.round(parseInt(x.replace('#', '').slice(i, i + 2), 16) / 255 * 1e5) / 1e5) : undefined;
/** The nine numbers of a turn about X, then the new Y, then the new Z, as CFrame.Angles writes them. */
function turned(deg: number[]) {
  const [x, y, z] = deg.map((d) => d * Math.PI / 180), [cx, sx, cy, sy, cz, sz] = [Math.cos(x), Math.sin(x), Math.cos(y), Math.sin(y), Math.cos(z), Math.sin(z)];
  return [cy * cz, -cy * sz, sy, cx * sz + sx * sy * cz, cx * cz - sx * sy * sz, -sx * cy, sx * sz - cx * sy * cz, sx * cz + cx * sy * sz, cx * cy].map((v) => Math.round(v * 1e6) / 1e6 + 0);
}
/** One model of a game with its list, if it has one. */
export function arranged(glb: string, pieces: Piece[]): Group[] | null { const text = partsText(glb); return text === null ? null : arrange(basename(partsFile(glb)), readParts(basename(partsFile(glb)), text), pieces); }
/** Where the models of a list go, without opening the .glb. */
export const goesTo = (glb: string): string[][] | null => { const text = partsText(glb); return text === null ? null : readParts(basename(partsFile(glb)), text).models.map((m) => [...String(m?.in).split('.'), String(m?.name)]); };
/** For the owner: "1 model in ReplicatedStorage.Assets.Vehicles and 36 in ReplicatedStorage.Assets.Parts". */
export function whereTo(groups: { path: string[] }[]) {
  const n = new Map<string, number>(); for (const g of groups) n.set(g.path.join('.'), (n.get(g.path.join('.')) ?? 0) + 1);
  const l = [...n].map(([p, c], i) => `${c}${i ? '' : ` model${c === 1 ? '' : 's'}`} in ${p}`); return l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0];
}
