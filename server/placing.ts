// Where approved models stand in the world. Agents write it down in one file; the Studio plugin puts the models there.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { glbBox } from './glb.ts';
import { gameModels, inParts } from './models.ts';
import { partFrame, turned } from './studio.ts';

export const PLACEMENTS = 'Assets/Placements.json', FOLDER = 'PlacedModels';
/** cf: x, y, z and the nine rotation numbers. as: what the plugin compares to see whether this changed. */
export interface Placement { name: string; model: string; cf: number[]; scale: number; as: string }
export interface Box { lo: number[]; hi: number[] }
const r4 = (v: number) => Math.round(v * 1e4) / 1e4 + 0, r2 = (v: number) => Math.round(v * 100) / 100 + 0;

export function readPlacements(text: string): Placement[] {
  let all: any; try { all = JSON.parse(text); } catch (e: any) { throw new Error(`${PLACEMENTS} is not valid JSON: ${e.message}`); }
  if (!all || typeof all !== 'object' || Array.isArray(all)) throw new Error(`${PLACEMENTS} must be one object, like {"Lamp1": {"model": "StreetLamp", "at": [10, 0, -20], "turn": 90}}`);
  const names = Object.keys(all); if (names.length > 2000) throw new Error(`${PLACEMENTS} places ${names.length} models; 2000 is the most`);
  return names.map((name) => {
    const p = all[name], bad = (why: string): never => { throw new Error(`${PLACEMENTS}, "${name}": ${why}`); }, num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v), three = (v: unknown): v is number[] => Array.isArray(v) && v.length === 3 && v.every(num);
    if (!/^[A-Za-z0-9_][\w ().-]{0,59}$/.test(name)) bad('use a name of up to 60 letters, numbers, spaces, dots, dashes or brackets');
    if (!p || typeof p !== 'object') bad('must be an object with "model" and "at"');
    if (typeof p.model !== 'string' || !p.model) bad('"model" is the name of a model, without .glb');
    if (!three(p.at) || p.at.some((v: number) => Math.abs(v) > 50_000)) bad('"at" is [x, y, z] in studs');
    const turn = p.turn ?? 0, scale = p.scale ?? 1; if (!num(turn) && !three(turn)) bad('"turn" is degrees around the up axis, or [x, y, z] degrees');
    if (!num(scale) || scale < 0.05 || scale > 20) bad('"scale" is a number from 0.05 to 20');
    const extra = Object.keys(p).filter((k) => !['model', 'at', 'turn', 'scale'].includes(k)); if (extra.length) bad(`does not know "${extra[0]}"; there are model, at, turn and scale`);
    const cf = [...p.at.map(r4), ...turned(num(turn) ? [0, turn, 0] : turn)];
    return { name, model: p.model, cf, scale, as: `${cf.join(',')}|${scale}` };
  });
}
export const placementsIn = (dir: string) => { const f = join(dir, PLACEMENTS); return existsSync(f) ? readPlacements(readFileSync(f, 'utf8')) : []; };

const boxes = new Map<string, Box | null>();
function box(path: string): Box | null {
  const s = statSync(path), key = `${path}:${s.mtimeMs}:${s.size}`; if (boxes.size > 2000) boxes.clear();
  if (!boxes.has(key)) { let b: Box | null = null; try { b = glbBox(readFileSync(path)); } catch { /* its size is not known */ } boxes.set(key, b); }
  return boxes.get(key)!;
}
/** Models an agent can place: those in its own copy, and big ones of an imported game that its copy leaves out. */
export function placeable(...dirs: string[]) {
  const found = new Map<string, Box | null>(); for (const d of dirs) for (const m of gameModels(d)) if (!found.has(m.name) && !inParts(m)) found.set(m.name, box(m.path));
  return found;
}
/** Middle and size of a placed model's own box, before turning. */
const inner = (p: Placement, b: Box) => ({ mid: b.lo.map((v, i) => (v + b.hi[i]) / 2 * p.scale), size: b.lo.map((v, i) => Math.max(0.05, (b.hi[i] - v) * p.scale)) });
const point = (cf: number[], v: number[]) => [0, 1, 2].map((r) => cf[r] + cf[3 + r * 3] * v[0] + cf[4 + r * 3] * v[1] + cf[5 + r * 3] * v[2]);
/** The upright box around a placed model, as it stands in the world. */
function around(p: Placement, b: Box): Box {
  const { mid, size } = inner(p, b), c = point(p.cf, mid), half = [0, 1, 2].map((r) => (Math.abs(p.cf[3 + r * 3]) * size[0] + Math.abs(p.cf[4 + r * 3]) * size[1] + Math.abs(p.cf[5 + r * 3]) * size[2]) / 2);
  return { lo: c.map((v, i) => v - half[i]), hi: c.map((v, i) => v + half[i]) };
}
export function checkPlacements(list: Placement[], models: Map<string, Box | null>) {
  for (const p of list) if (!models.has(p.model)) {
    const near = [...models.keys()].find((m) => m.toLowerCase() === p.model.toLowerCase());
    throw new Error(`${PLACEMENTS}, "${p.name}": there is no approved model called ${p.model}.${near ? ` Did you mean ${near}?` : ''} world_models lists them.`);
  }
}
/** What an agent reads before and after placing things. */
export function describe(dir: string, game: string) {
  const models = placeable(dir, game), list = placementsIn(dir); checkPlacements(list, models);
  const f = (v: number[]) => v.map(r2).join(', '), out = [...models].map(([n, b]) => `- ${n}: ${b ? `${f(b.hi.map((v, i) => v - b.lo[i]))} studs (wide, high, deep); reaches from (${f(b.lo)}) to (${f(b.hi)}) around its origin` : 'its size cannot be read'}`);
  const stands = list.flatMap((p) => { const b = models.get(p.model); return b ? [{ p, b: around(p, b) }] : []; }), hits: string[] = [];
  const volume = (b: Box) => b.hi.reduce((v, h, i) => v * Math.max(0, h - b.lo[i]), 1);
  for (let i = 0; i < stands.length && hits.length < 30; i++) for (let k = i + 1; k < stands.length && hits.length < 30; k++) {
    const a = stands[i].b, b = stands[k].b, both = { lo: a.lo.map((v, c) => Math.max(v, b.lo[c])), hi: a.hi.map((v, c) => Math.min(v, b.hi[c])) };
    if (volume(both) > 0.15 * Math.min(volume(a), volume(b))) hits.push(`- ${stands[i].p.name} and ${stands[k].p.name}`);
  }
  return [`Models you can place:\n${out.join('\n') || 'None yet: a model can be placed once the owner approved it.'}`,
    list.length ? `Placed now (the space each one takes up):\n${stands.slice(0, 300).map(({ p, b }) => `- ${p.name} (${p.model}): from (${f(b.lo)}) to (${f(b.hi)})`).join('\n')}` : `Nothing is placed yet. Write ${PLACEMENTS} to place something.`,
    ...(hits.length ? [`These boxes overlap clearly. That is fine if one stands inside or on the other on purpose:\n${hits.join('\n')}`] : [])].join('\n\n');
}
/** For trying a version in Studio: plain blocks the size of the models, because the real meshes only exist where the owner added them. */
export function withStandIns(project: any, dir: string, game: string) {
  let list: Placement[]; try { list = placementsIn(dir); } catch { return project; } if (!list.length) return project; // handing in says what is wrong
  const models = placeable(dir, game), at = (project.tree.Workspace ??= {}), folder = (at[FOLDER] ??= { $className: 'Folder' });
  for (const p of list) {
    const b = models.get(p.model); if (!b || folder[p.name]) continue; const { mid, size } = inner(p, b);
    folder[p.name] = { $className: 'Model', StandIn: { $className: 'Part', $properties: { Anchored: true, Size: size.map(r4), CFrame: [...point(p.cf, mid).map(r4), ...p.cf.slice(3)], Color: [0.55, 0.6, 0.68], Transparency: 0.25 } } };
  }
  return project;
}

export interface World { placed: (Placement & { change: 'new' | 'moved' | ''; path: string | null })[]; gone: string[]; parts: { cf: number[]; size: number[]; color: number[]; see: number }[] }
/** The world as one version describes it, compared with the one before. `glbs` are the files of that version. */
export function world(now: string, before: string, project: string, glbs: string[]): World {
  const old = new Map((before ? readPlacements(before) : []).map((p) => [p.name, p])), list = now ? readPlacements(now) : [], parts: World['parts'] = [];
  const three = (v: any): number[] | undefined => { const x = Array.isArray(v) ? v : v?.Vector3 ?? v?.Color3; return Array.isArray(x) && x.length === 3 && x.every((n) => typeof n === 'number') ? x : undefined; };
  const walk = (n: any) => { if (!n || typeof n !== 'object') return; const p = n.$properties;
    if (/Part$|^SpawnLocation$|Seat$/.test(n.$className ?? '')) { const see = p?.Transparency ?? 0, bytes = p?.Color?.Color3uint8 ?? p?.Color3uint8; if (see < 1 && parts.length < 3000) parts.push({ cf: partFrame(p ?? {}), size: three(p?.Size) ?? [4, 1, 2], color: Array.isArray(bytes) ? bytes.map((v: number) => v / 255) : three(p?.Color) ?? [0.64, 0.64, 0.65], see }); }
    for (const [k, v] of Object.entries(n)) if (!k.startsWith('$')) walk(v); };
  try { walk(JSON.parse(project).tree?.Workspace); } catch { /* the ground is left out */ }
  const file = (m: string) => glbs.find((f) => f.split('/').pop()!.replace(/\.glb$/i, '') === m) ?? null;
  return { placed: list.map((p) => { const o = old.get(p.name); return { ...p, path: file(p.model), change: !o ? 'new' : o.as !== p.as || o.model !== p.model ? 'moved' : '' }; }), gone: [...old.keys()].filter((n) => !list.some((p) => p.name === n)), parts };
}
