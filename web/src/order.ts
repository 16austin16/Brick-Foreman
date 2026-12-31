import type { LiveTask } from './api.ts';

type Of = Pick<LiveTask, 'id' | 'status' | 'busy' | 'depends_on' | 'urgent'>;
/** The tasks that have to be in the game before this one can start. */
export function waitsFor<T extends Of>(t: Of, all: T[]): T[] {
  return (JSON.parse(t.depends_on) as number[]).map((d) => all.find((x) => x.id === d)).filter((x): x is T => !!x && !['approved', 'unneeded'].includes(x.status));
}
/** Agents at work first, then what is with the Reviewer, what needs the owner, what is stopped, and at the end what has not started, the next one to start first. */
export function inOrder<T extends Of>(some: T[], all: T[]): T[] {
  const place = (t: T) => t.status === 'checking' ? 1 : t.busy || t.status === 'running' ? 0 : t.status === 'queued' ? (waitsFor(t, all).length ? 6 : 5) : ({ waiting: 2, failed: 2, review: 3 } as Record<string, number>)[t.status] ?? 4;
  return some.map((t) => ({ t, at: place(t) })).sort((a, b) => a.at - b.at || (a.at > 4 ? b.t.urgent - a.t.urgent : 0) || a.t.id - b.t.id).map((x) => x.t);
}
