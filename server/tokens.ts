// Where the tokens go: reads the conversations Claude Code saved on this PC, in a program of its own (tokens-worker.ts), and says what was thinking, writing, new or read again.
import { fork, type ChildProcess } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { constants, setPriority } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Db } from './db.ts';
import { sessionsDir } from './sessions.ts';

/** Tokens of one day in one conversation. A tool has: calls, tokens it brought in, pictures, and tokens of it that later steps read again. */
export interface Day { steps: number; think: number; write: number; /** What was thought and written is stored in the chat once more. */ stored: number; fresh: number; reread: number; again: number; chat: number; tools: Record<string, [number, number, number, number]>; loads: Record<Why, [number, number]> }
/** Why a whole chat was read at full price again: a long pause, old pictures that were dropped, a summary, or something else. */
export type Why = 'pause' | 'pictures' | 'summary' | 'other';
export type Days = Record<string, Day>;

const day = (): Day => ({ steps: 0, think: 0, write: 0, stored: 0, fresh: 0, reread: 0, again: 0, chat: 0, tools: {}, loads: { pause: [0, 0], pictures: [0, 0], summary: [0, 0], other: [0, 0] } });
/** The date where the owner is, so "Today" is their day. */
export const dayOf = (at: number) => { const d = new Date(at); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const PICTURE_TOKENS = 1500, HOUR = 3_600_000, short = (tool: string) => tool.split('__').pop()!;

/** Takes a saved conversation line by line. */
export function counter() {
  interface Step { at: number; u: any; seen: number; before: [tool: string, weight: number, pictures: number][] }
  const days: Days = {}, names = new Map<string, string>(), known = new Set<string>(); let now: Step | null = null, nowId = '', before: Step['before'] = [], prev = 0, wrote = 0, last = 0, pictures = 0, open: Record<string, number> = {};
  function close() {
    const s = now; now = null; if (!s) return; const u = s.u, asked = u.input_tokens ?? 0, stored = u.cache_creation_input_tokens ?? 0, kept = u.cache_read_input_tokens ?? 0, out = u.output_tokens ?? 0, size = asked + stored + kept; if (!size) return;
    const d = days[dayOf(s.at)] ??= day(), summed = prev > 0 && size < prev * 0.6, gone = summed ? size - kept : prev ? Math.max(0, Math.min(prev, size) - kept) : 0, lost = gone > 15_000 || summed ? gone : 0, rest = asked + stored - lost, own = summed ? 0 : Math.min(wrote, rest);
    d.steps++; d.chat += size; d.reread += kept; d.again += lost; d.stored += own; d.fresh += rest - own; const write = Math.min(out, s.seen); d.write += write; d.think += out - write;
    if (summed) { open = {}; pictures = 0; } for (const [, , p] of s.before) pictures += p;
    if (lost) { const why: Why = summed ? 'summary' : s.at - last > 0.9 * HOUR ? 'pause' : pictures >= 100 ? 'pictures' : 'other'; d.loads[why][0]++; d.loads[why][1] += lost; }
    const all = s.before.reduce((n, [, w]) => n + w, 0) || 1, came = prev && !summed ? Math.max(0, rest - own) : 0; const tool = (n: string) => d.tools[n] ??= [0, 0, 0, 0];
    for (const [n, w, p] of s.before) { const t = tool(n), k = came * w / all; t[0]++; t[1] += k; t[2] += p; open[n] = (open[n] ?? 0) + k; }
    for (const n in open) tool(n)[3] += open[n]; prev = size; wrote = out; last = s.at;
  }
  return {
    line(l: string) {
      const kind = /"type":"(assistant|user)"/.exec(l); if (!kind) return; let j: any; try { j = JSON.parse(l); } catch { return; }
      const m = j.message; if (!m) return;
      if (j.type === 'assistant') {
        if (m.id !== nowId) { close(); if (known.has(m.id)) { nowId = ''; return; } known.add(m.id); nowId = m.id; now = { at: Date.parse(j.timestamp) || 0, u: {}, seen: 0, before }; before = []; }
        if (!now) return; if (m.usage) now.u = m.usage;
        for (const b of m.content ?? []) if (b.type === 'tool_use') { names.set(b.id, short(b.name)); now.seen += JSON.stringify(b.input).length / 3; } else if (b.type === 'text') now.seen += b.text.length / 4;
      } else if (j.type === 'user' && !j.isCompactSummary) {
        const c = m.content; if (typeof c === 'string') { before.push(['', c.length / 3.3, 0]); return; }
        for (const b of c ?? []) {
          if (b.type !== 'tool_result') { before.push(['', b.type === 'image' ? PICTURE_TOKENS : (b.text?.length ?? 0) / 3.3, b.type === 'image' ? 1 : 0]); continue; }
          const parts: any[] = typeof b.content === 'string' ? [{ text: b.content }] : b.content ?? [], n = parts.filter((p) => p.type === 'image').length;
          before.push([names.get(b.tool_use_id) ?? '', parts.reduce((k, p) => k + (p.text?.length ?? 0) / 3.3, 0) + n * PICTURE_TOKENS, n]);
        }
      }
    },
    done(): Days { close(); for (const d of Object.values(days)) { for (const k of ['think', 'write', 'stored', 'fresh', 'reread', 'again', 'chat'] as const) d[k] = Math.round(d[k]); for (const t of Object.values(d.tools)) { t[1] = Math.round(t[1]); t[3] = Math.round(t[3]); } } return days; },
  };
}

/** What a token costs next to a new one. Worked out from what Claude Code reported for hundreds of runs: Opus and Sonnet are within a tenth of each other. */
const KEPT = 0.027, OUT = 2.7;
export const PARTS = ['think', 'write', 'fresh', 'reread', 'again'] as const;
export type Part = typeof PARTS[number];
export interface TokenRow { who: string; name: string; model: string; effort: string; cost: number; steps: number; /** How long the chat is on average, in tokens. */ chat: number; parts: Record<Part, number>; tools: { name: string; calls: number; each: number; pictures: number; cost: number }[]; loads: Record<Why, { times: number; cost: number }> }
export interface Tip { id: string; cost: number; title: string; text: string; /** Where in the app it can be changed. */ to?: string }
export interface TokenUse { state: 'reading' | 'ready' | 'none'; done: number; of: number; cost: number; rows: TokenRow[]; tips: Tip[]; /** Runs without a saved Claude conversation, such as those on Codex. */ missing: number }

/** Splits what a group of runs really cost by what its conversations show. */
export function split(g: Pick<TokenRow, 'who' | 'name' | 'model' | 'effort' | 'cost'>, days: Day[]): TokenRow {
  const t = day(); for (const d of days) { for (const k of ['steps', 'think', 'write', 'stored', 'fresh', 'reread', 'again', 'chat'] as const) t[k] += d[k]; for (const [n, v] of Object.entries(d.tools)) { const x = t.tools[n] ??= [0, 0, 0, 0]; v.forEach((a, i) => { x[i] += a; }); } for (const w of Object.keys(t.loads) as Why[]) { t.loads[w][0] += d.loads[w][0]; t.loads[w][1] += d.loads[w][1]; } }
  const out = t.think + t.write || 1, w = { think: t.think * OUT + t.stored * t.think / out, write: t.write * OUT + t.stored * t.write / out, fresh: t.fresh, reread: t.reread * KEPT, again: t.again }, all = PARTS.reduce((n, p) => n + w[p], 0) || 1, one = g.cost / all;
  return { ...g, steps: t.steps, chat: t.steps ? Math.round(t.chat / t.steps) : 0, parts: Object.fromEntries(PARTS.map((p) => [p, w[p] * one])) as TokenRow['parts'],
    tools: Object.entries(t.tools).filter(([n]) => n).map(([name, [calls, came, pictures, later]]) => ({ name, calls, each: calls ? Math.round(came / calls) : 0, pictures, cost: (came + later * KEPT) * one })).filter((x) => x.calls).sort((a, b) => b.cost - a.cost).slice(0, 6),
    loads: Object.fromEntries((Object.entries(t.loads) as [Why, [number, number]][]).map(([k, [times, n]]) => [k, { times, cost: n * one }])) as TokenRow['loads'] };
}
const names = (l: TokenRow[]) => { const n = [...new Set(l.map((r) => r.name))]; return n.length < 3 ? n.join(' and ') : `${n.slice(0, 2).join(', ')} and ${n.length - 2} more`; }, add = (l: TokenRow[], f: (r: TokenRow) => number) => l.reduce((n, r) => n + f(r), 0), times = (n: number) => n === 1 ? 'once' : `${n} times`;
/** What stands out, the most expensive first. Only what the owner can do something about. */
export function tips(rows: TokenRow[]): Tip[] {
  const cost = add(rows, (r) => r.cost), out: Tip[] = [], big = (x: number) => x >= Math.max(1, cost * 0.02); if (!cost) return out;
  const deep = rows.filter((r) => ['xhigh', 'max'].includes(r.effort) && r.parts.think > r.cost * 0.3), thought = add(deep, (r) => r.parts.think); if (big(thought)) out.push({ id: 'think', cost: thought, title: `Extra high thinking: ${names(deep)}`, text: `Thinking is ${Math.round(thought / add(deep, (r) => r.cost) * 100)}% of what they use. High is enough for simple work. Keep extra high for the hard parts.`, to: 'settings/agents' });
  const checks = rows.filter((r) => r.who === 'reviewer'), checked = add(checks, (r) => r.cost); if (checked > cost * 0.12) out.push({ id: 'checks', cost: checked, title: 'Checks by the Reviewer', text: `They are ${Math.round(checked / cost * 100)}% of everything. A lower thinking level or a smaller model for the Reviewer makes each check cheaper, but it can miss more.`, to: 'settings/agents' });
  const long = rows.filter((r) => r.chat > 300_000), carried = add(long, (r) => r.parts.reread); if (big(carried)) out.push({ id: 'long', cost: carried, title: `Long chats: ${names(long)}`, text: `Each step reads the whole chat again, here about ${Math.round(add(long, (r) => r.chat * r.steps) / add(long, (r) => r.steps) / 1000)},000 tokens. Fewer, larger messages use less than many small ones.` });
  const load = (w: Why) => { const l = rows.filter((r) => r.loads[w].times); return { l, n: add(l, (r) => r.loads[w].times), cost: add(l, (r) => r.loads[w].cost) }; };
  const pics = load('pictures'); if (big(pics.cost)) out.push({ id: 'pictures', cost: pics.cost, title: `Many pictures in one chat: ${names(pics.l)}`, text: `Old pictures are dropped when a chat has too many. Then all of it is read at full price again, which happened ${times(pics.n)}. Ask for fewer pictures at a time.` });
  const pause = load('pause'); if (big(pause.cost)) out.push({ id: 'pause', cost: pause.cost, title: `Going on after more than an hour: ${names(pause.l)}`, text: `Claude keeps a chat ready for an hour. After that it is read at full price again, which happened ${times(pause.n)}. Answering sooner, or several things in one message, avoids some of it.` });
  const tool = rows.flatMap((r) => r.tools.map((t) => ({ r, t }))).sort((a, b) => b.t.cost - a.t.cost)[0]; if (tool && big(tool.t.cost)) out.push({ id: 'tool', cost: tool.t.cost, title: `${tool.r.name}: results of ${tool.t.name}`, text: `This brings in the most: ${tool.t.calls.toLocaleString('en-US')} calls with about ${tool.t.each.toLocaleString('en-US')} tokens each${tool.t.pictures ? `, and ${tool.t.pictures.toLocaleString('en-US')} pictures` : ''}.` });
  return out.sort((a, b) => b.cost - a.cost);
}

/** Reads what is new since last time, one conversation after the other, and keeps the counts, never what was said. */
export function tokens({ db, changed, dir = sessionsDir }: { db: Db; changed: () => void; dir?: () => string }) {
  let child: ChildProcess | undefined, queue: { id: string; path: string; key: string }[] = [], done = 0, of = 0; const failed = new Set<string>();
  const key = (p: string) => { const s = statSync(p); return `1 ${s.size} ${Math.round(s.mtimeMs)}`; };
  /** Where each conversation is. One that moved with its game is there twice; the larger one is the newer. */
  function files(want: Set<string>) {
    const at = new Map<string, { path: string; key: string; size: number }>(); let all: string[] = []; try { all = readdirSync(dir()); } catch { return at; }
    for (const d of all) { let l: string[] = []; try { l = readdirSync(join(dir(), d)); } catch { continue; } for (const f of l) { const id = f.endsWith('.jsonl') ? f.slice(0, -6) : ''; if (!want.has(id)) continue; const path = join(dir(), d, f); try { const size = statSync(path).size; if (size > (at.get(id)?.size ?? -1)) at.set(id, { path, size, key: key(path) }); } catch { /* gone meanwhile */ } } }
    return at;
  }
  function stop() { queue = []; const c = child; child = undefined; c?.kill(); }
  function next() {
    const j = queue[0]; if (!j) { stop(); changed(); return; } if (child) { child.send(j.path); return; }
    const c = child = fork(fileURLToPath(new URL('./tokens-worker.ts', import.meta.url)), [], { env: { ELECTRON_RUN_AS_NODE: '1', ...(process.env.SystemRoot && { SystemRoot: process.env.SystemRoot }) }, stdio: ['ignore', 'ignore', 'ignore', 'ipc'], execArgv: [], windowsHide: true } as any);
    try { if (c.pid) setPriority(c.pid, constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* then as fast as the rest */ }
    const over = (days: Days | null) => { const q = queue.shift(); if (!q) return; done++; if (days) db.run('INSERT INTO token_reads(session, key, days) VALUES(?,?,?) ON CONFLICT(session) DO UPDATE SET key=excluded.key, days=excluded.days', q.id, q.key, JSON.stringify(days)); else failed.add(`${q.id} ${q.key}`); if (done % 5 === 0) changed(); next(); };
    c.on('message', (m: any) => { if (child === c) over(m.days ?? null); }); c.on('error', () => {}); c.on('close', () => { if (child === c) { child = undefined; over(null); } }); c.send(j.path);
  }
  return {
    use(since: number, game: number | null): TokenUse {
      const runs = db.all<{ session: string | null; who: string; name: string; model: string; effort: string; provider: string; cost: number | null }>('SELECT session, who, name, model, effort, provider, cost FROM usage WHERE created>=? AND (? IS NULL OR game_id=?) ORDER BY id', since, game, game);
      const mine = runs.filter((r) => r.session && r.provider === 'claude'), at = files(new Set(mine.map((r) => r.session!))), have = new Map(db.all<{ session: string; key: string; days: string }>('SELECT session, key, days FROM token_reads').map((r) => [r.session, r]));
      if (!queue.length) { const todo = [...at].filter(([id, f]) => have.get(id)?.key !== f.key && !failed.has(`${id} ${f.key}`)).map(([id, f]) => ({ id, path: f.path, key: f.key })); if (todo.length) { queue = todo; done = 0; of = todo.length; next(); } }
      if (queue.length) return { state: 'reading', done, of, cost: 0, rows: [], tips: [], missing: 0 };
      const groups = new Map<string, { row: Pick<TokenRow, 'who' | 'name' | 'model' | 'effort' | 'cost'>; ids: Set<string> }>(), whose = new Map(mine.map((r) => [r.session!, `${r.who}/${r.name}/${r.model}/${r.effort}`])), from = dayOf(since); let missing = runs.length - mine.length;
      for (const r of mine) { if (!have.has(r.session!)) { missing++; continue; } const k = whose.get(r.session!)!, [who, name, model, effort] = [r.who, r.name, r.model, r.effort], g = groups.get(k) ?? { row: { who, name, model, effort, cost: 0 }, ids: new Set<string>() }; if (`${who}/${name}/${model}/${effort}` === k) Object.assign(g.row, { who, name, model, effort }); g.row.cost += r.cost ?? 0; g.ids.add(r.session!); groups.set(k, g); }
      const rows = [...groups.values()].map((g) => split(g.row, [...g.ids].flatMap((id) => Object.entries(JSON.parse(have.get(id)!.days) as Days).filter(([d]) => d >= from).map(([, d]) => d)))).filter((r) => r.steps && r.cost).sort((a, b) => b.cost - a.cost);
      return { state: rows.length ? 'ready' : 'none', done: 0, of: 0, cost: add(rows, (r) => r.cost), rows, tips: tips(rows), missing };
    },
    stop,
  };
}
