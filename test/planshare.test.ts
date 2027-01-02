import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openDb } from '../server/db.ts';
import { openShares, spanOf, units, type Live } from '../server/planshare.ts';

const WEEK = 7 * 86_400_000, MIN = 60_000, T = Date.parse('2027-01-04T19:00:00Z');
const open = () => { const db = openDb(join(mkdtempSync(join(tmpdir(), 'bf-share-')), 'x.db')); db.run('PRAGMA synchronous=OFF'); return db; };
const run = (db: any, provider: string, model: string, cost: number | null, created: number, ms = 0, more: { key?: 1; input?: number; output?: number } = {}) => db.run('INSERT INTO usage(provider, model, cost, input, cached, output, ms, created, key) VALUES(?,?,?,?,0,?,?,?,?)', provider, model, cost, more.input ?? 0, more.output ?? 0, ms, created, more.key ?? null);
const week = (percent: number, group?: string) => [{ name: 'This week', percent, resets: new Date(T + WEEK).toISOString(), ...(group ? { group } : {}) }];

test('what the app used of a plan is found out although other things use it too', () => {
  // A plan where a dollar is 0.05%. The app and something else work in turns and at the same time; the plan only says whole percents.
  for (const seed of [1, 2, 3, 4, 5]) {
    const db = open(), s = openShares(db); let x = seed * 9973, app = 0, other = 0, now = T + MIN, out: any; const rnd = () => (x = (x * 48271) % 2147483647) / 2147483647;
    for (let i = 0; i < 900; i++) { now += 2 * MIN; const hour = Math.floor(i / 30) % 4; // both, only the app, only the other, the app alone again
      if (hour !== 2) { const d = 1 + rnd() * 3; app += d; run(db, 'claude', rnd() < 0.9 ? 'claude-opus-5-6' : 'claude-sonnet-5-6', d, now); } if (hour === 0 || hour === 2) other += 1 + rnd() * 2;
      const total = (app + other) * 0.05; if (total > 99) break; out = s.see('claude', week(Math.floor(total)), [], now)[0]; }
    const real = app * 0.05, off = Math.abs(out.own - real) / real; assert.ok(off < 0.12, `seed ${seed}: really ${real.toFixed(1)}, said ${out.own.toFixed(1)}`); assert.ok(out.own < out.percent - 5);
  }
});
test('a bar that moves late or jumps about a little does not pass for use elsewhere', () => {
  const db = open(), s = openShares(db), list = (percent: number) => [{ name: 'Current 5 hours', group: 'Gemini models', percent, resets: new Date(T + 5 * 3_600_000).toISOString() }]; let own = 0, n = 0; const bar: number[] = [];
  // One long run where a unit is 8%. The bar is two looks behind, and now and then half a percent lower than before.
  for (let i = 1; i <= 90; i++) { n = Math.floor(i / 3) * 0.3; bar.push(n * 8); own = s.see('gemini', list(Math.max(0, (bar[i - 3] ?? 0) - (i % 5 === 0 ? 0.5 : 0))), [{ provider: 'gemini', model: 'gemini-4-neon', units: n, since: T }], T + i * MIN)[0].own!; }
  assert.ok(own > 0.85 * bar[87], `really ${bar[87]}, said ${own}`); const w = JSON.parse(db.get<{ value: string }>(`SELECT value FROM settings WHERE key='share-rates'`)!.value).watch['gemini hours']; assert.ok(w.from <= w.last);
});
test('it says when it does not know yet, and leaves out what the API key paid', () => {
  const db = open(), s = openShares(db); run(db, 'claude', 'claude-opus-5-6', 50, T + MIN, 0, { key: 1 });
  assert.equal(s.see('claude', week(30), [], T + 2 * MIN)[0].own, 0, 'only the key was used'); run(db, 'claude', 'claude-opus-5-6', 10, T + 3 * MIN);
  assert.equal(s.see('claude', week(31), [], T + 4 * MIN)[0].own, null, 'one percent says too little'); run(db, 'claude', 'claude-opus-5-6', 30, T + 5 * MIN);
  const own = s.see('claude', week(34), [], T + 6 * MIN)[0].own!; assert.ok(Math.abs(own - 4) < 0.01, String(own)); assert.ok(Math.abs(openShares(db).see('claude', week(34), [], T + 7 * MIN)[0].own! - 4) < 0.01, 'kept after a restart');
  assert.equal(s.see('claude', [{ name: 'This week, Opus only', percent: 9, resets: null }], [])[0].own, undefined); assert.equal(spanOf({ name: 'Current day', percent: 1, resets: null }), null);
});
test('a run that still works counts, one from before the reset only in part, and the two allowances of Google stay apart', () => {
  const db = open(), s = openShares(db), live = (n: number, model = 'claude-opus-5-5'): Live[] => [{ provider: 'gemini', model, units: n, since: T }], g = 'Claude and GPT models';
  s.see('gemini', week(0, g), live(0), T + MIN); assert.ok(Math.abs(s.see('gemini', week(20, g), live(2), T + 5 * MIN)[0].own! - 20) < 0.01); assert.equal(s.see('gemini', week(20, 'Gemini models'), live(2), T + 6 * MIN)[0].own, 0);
  const d = open(), q = openShares(d); run(d, 'claude', 'a', 10, T + 30 * MIN, 60 * MIN); q.see('claude', week(1), [], T + 31 * MIN); run(d, 'claude', 'a', 5, T + 40 * MIN); assert.ok(Math.abs(q.see('claude', week(6), [], T + 41 * MIN)[0].own! - 6) < 0.01, 'the earlier half hour was another week');
  assert.equal(units({ cost: null, input: 2_000_000, cached: 1_000_000, output: 100_000 }), 1.7);
});
