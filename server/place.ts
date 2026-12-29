// Reads a place that Rojo built (.rbxlx) into a small tree the Studio plugin can compare with the open place.
import { createHash } from 'node:crypto';

export type Prop = ['v' | 'enum' | 'v3' | 'v2' | 'c3' | 'cf' | 'udim2', unknown];
/** n name, c class, s source of a script, p other properties, h their fingerprint, k children. */
export interface Item { n: string; c: string; s?: string; p?: Record<string, Prop>; h?: string; k: Item[] }
interface El { tag: string; attr: Record<string, string>; kids: El[]; text: string }

const ENT: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const plain = (s: string) => s.replace(/&(#x?[\da-f]+|\w+);/gi, (all, e: string) => e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e] ?? all);
function parse(xml: string): El {
  const root: El = { tag: '', attr: {}, kids: [], text: '' }, stack = [root];
  for (const m of xml.matchAll(/<!\[CDATA\[([\s\S]*?)\]\]>|<[?!][^>]*>|<\/([\w:]+)\s*>|<([\w:]+)((?:\s+[\w:]+="[^"]*")*)\s*(\/?)>|([^<]+)/g)) {
    const top = stack.at(-1)!;
    if (m[1] !== undefined) top.text += m[1];
    else if (m[2]) { if (stack.length < 2 || top.tag !== m[2]) throw new Error('Rojo wrote a place this app cannot read'); stack.pop(); }
    else if (m[3]) {
      const el: El = { tag: m[3], attr: Object.fromEntries([...m[4].matchAll(/([\w:]+)="([^"]*)"/g)].map((a) => [a[1], plain(a[2])])), kids: [], text: '' };
      top.kids.push(el); if (!m[5]) stack.push(el);
    } else if (m[6]) top.text += plain(m[6]);
  }
  if (stack.length !== 1) throw new Error('Rojo wrote a place this app cannot read');
  return root;
}

const RENAMED: Record<string, string> = { size: 'Size', shape: 'Shape', Color3uint8: 'Color' };
/** Rojo writes links to pictures, sounds and animations under their newest names, which hold an object. Scripts set the older ones, which take the link itself. */
function linkName(cls: string, name: string) {
  if (!name.endsWith('Content') || name === 'Content') return name; const one = name.slice(0, -7), sky = /^Skybox(Back|Front|Left|Right|Up|Down)$/.exec(one)?.[1];
  if (sky) return `Skybox${{ Back: 'Bk', Front: 'Ft', Left: 'Lf', Right: 'Rt', Up: 'Up', Down: 'Dn' }[sky]}`; if (one === 'Texture') return cls === 'MeshPart' ? 'TextureID' : cls === 'SpecialMesh' || cls === 'FileMesh' || cls === 'Tool' ? 'TextureId' : one;
  return ({ Animation: 'AnimationId', Audio: 'SoundId', Mesh: 'MeshId' } as Record<string, string>)[one] ?? one;
}
function prop(el: El): Prop | undefined {
  const num = (tag: string) => Number(el.kids.find((k) => k.tag === tag)?.text), nums = (...tags: string[]) => tags.map(num), t = el.text;
  const ok = (kind: Prop[0], v: number[]): Prop | undefined => v.every(Number.isFinite) ? [kind, v] : undefined;
  switch (el.tag) {
    case 'string': return ['v', t];
    case 'bool': return ['v', t.trim() === 'true'];
    case 'int': case 'int64': case 'float': case 'double': return Number.isFinite(Number(t)) ? ['v', Number(t)] : undefined;
    case 'token': return ['enum', Number(t)];
    case 'Vector3': return ok('v3', nums('X', 'Y', 'Z'));
    case 'Vector2': return ok('v2', nums('X', 'Y'));
    case 'Color3': return ok('c3', nums('R', 'G', 'B'));
    case 'Color3uint8': { const n = Number(t); return ok('c3', [(n >>> 16 & 255) / 255, (n >>> 8 & 255) / 255, (n & 255) / 255]); }
    case 'CoordinateFrame': return ok('cf', nums('X', 'Y', 'Z', 'R00', 'R01', 'R02', 'R10', 'R11', 'R12', 'R20', 'R21', 'R22'));
    case 'UDim2': return ok('udim2', nums('XS', 'XO', 'YS', 'YO'));
    case 'Content': case 'ContentId': { const url = el.kids.find((k) => k.tag === 'url' || k.tag === 'uri'); return url ? ['v', url.text] : undefined; }
  }
}

/** Services with what the project puts in them. `skipped` names settings the plugin cannot set. */
export function readPlace(xml: string): { items: Item[]; skipped: string[] } {
  const skipped: string[] = [], doc = parse(xml).kids.find((e) => e.tag === 'roblox');
  const read = (el: El, path: string, service: boolean): Item => {
    const it: Item = { n: el.attr.class, c: el.attr.class, k: [] }, p: Record<string, Prop> = {}, miss: string[] = [];
    for (const x of el.kids.find((k) => k.tag === 'Properties')?.kids ?? []) {
      const name = x.attr.name;
      if (name === 'Name') it.n = x.text;
      else if (name === 'Source') it.s = x.text.replace(/\r\n?/g, '\n');
      else { const v = prop(x); if (v) p[RENAMED[name] ?? (x.tag === 'Content' ? linkName(it.c, name) : name)] = v; else miss.push(name); }
    }
    path = path ? `${path}.${it.n}` : it.n;
    // Settings of the services themselves (light, gravity) belong to the owner once the place exists.
    if (!service) {
      if (Object.keys(p).length) { it.p = p; it.h = createHash('sha1').update(JSON.stringify(p)).digest('hex').slice(0, 12); }
      for (const m of miss) skipped.push(`${path}: ${m}`);
    }
    it.k = el.kids.filter((k) => k.tag === 'Item').map((k) => read(k, path, false));
    return it;
  };
  return { items: (doc?.kids ?? []).filter((e) => e.tag === 'Item').map((e) => read(e, '', true)).filter((s) => s.k.length), skipped };
}
