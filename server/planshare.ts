import type { Db } from './db.ts';
import { side } from './runner.ts';
import type { PlanLimit } from './usage.ts';

// A plan only says how full it is for the whole account. How much of that this app used is worked out here: what its
// runs used is known, so the bar is watched while they work, and that gives what one unit of use moves it. Anything
// else the owner does with the plan can only move the bar more, never less, so the low end of what was seen counts.

/** An allowance that runs out on its own. Google's paid plan has two. */
export const ALLOWANCES = ['claude', 'codex', 'gemini', 'gemini-claude'] as const;
export type Allowance = typeof ALLOWANCES[number];
/** How many percent of each limit this app may use itself; 0: as much as there is. */
export interface Share { week: number; hours: number }
export type Shares = Record<Allowance, Share>;
export const NO_SHARES: Shares = { claude: { week: 0, hours: 0 }, codex: { week: 0, hours: 0 }, gemini: { week: 0, hours: 0 }, 'gemini-claude': { week: 0, hours: 0 } };
export function cleanShares(s: Shares): Shares {
  const one = (n: unknown) => { if (!Number.isInteger(n) || (n as number) < 0 || (n as number) > 100) throw new Error('Choose a percentage between 1 and 100'); return n as number; };
  return Object.fromEntries(ALLOWANCES.map((a) => [a, { week: one(s[a].week), hours: one(s[a].hours) }])) as Shares;
}
export const allowance = (provider: string, groupOrModel = ''): Allowance => provider === 'gemini' && side(groupOrModel) === 'claude' ? 'gemini-claude' : provider as Allowance;
/** Which of the two limits this is, and how long it runs. Null: a limit of one model, or another length. */
export const spanOf = (x: PlanLimit): { kind: keyof Share; ms: number } | null => x.name === 'This week' ? { kind: 'week', ms: 7 * 86_400_000 } : x.name === 'Current 5 hours' ? { kind: 'hours', ms: 5 * 3_600_000 } : null;

/** One number for what a run used: its price, or for a plan that names none, tokens by what they usually cost beside each other. */
export const units = (t: { cost: number | null; input: number; cached: number; output: number }) => t.cost ?? (Math.max(0, t.input - t.cached) + 0.1 * t.cached + 6 * t.output) / 1e6;
/** A run that is not written down yet. */
export interface Live { provider: string; model: string; units: number; since: number }

interface Watch { /** When this limit began. */ start: number; /** The bar where the stretch began, and where it was last. */ from: number; last: number; /** Use by model at those two moments. */ base: Record<string, number>; seen: Record<string, number>; /** When the app's use last grew. */ busy: number }
/** Measured in a better way than before: what was learned the old way is left behind. */ const WAY = 2;
interface Kept { way: number; watch: Record<string, Watch>; rates: Record<string, Record<string, number[]>> }
/** Shorter stretches say little, because most plans only give whole percents. */ const STRETCH = { week: 3, hours: 6 };
/** A bar can move this long after the work that moved it. */ const LATE = 180_000;
/** The low end of what was seen, but not the very lowest: that one is often only rounding. */
const low = (l: number[]) => [...l].sort((a, b) => a - b)[Math.floor((l.length - 1) / 4)];

export function openShares(db: Db) {
  let now: Kept = { way: WAY, watch: {}, rates: {} }; try { const v = JSON.parse(db.get<{ value: string }>(`SELECT value FROM settings WHERE key='share-rates'`)?.value ?? ''); if (v?.way === WAY && v.watch && v.rates) now = v; } catch { /* nothing yet */ }
  const keep = () => db.run('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', 'share-rates', JSON.stringify(now));
  /** What the app used of an allowance since then, by model. What the API key paid for is not the plan's. Of a run that was under way, only the part after that. */
  const used = (a: Allowance, start: number, live: Live[], at: number) => {
    const sum: Record<string, number> = {}, add = (model: string, n: number, from: number, to: number) => { if (n > 0) sum[model] = (sum[model] ?? 0) + n * Math.min(1, (to - start) / Math.max(1, to - from)); };
    const provider = a === 'gemini-claude' ? 'gemini' : a;
    for (const r of db.all<{ model: string | null; cost: number | null; input: number; cached: number; output: number; ms: number; created: number }>('SELECT model, cost, input, cached, output, ms, created FROM usage WHERE provider=? AND key IS NULL AND created>?', provider, start)) if (allowance(provider, r.model ?? '') === a) add(r.model ?? '', units(r), r.created - r.ms, r.created);
    for (const r of live) if (allowance(r.provider, r.model) === a) add(r.model, r.units, Math.min(r.since, at - 1), at);
    return sum;
  };
  return {
    /** Takes a new look at the plan and adds to each limit how much of it this app used. Null: not known yet. */
    see(provider: string, list: PlanLimit[], live: Live[], at = Date.now()): PlanLimit[] {
      const next = list.map((x) => {
        const span = spanOf(x), end = x.resets ? Date.parse(x.resets) : NaN; if (!span || Number.isNaN(end)) return span && x.percent < 0.5 ? { ...x, own: 0 } : x;
        const a = allowance(provider, x.group), key = `${a} ${span.kind}`, start = end - span.ms, use = used(a, start, live, at), rates = now.rates[key] ??= {}, w = now.watch[key];
        const since = (from: Record<string, number>) => Object.entries(use).map(([m, n]) => [m, n - (from[m] ?? 0)] as const).filter(([, n]) => n > 1e-6);
        if (!w || Math.abs(w.start - start) > 600_000 || x.percent < w.last - 1) now.watch[key] = { start, from: x.percent, last: x.percent, base: use, seen: use, busy: at };
        else {
          // The app did nothing for a while, so that was something else. Steps back of a bar that is not steady count either way.
          if (since(w.seen).length || live.some((r) => allowance(r.provider, r.model) === a)) w.busy = at; if (x.percent < w.last || at - w.busy > LATE) w.from += x.percent - w.last;
          w.last = x.percent; w.seen = use; const moved = x.percent - w.from, did = since(w.base), all = did.reduce((n, [, u]) => n + u, 0), most = did.sort((p, q) => q[1] - p[1])[0];
          if (moved >= STRETCH[span.kind] && x.percent < 99.5) { if (most && most[1] >= 0.8 * all) rates[most[0]] = [...rates[most[0]] ?? [], moved / all].slice(-12); Object.assign(w, { from: x.percent, base: use }); }
        }
        const known = Object.values(rates).map(low), any = known.sort((p, q) => p - q)[Math.floor((known.length - 1) / 2)]; let own: number | null = 0;
        for (const [m, n] of Object.entries(use)) { const r = rates[m] ? low(rates[m]) : any; own = r === undefined || own === null ? null : own + r * n; }
        return { ...x, own: own === null ? null : Math.min(x.percent, own) };
      });
      keep(); return next;
    },
  };
}
