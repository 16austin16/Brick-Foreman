import type { Db } from './db.ts';

/** What a session has used in total so far, earlier runs included. Codex names no price. */
export interface Total { cost: number | null; input: number; cached: number; output: number; /** Paid with the owner's API key. */ key?: true }
export interface Used { who: 'orchestrator' | 'agent' | 'reviewer' | 'study'; name: string; provider: string; model: string; effort: string; session: string | null; ms: number; game: number | null; task: number | null }
export interface UsageRow { name: string; model: string; provider: string; runs: number; cost: number; input: number; output: number; id: number | null }
export interface Usage { total: { cost: number; input: number; output: number; runs: number; unpriced: number }; agents: UsageRow[]; games: UsageRow[]; tasks: UsageRow[] }
/** How full the plan is. Percentages are for the whole account, not only this app. */
export interface PlanLimit { name: string; percent: number; resets: string | null }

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

export function usage(db: Db, since: number, game: number | null): Usage {
  const where = `u.created>=? AND (? IS NULL OR u.game_id=?)`, p = [since, game, game], sums = 'COUNT(*) runs, TOTAL(u.cost) cost, TOTAL(u.input) input, TOTAL(u.output) output', order = 'ORDER BY cost DESC, TOTAL(u.input)+TOTAL(u.output) DESC';
  return {
    total: db.get(`SELECT ${sums}, COUNT(*)-COUNT(u.cost) unpriced FROM usage u WHERE ${where}`, ...p)!,
    agents: db.all(`SELECT u.name, u.model, u.provider, NULL id, ${sums} FROM usage u WHERE ${where} GROUP BY u.who, u.name, u.model, u.provider ${order}`, ...p),
    games: db.all(`SELECT COALESCE(g.name, (SELECT r.name || ' (removed)' FROM removed_games r WHERE r.id=u.game_id), 'Learning styles') name, '' model, '' provider, u.game_id id, ${sums} FROM usage u LEFT JOIN games g ON g.id=u.game_id WHERE ${where} GROUP BY u.game_id ${order}`, ...p),
    tasks: db.all(`SELECT t.title name, '' model, '' provider, t.id id, ${sums} FROM usage u JOIN tasks t ON t.id=u.task_id WHERE ${where} GROUP BY t.id ${order} LIMIT 10`, ...p),
  };
}
