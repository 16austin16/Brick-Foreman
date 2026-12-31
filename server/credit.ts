// The owner's API key beside their plan: how much of it the agents may use each month, and how much of that is gone.
// Anthropic does not tell an app what is left on a key, so this counts what the app's own runs cost.
import type { Db } from './db.ts';

/** With a plan: never, before the plan, or only while the plan is used up. */
export type KeyUse = 'off' | 'first' | 'after';
export interface Credit { use: KeyUse; /** Dollars there are each month; 0: no limit, only when everything runs on the key. */ month: number; /** Dollars of it that agents leave alone. */ keep: number; /** The day of the month it is full again. */ day: number }
export interface CreditInfo extends Credit { /** 'only': all of Claude runs on the key. 'beside': there is a plan too. Null: no key that works. */ how: 'only' | 'beside' | null; spent: number; /** What agents may still use; null: no limit. */ left: number | null; since: number; again: number; /** Anthropic refused the key because nothing is left on it. */ empty: boolean }
export const NO_CREDIT: Credit = { use: 'off', month: 0, keep: 0, day: 1 };
/** Too little to start another run with. */
export const LITTLE = 0.25;

export function cleanCredit(c: Credit): Credit {
  const { use, month, keep, day } = c, money = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 100_000;
  if (use !== 'off' && use !== 'first' && use !== 'after') throw new Error('Unknown choice');
  if (!money(month) || !money(keep)) throw new Error('Give an amount in dollars between 0 and 100,000');
  if (use !== 'off' && !month) throw new Error('Say how much there is each month');
  if (month && keep >= month) throw new Error('Keep less than there is each month');
  if (!Number.isInteger(day) || day < 1 || day > 31) throw new Error('Choose a day between 1 and 31');
  return { use, month: Math.round(month * 100) / 100, keep: month ? Math.round(keep * 100) / 100 : 0, day };
}
/** The month that runs now, from the day it is full again to the next one. A day that a month does not have is its last. */
export function monthOf(now: number, day: number): [number, number] {
  const d = new Date(now), at = (add: number) => { const y = d.getFullYear(), m = d.getMonth() + add; return new Date(y, m, Math.min(day, new Date(y, m + 1, 0).getDate())).getTime(); };
  return now >= at(0) ? [at(0), at(1)] : [at(-1), at(0)];
}
/** What runs that ended cost on the key since then. */
export const paidSince = (db: Db, since: number) => db.get<{ n: number }>('SELECT TOTAL(cost) n FROM usage WHERE key=1 AND created>=?', since)!.n;
