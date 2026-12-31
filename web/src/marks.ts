import { tableAt, type Table } from './table.ts';
// The Markdown that agents and the orchestrator write, read into plain data. rich.tsx shows it. Nothing in it can run or load anything.

export interface Item { /** The number as written. */ n: number | null; /** A box, and whether it is ticked. */ done: boolean | null; blocks: Block[] }
export type Block = { kind: 'code'; lang: string; text: string } | { kind: 'quote'; text: string } | { kind: 'heading'; level: number; text: string } | { kind: 'line' } | { kind: 'table'; table: Table } | { kind: 'list'; items: Item[] } | { kind: 'text'; lines: string[] };
export type Mark = string | { kind: 'bold' | 'italic' | 'gone'; in: Mark[] } | { kind: 'code'; text: string } | { kind: 'link'; url: string; in: Mark[] } | { kind: 'file'; path: string; in: Mark[] } | { kind: 'break' };

const FENCE = /^(\s*)(`{3,}|~{3,})[ \t]*([^`\n]*)$/, HEADING = /^ {0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/, LINE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/, QUOTE = /^ {0,3}>/, POINT = /^(\s*)([-*+]|\d{1,9}[.)])(\s+)(\S.*)$/;
const blank = (l: string | undefined) => l !== undefined && !l.trim(), indent = (l: string) => { let w = 0; for (const c of l) if (c === ' ') w++; else if (c === '\t') w += 4; else break; return w; };
/** Takes away so much of the space at the start. Tabs further in stay tabs, because code is copied from here. */
const cut = (l: string, w: number) => { let n = 0; while (w > 0 && (l[n] === ' ' || l[n] === '\t')) w -= l[n++] === '\t' ? 4 : 1; return l.slice(n); };

export function blocks(text: string): Block[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n'), out: Block[] = [];
  for (let n = 0; n < lines.length;) {
    const l = lines[n]; if (blank(l)) { n++; continue; }
    const fence = FENCE.exec(l); if (fence) { // one that is not closed goes to the end: the rest is still being written
      const end = new RegExp(`^\\s*${fence[2][0]}{${fence[2].length},}\\s*$`), got: string[] = []; for (n++; n < lines.length && !end.test(lines[n]); n++) got.push(cut(lines[n], indent(l))); n++;
      out.push({ kind: 'code', lang: fence[3].trim().split(/\s+/)[0] ?? '', text: got.join('\n') }); continue;
    }
    const heading = HEADING.exec(l); if (heading) { out.push({ kind: 'heading', level: heading[1].length, text: heading[2] }); n++; continue; }
    if (LINE.test(l)) { out.push({ kind: 'line' }); n++; continue; }
    if (QUOTE.test(l)) { const got: string[] = []; for (; n < lines.length && QUOTE.test(lines[n]); n++) got.push(lines[n].replace(/^ {0,3}> ?/, '')); out.push({ kind: 'quote', text: got.join('\n') }); continue; }
    const table = tableAt(lines, n); if (table) { out.push({ kind: 'table', table: table.table }); n += table.lines; continue; }
    const point = POINT.exec(l); if (point) {
      const base = indent(l), numbered = /\d/.test(point[2]), items: Item[] = [];
      for (;;) {
        const p = n < lines.length && !LINE.test(lines[n]) ? POINT.exec(lines[n]) : null; if (!p || indent(lines[n]) > base + 1 || /\d/.test(p[2]) !== numbered) break;
        const own = indent(lines[n]), deep = own + p[2].length + p[3].length, box = /^\[([ xX])\]\s+(.*)$/.exec(p[4]), got = [box ? box[2] : p[4]]; n++;
        // What is further in than the point belongs to it, also after an empty line.
        for (; n < lines.length; n++) { let next = n; while (blank(lines[next])) next++; if (next >= lines.length || indent(lines[next]) <= own + (POINT.test(lines[next]) ? 1 : 0)) break; for (; n < next; n++) got.push(''); got.push(cut(lines[n], deep)); }
        items.push({ n: numbered ? parseInt(p[2], 10) : null, done: box ? box[1] !== ' ' : null, blocks: blocks(got.join('\n')) });
        let next = n; while (blank(lines[next])) next++; if (next < lines.length && POINT.test(lines[next])) n = next;
      }
      out.push({ kind: 'list', items }); continue;
    }
    const got = [l]; for (n++; n < lines.length && !blank(lines[n]) && !FENCE.test(lines[n]) && !HEADING.test(lines[n]) && !LINE.test(lines[n]) && !QUOTE.test(lines[n]) && !POINT.test(lines[n]) && !tableAt(lines, n); n++) got.push(lines[n]);
    out.push({ kind: 'text', lines: got });
  }
  return out;
}

const URL_ = String.raw`https?:\/\/[^\s<>()\x60"]+(?:\([^\s<>()]*\)[^\s<>()\x60"]*)*`;
const FOUND = new RegExp([
  String.raw`(?<code>(?<tick>\x60+)(?!\x60)(?<in>[^]*?[^\x60])\k<tick>(?!\x60))`,
  String.raw`(?<esc>(?<!\w[:\\]\S*)\\[*\x60~[\]|])`,
  String.raw`(?<link>!?\[(?<name>[^[\]\n]+)\]\(\s*<?(?<url>${URL_})>?(?:\s+"[^"\n]*")?\s*\))`,
  String.raw`(?<file>\[(?<title>[^[\]\n]+)\]\(<?(?<path>[^()<>\n]*\.\w{1,8}(?:[:#]L?\d+)?)>?\))`,
  String.raw`(?<bare><?${URL_}>?)`,
  String.raw`(?<br><br\s*\/?>)`,
  String.raw`\*\*(?=[^\s*]|\*[^\s*])(?<bold>[^]+?)(?<=\S)\*\*(?!\*(?!\*))`,
  String.raw`~~(?=\S)(?<gone>[^~\n]+)(?<=\S)~~`,
  String.raw`(?<![\w*\\])\*(?=[^\s*])(?<star>[^*\n]+)(?<=\S)\*(?![\w*])`,
  String.raw`(?<![\w\\/])_(?=[^\s_])(?<under>[^_\n]+)(?<=\S)_(?![\w/])`,
].join('|'), 'g');
export function marks(s: string): Mark[] {
  const out: Mark[] = []; let at = 0; const put = (m: Mark) => { if (typeof m === 'string' && typeof out.at(-1) === 'string') out[out.length - 1] += m; else if (m !== '') out.push(m); };
  for (const m of s.matchAll(FOUND)) {
    const g = m.groups!; put(s.slice(at, m.index)); at = m.index + m[0].length;
    if (g.code) put({ kind: 'code', text: /^ .*\S.* $/s.test(g.in) ? g.in.slice(1, -1) : g.in }); else if (g.esc) put(g.esc[1]); else if (g.link) put({ kind: 'link', url: g.url, in: marks(g.name).map((x) => typeof x === 'object' && x.kind === 'link' ? x.url : x) });
    else if (g.file) put({ kind: 'file', path: g.path, in: marks(g.title) }); else if (g.br) put({ kind: 'break' });
    else if (g.bare) { const whole = g.bare.replace(/^<|>$/g, ''), url = whole.replace(/[.,;:!?'*_~]+$/, ''); put({ kind: 'link', url, in: [url] }); put(whole.slice(url.length)); }
    else if (g.bold) put({ kind: 'bold', in: marks(g.bold) }); else if (g.gone) put({ kind: 'gone', in: marks(g.gone) }); else put({ kind: 'italic', in: marks(g.star ?? g.under) });
  }
  put(s.slice(at)); return out;
}

/** The same words without the formatting, for pasting somewhere else. Code stays as it is. */
export function plain(text: string): string {
  const say = (list: Mark[]): string => list.map((m) => typeof m === 'string' ? m : m.kind === 'code' ? m.text : m.kind === 'break' ? '\n' : m.kind === 'link' && say(m.in) !== m.url ? `${say(m.in)} (${m.url})` : say(m.in)).join('');
  let inside = ''; return text.split('\n').flatMap((l) => { const f = FENCE.exec(l); if (inside ? l.trim().startsWith(inside) && !l.trim().replaceAll(inside[0], '') : f) { inside = inside ? '' : f![2]; return []; } return [inside ? l : say(marks(l))]; }).join('\n').trim();
}

const WORDS: Record<string, [string, string]> = { // words that mean something, and how a comment starts
  lua: ['and break continue do else elseif end export false for function if in local nil not or repeat return self then true type until while', String.raw`--\[(=*)\[[^]*?(?:\]\1\]|(?![^]))|--.*`],
  js: ['async await break case catch class const continue default delete do else export extends false finally for from function if import in instanceof interface let new null of return static super switch this throw true try type typeof undefined var void while yield', String.raw`\/\*[^]*?(?:\*\/|(?![^]))|\/\/.*`],
  py: ['and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield', '#.*'],
  sh: ['case do done elif else esac exit export fi for function if in local return then while', String.raw`(?<=^|\s)#.*`], json: ['true false null', '(?!)'],
};
const SAME: Record<string, string> = { luau: 'lua', javascript: 'js', jsx: 'js', ts: 'js', tsx: 'js', typescript: 'js', mjs: 'js', python: 'py', bash: 'sh', shell: 'sh', powershell: 'sh', ps1: 'sh', jsonc: 'json' };
/** Code cut into pieces to colour. Together they are always the same text again. */
export function colours(lang: string, code: string): { kind: '' | 'word' | 'text' | 'note' | 'number'; text: string }[] {
  const key = lang.toLowerCase(), one = WORDS[SAME[key] ?? key]; if (!one || code.length > 40_000) return [{ kind: '', text: code }];
  const re = new RegExp(String.raw`(?<note>${one[1]})|(?<text>"(?:\\[^]|[^"\\\n])*"?|'(?:\\[^]|[^'\\\n])*'?|\x60(?:\\[^]|[^\x60\\])*\x60?)|(?<word>(?<![\w.])(?:${one[0].replaceAll(' ', '|')})(?!\w))|(?<number>(?<![\w.])(?:0x[\da-fA-F_]+|\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?)(?!\w))`, 'gm'), out: ReturnType<typeof colours> = []; let at = 0;
  for (const m of code.matchAll(re)) { if (!m[0]) continue; if (m.index > at) out.push({ kind: '', text: code.slice(at, m.index) }); out.push({ kind: (['note', 'text', 'word', 'number'] as const).find((k) => m.groups![k] !== undefined)!, text: m[0] }); at = m.index + m[0].length; }
  if (at < code.length) out.push({ kind: '', text: code.slice(at) }); return out;
}
