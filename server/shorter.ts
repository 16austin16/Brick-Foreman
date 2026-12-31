// Makes the answers of Vertex Forge shorter before an agent reads them: every token stays in its chat and is read again with each step.
// Numbers and names stay as they are. What goes is layout, repeated field names, and material fields that have their usual value.

/** What a material has unless somebody changed it. The prompts say that these are left out. */
const USUAL: Record<string, unknown> = { key: null, metalness: 0, opacity: 1, doubleSided: false, map: null, normalMap: null, specMap: null, uv: { mode: 'stored', scale: 1 }, shader: 'default', emissive: 0, gta: null };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const face = (x: any) => x && typeof x === 'object' && Object.keys(x).length === 3 && typeof x.face === 'number' && [x.center, x.normal].every((v) => Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number'));

function tidy(v: any): any {
  if (Array.isArray(v)) return v.length > 1 && v.every(face) ? { columns: 'face, center x y z, normal x y z', faces: v.map((x) => [x.face, ...x.center, ...x.normal.map((n: number) => Math.round(n * 1000) / 1000)]) } : v.map(tidy);
  if (!v || typeof v !== 'object') return v;
  const material = 'color' in v && 'roughness' in v && 'shader' in v;
  return Object.fromEntries(Object.entries(v).filter(([k, x]) => !(material && k in USUAL && same(x, USUAL[k]))).map(([k, x]) => [k, tidy(x)]));
}
/** The same answer with fewer letters. Text that is no JSON stays as it is. */
export function shorter(text: string): string {
  if (!/^\s*[[{]/.test(text)) return text;
  try { const s = JSON.stringify(tidy(JSON.parse(text))); return s.length < text.length ? s : text; } catch { return text; }
}
/** A tool's whole answer, pictures included. Undefined: nothing to change. */
export function shorterAnswer(answer: unknown): unknown {
  if (typeof answer === 'string') { const s = shorter(answer); return s === answer ? undefined : s; }
  const list = Array.isArray(answer) ? answer : Array.isArray((answer as any)?.content) ? (answer as any).content : null; if (!list) return undefined;
  let changed = false; const next = list.map((c: any) => { if (c?.type !== 'text' || typeof c.text !== 'string') return c; const text = shorter(c.text); if (text === c.text) return c; changed = true; return { ...c, text }; });
  return !changed ? undefined : Array.isArray(answer) ? next : { ...(answer as object), content: next };
}
