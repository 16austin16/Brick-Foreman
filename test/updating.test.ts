import assert from 'node:assert/strict';
import { test } from 'node:test';
import { updating } from '../server/updating.ts';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms)), until = async (f: () => boolean) => { for (let i = 0; i < 200 && !f(); i++) await wait(5); assert.ok(f()); };
test('the app closes for an update once nobody works any more, or a moment after they were stopped', async () => {
  let names = ['A', 'B'], other = '', closed = 0, stuck = false; const did: string[] = [], seen: string[] = [];
  const u = updating({ engine: { easeOff: () => did.push('ease'), hurry: () => { did.push('hurry'); if (!stuck) names = []; }, goOn: () => did.push('on'), finishing: () => names }, other: () => other, close: () => { closed++; }, changed: () => { seen.push(JSON.stringify(u.info())); }, every: 5, patience: 60 });
  u.hurry(); u.cancel(); assert.deepEqual(did, [], 'nothing to stop yet'); u.start(); u.start(); assert.deepEqual([did, u.info().names], [['ease'], ['A', 'B']]); await wait(40); assert.equal(seen.length, 2, 'only news is told');
  u.cancel(); assert.deepEqual(did, ['ease', 'on']); assert.equal(u.info().on, false); names = []; await wait(40); assert.equal(closed, 0, 'called off');
  names = ['A']; other = 'the import of a game'; u.start(); u.hurry(); await wait(30); assert.deepEqual([u.info().other, closed], ['the import of a game', 0], 'that is never cut off'); other = ''; await until(() => closed === 1); assert.equal(u.info().closing, true); u.cancel(); assert.equal(u.info().on, true, 'too late'); await wait(30); assert.equal(closed, 1);
  stuck = true; names = ['A']; closed = 0; const v = updating({ engine: { easeOff() {}, hurry() {}, goOn() {}, finishing: () => names }, other: () => '', close: () => { closed++; }, changed() {}, every: 5, patience: 400 }); v.start(); v.hurry(); await wait(25); assert.equal(closed, 0); await until(() => closed === 1);
});
