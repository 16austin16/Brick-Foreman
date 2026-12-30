// Looks for mistakes in the part of the map that one version changes: what flickers, floats, is stuck in something, or leaves a hole.
import { readFileSync } from 'node:fs';
import type { Content } from './filetools.ts';
import type { MapChange } from './mapchange.ts';
import { luaText } from './testplace.ts';

const CODE = readFileSync(new URL('./find-faults.luau', import.meta.url), 'utf8'), SIDE = 128, SHOWN = 40, MOST = 4 * 60_000;
type Box = [number, number, number, number]; type Use = (name: string, args: object, ms?: number) => Promise<Content[]>;
export interface Work { /** Names of map changes and placed models that are new or different in this version. */ own: string[]; placed: string[]; /** Seen from above: all it touches, and where it shapes the ground. */ boxes: Box[]; ground: Box[] }
export interface Fault { kind: string; at: number[]; what: string; says: string; size: number }
const KINDS: Record<string, string> = { gap: 'Holes between pieces of the same floor, road or sidewalk', step: 'Steps where the same surface goes on', ground: 'Ground that comes up through a floor', slot: 'Slots in the ground', floating: 'Things that touch nothing', stuck: 'Things stuck in others', flicker: 'Faces in exactly the same place, which flicker' };

/** What a version changes, compared with the approved game. */
export function changed(now: MapChange[], was: MapChange[], placed: { name: string; as: string; cf: number[] }[], before: { name: string; as: string }[]): Work {
  const w: Work = { own: [], placed: [], boxes: [], ground: [] }, old = new Map(was.map((m) => [m.name, m]));
  for (const m of now) {
    const o = old.get(m.name); if (o?.key === m.key) continue; w.own.push(m.name); const had = new Set((o?.changes ?? []).map((c: any) => JSON.stringify(c)));
    for (const c of m.changes as any[]) {
      if (had.has(JSON.stringify(c)) || c.root && c.op !== 'copy') continue; let b: Box | undefined; const size = c.size ?? c.properties?.Size ?? (Array.isArray(c.scale) ? [20, 20, 20].map((n, i) => n * Math.max(1, c.scale[i])) : undefined);
      if (c.op === 'heights') b = [c.corner[0], c.corner[1], c.corner[0] + (c.rows[0].length - 1) * c.step, c.corner[1] + (c.rows.length - 1) * c.step]; else if (c.op === 'repaint') b = [c.lo[0], c.lo[2], c.hi[0], c.hi[2]];
      else if (c.cf) { const [x, , z, r00, r01, r02, , , , r20, r21, r22] = c.cf, s = size ?? [20, 20, 20], hx = r00 === undefined ? s[0] / 2 : (Math.abs(r00) * s[0] + Math.abs(r01) * s[1] + Math.abs(r02) * s[2]) / 2, hz = r00 === undefined ? s[2] / 2 : (Math.abs(r20) * s[0] + Math.abs(r21) * s[1] + Math.abs(r22) * s[2]) / 2; b = [x - hx, z - hz, x + hx, z + hz]; }
      if (!b) continue; w.boxes.push(b); if (c.op === 'heights' || c.op === 'fill') w.ground.push([b[0] - 4, b[1] - 4, b[2] + 4, b[3] + 4]);
    }
  }
  const same = new Map(before.map((p) => [p.name, p.as])); for (const p of placed) if (same.get(p.name) !== p.as) { w.placed.push(p.name); w.boxes.push([p.cf[0] - 40, p.cf[2] - 40, p.cf[0] + 40, p.cf[2] + 40]); }
  return w;
}
/** The squares that the boxes touch. */
export function tiles(boxes: Box[]): [number, number][] {
  const all = new Map<string, [number, number]>(); for (const [x0, z0, x1, z1] of boxes) for (let x = Math.floor(x0 / SIDE); x <= Math.floor(x1 / SIDE); x++) for (let z = Math.floor(z0 / SIDE); z <= Math.floor(z1 / SIDE); z++) if (all.size < 4000) all.set(`${x} ${z}`, [x * SIDE, z * SIDE]);
  return [...all.values()];
}
export async function findFaults(use: Use, w: Work, said: (text: string) => void): Promise<{ faults: Fault[]; done: number; of: number }> {
  const list = tiles(w.boxes), t0 = Date.now(), faults: Fault[] = []; let from = 0;
  while (from < list.length && Date.now() - t0 < MOST) {
    said(`Looking for faults in the map, ${Math.floor(100 * from / list.length)}%`);
    const text = (await use('execute_luau', { datamodel_type: 'Edit', timeout: 60, code: CODE.replace('__ASK__', () => luaText(JSON.stringify({ side: SIDE, seconds: 15, from: 0, tiles: list.slice(from, from + 300), own: w.own, placed: w.placed, ground: w.ground }))) }, 80_000)).map((c) => c.type === 'text' ? c.text : '').join('\n');
    let got: any; try { got = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); } catch { throw new Error(`Studio could not look for faults: ${text.slice(0, 600)}`); }
    if (!(got.done > 0)) { if (!from) throw new Error('Studio could not look for faults: it got through nothing in the time it has.'); break; } from += got.done; faults.push(...(Array.isArray(got.found) ? got.found : []));
  }
  return { faults, done: from, of: list.length };
}
/** In words for the agent: one line for everything alike that is close together, the largest first. */
export function faultsInWords(r: { faults: Fault[]; done: number; of: number }): string {
  const part = r.done < r.of ? ` It got through ${r.done} of ${r.of} squares of the area in the time it has; give from and to for the rest.` : ''; if (!r.faults.length) return `No faults found.${part}`;
  const out: string[] = []; let shown = 0;
  for (const [kind, title] of Object.entries(KINDS)) {
    const all = r.faults.filter((f) => f.kind === kind).sort((a, b) => b.size - a.size), names = new Map<string, Fault[]>(); if (!all.length) continue;
    for (const f of all) { const k = f.what.replace(/\d+/g, '#'), l = names.get(k); if (l) l.push(f); else names.set(k, [f]); }
    const some = [...names.values()].slice(0, Math.max(3, Math.floor(SHOWN / 4))); shown += some.length; out.push(`${title} (${all.length}):\n${some.map((l) => `- ${l[0].what}: ${l[0].says}. At ${l[0].at.join(', ')}${l.length > 1 ? `; ${l.length - 1} more alike, at ${l.slice(1, 5).map((f) => `(${f.at.join(', ')})`).join(' ')}${l.length > 5 ? ' and so on' : ''}` : ''}`).join('\n')}${names.size > some.length ? `\n- and ${names.size - some.length} other kinds` : ''}`);
  }
  return `${r.faults.length} places to look at. Measured, not judged: some may be meant that way, like a bed for a tree in a sidewalk or a hanging sign.${part}\n\n${out.join('\n\n')}`;
}
