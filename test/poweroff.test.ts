import assert from 'node:assert/strict';
import { test } from 'node:test';
import { powerOff } from '../server/poweroff.ts';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms)), until = async (f: () => boolean) => { for (let i = 0; i < 200 && !f(); i++) await wait(5); assert.ok(f()); };
test('the PC goes off once, only after everything rests for a while, and it can be cancelled until the end', async () => {
  let rest = false, off = 0; const p = powerOff({ can: true, resting: () => rest, off: () => { off++; }, changed: () => {}, quiet: 40, countdown: 150, every: 5 }); await wait(30); assert.equal(p.info().on, false);
  p.set(true); await wait(80); assert.equal(p.info().at, null, 'still working'); rest = true; await until(() => p.info().at !== null); assert.equal(off, 0);
  rest = false; await until(() => p.info().at === null); assert.equal(p.info().on, true, 'something started again'); rest = true; await until(() => p.info().at !== null); p.set(false); await wait(220); assert.equal(off, 0, 'cancelled');
  assert.throws(() => p.set(true), /Nothing is being worked on/); rest = false; p.set(true); rest = true; await until(() => off === 1); assert.deepEqual(p.info(), { can: true, on: false, at: null }); await wait(120); assert.equal(off, 1);
  assert.throws(() => powerOff({ can: false, resting: () => false, off: () => {}, changed: () => {} }).set(true), /only works/);
});
