import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { openDb } from '../server/db.ts';
import { clock, reminders, timeOf } from '../server/reminders.ts';

const root = mkdtempSync(join(tmpdir(), 'bf-')), cleanup: (() => void)[] = []; after(() => { cleanup.forEach((f) => f()); rmSync(root, { recursive: true, force: true, maxRetries: 5 }); });
test('a reminder shows once at its time, or when the app opens again', () => {
  const file = join(root, 't.db'), db = openDb(file); cleanup.push(() => db.close()); db.run(`INSERT INTO games(id, name) VALUES(1, 'Cars'), (2, 'Other')`);
  let t = timeOf('2027-01-02 12:00'), said: string[] = [], shown: string[] = [], changes = 0; const make = () => reminders({ db, now: () => t, say: (id, x) => said.push(`${id} ${x}`), show: (a, b) => shown.push(`${a}|${b}`), changed: () => changes++ }); let r = make();
  const a = r.set(1, ' Update goes live tomorrow ', timeOf('2027-01-02T17:00')); assert.deepEqual([a.name, a.text, clock(a.at)], ['Cars', 'Update goes live tomorrow', 'Saturday, January 2, 2027 at 5:00 PM']); const b = r.set(2, 'Something else', timeOf('2027-01-03 09:00'));
  for (const [text, at, why] of [['', t + 1e6, /1 to 300/], ['x'.repeat(301), t + 1e6, /1 to 300/], ['x', t, /That time has already passed\. It is Saturday/], ['x', t + 9e10, /two years/]] as const) assert.throws(() => r.set(1, text, at), why);
  for (const x of ['tomorrow', '2027-02-30 10:00', '2027-01-02 25:00', '2027-01-02']) assert.throws(() => timeOf(x), /is not a time like/);
  r.look(); assert.deepEqual(said, []); t = a.at + 5000; r.look(); r.look(); assert.deepEqual([said, shown], [['1 Reminder: Update goes live tomorrow'], ['Reminder: Cars|Update goes live tomorrow']]); assert.deepEqual([r.coming(1).length, r.coming(2).length], [0, 1]);
  r.again(a.id, 60); assert.equal(r.coming(1)[0].at, t + 3_600_000); t += 3_600_000; r.look(); assert.equal(said.length, 2); assert.throws(() => r.again(a.id, 0)); assert.throws(() => r.again(99, 5)); assert.throws(() => r.remove(a.id, 2), /no reminder/); r.remove(a.id, 1); assert.equal(r.all().length, 1);
  t = b.at + 3 * 3_600_000; r = make(); said = []; r.look(); assert.match(said[0], /^2 Reminder: Something else\n\nIt was set for Sunday, January 3, 2027 at 9:00 AM, when the app was closed/); assert.ok(changes >= 6);
  r.set(2, 'Of a removed game', t + 1000); db.run('DELETE FROM games WHERE id=2'); t += 5000; said = []; r.look(); assert.deepEqual([said, r.all()], [[], []]); for (let i = 0; i < 50; i++) r.set(1, 'x', t + 1e6); assert.throws(() => r.set(1, 'x', t + 1e6), /50 reminders/);
});
