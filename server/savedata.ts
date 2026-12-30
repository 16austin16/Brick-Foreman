/** One thing the published game saved, with everything that has to go back along with a new value. */
export interface Entry { value: unknown; revision: string; etag?: string; users?: string[]; attributes?: Record<string, unknown> }
export interface Where { store: string; key: string; scope: string }
export interface Change { do: 'set' | 'add' | 'remove'; path: string[]; /** As JSON. */ value?: string }
/** What the owner sees of a change. Nothing before or after it: it is new or gone. */
export interface Difference { at: string; now: string | null; then: string | null }

const isMap = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** Makes the changes one after the other in a copy. */
export function changed(value: unknown, list: Change[]): unknown {
  let all = structuredClone(value);
  for (const c of list) {
    const name = c.path.join(' > ') || 'the whole entry', parse = () => { if (c.value === undefined) throw new Error(`Give the new value for ${name}.`); try { return JSON.parse(c.value); } catch { throw new Error(`The value for ${name} is not JSON. A text needs quotes around it.`); } };
    let at: any = all; const find = (step: string) => { const n = Array.isArray(at) ? Number(step) : step; if (Array.isArray(at) ? !/^\d+$/.test(step) || Number(n) >= at.length : !isMap(at) || !Object.hasOwn(at, step)) throw new Error(`There is no "${step}" in ${name}. Read it again.`); return n; };
    if (c.do === 'add') { for (const s of c.path) at = at[find(s)]; if (!Array.isArray(at)) throw new Error(`${name} is not a list, so use set with the new name at the end of the path.`); at.push(parse()); continue; }
    if (!c.path.length) { if (c.do === 'remove') throw new Error('The whole entry cannot be removed.'); all = parse(); continue; }
    const last = c.path.at(-1)!; for (const s of c.path.slice(0, -1)) at = at[find(s)];
    if (c.do === 'remove') { const n = find(last); if (Array.isArray(at)) at.splice(Number(n), 1); else delete at[last]; continue; }
    if (last === '__proto__') throw new Error('That name cannot be used.'); if (!isMap(at) || Object.hasOwn(at, last)) find(last); at[last] = parse();
  }
  return all;
}

const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true; if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (!isMap(a) || !isMap(b)) return false; const k = Object.keys(a); return k.length === Object.keys(b).length && k.every((x) => Object.hasOwn(b, x) && same(a[x], b[x]));
};
const show = (v: unknown) => { const s = typeof v === 'string' ? `"${v}"` : isMap(v) && Object.keys(v).length && Object.values(v).every((x) => !x || typeof x !== 'object') ? Object.entries(v).map(([k, x]) => `${k}: ${JSON.stringify(x)}`).join('\n') : JSON.stringify(v, null, 1); return s.length > 700 ? `${s.slice(0, 700)}... (${s.length - 700} letters more)` : s; };
/** Which one of a list it is, in words the owner knows. */
const words = (v: unknown) => typeof v === 'string' ? v : isMap(v) ? Object.values(v).find((x): x is string => typeof x === 'string' && !!x.trim()) : undefined;
const named = (v: unknown, i: number) => { const text = words(v); return `${i + 1}${text ? `. "${text.length > 60 ? `${text.slice(0, 60)}...` : text}"` : ''}`; };
/** The items of two lists that are the same one, by their id or their words. Only when that is certain and nothing moved. */
function pairs(a: unknown[], b: unknown[]): Map<number, number> | null {
  const key = (v: unknown) => { const id = isMap(v) ? v.id : undefined, w = typeof id === 'string' || typeof id === 'number' ? `id ${id}` : words(v); return w === undefined ? null : String(w); }, ka = a.map(key), kb = b.map(key);
  if ([ka, kb].some((k) => k.includes(null) || new Set(k).size !== k.length)) return null;
  const found = new Map<number, number>(); let last = -1; for (const [i, k] of ka.entries()) { const j = kb.indexOf(k); if (j < 0) continue; if (j < last) return null; found.set(i, last = j); } return found;
}
/** What really differs, worked out from both versions and not from what somebody says about it. */
export function differences(a: unknown, b: unknown, at: string[] = []): Difference[] {
  if (same(a, b)) return []; const name = at.join(' > ');
  if (isMap(a) && isMap(b)) return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k) => !Object.hasOwn(a, k) ? [{ at: [...at, k].join(' > '), now: null, then: show(b[k]) }] : !Object.hasOwn(b, k) ? [{ at: [...at, k].join(' > '), now: show(a[k]), then: null }] : differences(a[k], b[k], [...at, k]));
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length === b.length) return a.flatMap((x, i) => differences(x, b[i], [...at, named(x, i)]));
    const gone = (x: unknown, i: number) => ({ at: [...at, named(x, i)].join(' > '), now: show(x), then: null }), fresh = (x: unknown, i: number) => ({ at: [...at, named(x, i)].join(' > '), now: null, then: show(x) }), known = pairs(a, b);
    if (known) { const used = new Set(known.values()); return [...a.flatMap((x, i) => known.has(i) ? differences(x, b[known.get(i)!], [...at, named(x, i)]) : [gone(x, i)]), ...b.flatMap((x, i) => used.has(i) ? [] : [fresh(x, i)])]; }
    let head = 0, tail = 0; while (head < Math.min(a.length, b.length) && same(a[head], b[head])) head++; while (tail < Math.min(a.length, b.length) - head && same(a[a.length - 1 - tail], b[b.length - 1 - tail])) tail++;
    return [...a.slice(head, a.length - tail).map((x, i) => gone(x, head + i)), ...b.slice(head, b.length - tail).map((x, i) => fresh(x, head + i))];
  }
  return [{ at: name, now: show(a), then: show(b) }];
}
