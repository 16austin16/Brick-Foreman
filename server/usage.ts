import type { Db } from './db.ts';

/** What a session has used in total so far, earlier runs included. Codex names no price. */
export interface Total { cost: number | null; input: number; cached: number; output: number; /** Paid with the owner's API key. */ key?: true }
export interface Used { who: 'orchestrator' | 'agent' | 'reviewer' | 'study'; name: string; provider: string; model: string; effort: string; session: string | null; ms: number; game: number | null; task: number | null }
export interface UsageRow { name: string; model: string; provider: string; runs: number; cost: number; input: number; output: number; id: number | null }
export interface Usage { total: { cost: number; input: number; output: number; runs: number; unpriced: number }; agents: UsageRow[]; games: UsageRow[]; tasks: UsageRow[]; saved: Saved }
/** What the AI on this PC read and wrote instead of a plan. */
export interface Saved { tasks: number; input: number; output: number; /** In dollars, at what the owner's own Scripters cost for as many tokens on Claude. Null: none has worked yet. */ worth: number | null; /** Work that an account had to take over, so it saved nothing. */ lost: { tasks: number; tokens: number } }
/** How full the plan is. Percentages are for the whole account, not only this app. */
export interface PlanLimit { name: string; percent: number; resets: string | null; /** The models that share this limit, when a plan has several such allowances. */ group?: string; /** About how much of the percentage this app used itself (server/planshare.ts). Null: not known yet. */ own?: number | null }

/** What came on top of what is written down already. Lower than before: the count started again. */
export const onTop = (now: number, before: number) => now >= before ? now - before : now;
/** Writes down what one run added and returns its price. A resumed session reports everything since it began, so what is already written down comes off. */
export function record(db: Db, u: Used, t: Total | undefined): number {
  if (!t || !(t.cost || t.output)) return 0;
  const was = u.session ? db.get<Total>('SELECT TOTAL(cost) cost, TOTAL(input) input, TOTAL(cached) cached, TOTAL(output) output FROM usage WHERE session=?', u.session)! : { cost: 0, input: 0, cached: 0, output: 0 };
  const added = (k: 'cost' | 'input' | 'cached' | 'output') => onTop(t[k] ?? 0, was[k] ?? 0);
  const cost = t.cost === null ? null : added('cost');
  db.run('INSERT INTO usage(game_id, task_id, who, name, provider, model, effort, session, cost, input, cached, output, ms, created, key) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    u.game, u.task, u.who, u.name, u.provider, u.model, u.effort, u.session, cost, added('input'), added('cached'), added('output'), u.ms, Date.now(), t.key ? 1 : null);
  return cost ?? 0;
}

/** `over`: tasks the AI on this PC did not finish. */
export function usage(db: Db, since: number, game: number | null, over: number[] = []): Usage {
  const where = `u.created>=? AND (? IS NULL OR u.game_id=?)`, p = [since, game, game], sums = 'COUNT(*) runs, TOTAL(u.cost) cost, TOTAL(u.input) input, TOTAL(u.output) output', order = 'ORDER BY cost DESC, TOTAL(u.input)+TOTAL(u.output) DESC';
  const list = JSON.stringify(over), here = (which: string) => db.get<{ tasks: number; input: number; output: number }>(`SELECT COUNT(DISTINCT u.task_id) tasks, TOTAL(u.input) input, TOTAL(u.output) output FROM usage u WHERE ${where} AND u.provider='local' AND ${which} (SELECT value FROM json_each(?))`, ...p, list)!, did = here('u.task_id NOT IN'), lost = here('u.task_id IN');
  const own = db.get<{ cost: number; tokens: number }>(`SELECT TOTAL(u.cost) cost, TOTAL(u.input)+TOTAL(u.output) tokens FROM usage u JOIN tasks t ON t.id=u.task_id WHERE t.role='scripter' AND u.who='agent' AND u.provider='claude' AND u.cost>0 AND u.output>0`)!;
  return {
    saved: { ...did, worth: own.tokens ? (did.input + did.output) * own.cost / own.tokens : null, lost: { tasks: lost.tasks, tokens: lost.input + lost.output } },
    total: db.get(`SELECT ${sums}, COUNT(*)-COUNT(u.cost) unpriced FROM usage u WHERE ${where}`, ...p)!,
    agents: db.all(`SELECT u.name, u.model, u.provider, NULL id, ${sums} FROM usage u WHERE ${where} GROUP BY u.who, u.name, u.model, u.provider ${order}`, ...p),
    games: db.all(`SELECT COALESCE(g.name, (SELECT r.name || ' (removed)' FROM removed_games r WHERE r.id=u.game_id), 'Learning styles') name, '' model, '' provider, u.game_id id, ${sums} FROM usage u LEFT JOIN games g ON g.id=u.game_id WHERE ${where} GROUP BY u.game_id ${order}`, ...p),
    tasks: db.all(`SELECT t.title name, '' model, '' provider, t.id id, ${sums} FROM usage u JOIN tasks t ON t.id=u.task_id WHERE ${where} GROUP BY t.id ${order} LIMIT 10`, ...p),
  };
}
