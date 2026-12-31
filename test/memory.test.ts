// How much memory Studio windows take: measured, remembered per game, and kept free before another one opens.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { after, test } from 'node:test';
import { openDb } from '../server/db.ts';
import { studioDesk } from '../server/desk.ts';
import { family, keptSizes, memoryReader, readingOf, windowSizes, type Reading } from '../server/memory.ts';

const dir = mkdtempSync(join(tmpdir(), 'memory-')), cleanup: (() => unknown)[] = []; after(async () => { for (const f of cleanup.reverse()) await f(); rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms)), GB = 2 ** 30;

test('a reading is understood, or left alone', () => {
  const r = readingOf(`at ${20 * GB} 10:1:${7 * GB} 11:10:${2 * GB} 12:11:${GB} 13:2:${GB}\r`)!; assert.equal(r.commit, 20); assert.deepEqual(r.studios.get(10), { parent: 1, gb: 7 });
  assert.deepEqual(family(r, 10), [11, 12], 'also the ones its own ones started'); assert.deepEqual(family(r, 13), []); assert.deepEqual([readingOf('none'), readingOf('at x'), readingOf('')], [null, null, null]); assert.equal(readingOf(`at ${GB}`)!.studios.size, 0);
});
test('sizes are learned per game, and stay', () => {
  const db = openDb(join(dir, 'm.db')); cleanup.push(() => db.close()); let t = 0; const s = windowSizes(keptSizes(db), () => t), see = (...l: [number, number, boolean, number][]) => s.see(l.map(([pid, game, extra, gb]) => ({ pid, game, extra, gb })));
  assert.deepEqual(s.of(1), { gb: 3, known: false }); see([1, 1, false, 2]); assert.equal(s.of(1).gb, 3, 'it still grows'); see([1, 1, false, 7], [2, 1, true, 4]); assert.deepEqual([s.of(1), s.of(1, true).gb, s.of(2).gb], [{ gb: 7, known: true }, 4, 3]);
  t = 70_000; see([3, 1, false, 1]); assert.equal(s.of(1).gb, 7, 'what it took at most is remembered'); t = 80_000; see(); assert.equal(s.of(1).gb, 7, 'one that was hardly open says nothing');
  assert.equal(windowSizes(keptSizes(db)).of(1).gb, 7, 'also after a restart'); for (let i = 0; i < 6; i++) { see([10 + i, 1, false, 2]); t += 70_000; see(); } assert.deepEqual(s.of(1), { gb: 2, known: true }, 'the last five count');
});
test('another window waits when it would not fit, counting what the open ones will still grow', async () => {
  let free = 30, commit = 100, n = 0; const open = new Map<string, string>(), studios = new Map<number, { parent: number; gb: number }>(), waits: string[] = [];
  const desk = studioDesk({ found: () => true, changed: () => {}, limit: () => 9, idleMs: 60_000, free: () => free, sizes: { get: () => ({ 1: [8], '1+': [4] }), set: () => {} }, read: async (): Promise<Reading> => ({ commit, studios: new Map(studios) }),
    start: (file) => { const pid = ++n, id = `w${pid}`; open.set(id, file); studios.set(pid, { parent: 0, gb: 1 }); return { pid, alive: () => open.has(id), close: async () => { open.delete(id); studios.delete(pid); } }; },
    connect: async () => ({ close: () => {}, call: async (name) => [{ type: 'text', text: name === 'list_roblox_studios' ? JSON.stringify({ studios: [...open].map(([id, f]) => ({ id, file: basename(f) })) }) : 'ok' }] }) }); cleanup.push(() => desk.shutdown());
  const seat = (task: number, game = 1) => ({ task, title: 'T', who: 'Scripter', game, gameName: 'G' }), build = async () => { const f = join(dir, `t${Math.random()}.rbxl`); writeFileSync(f, 'x'); assert.ok(existsSync(f)); return f; }, go = (task: number, game = 1) => desk.open(seat(task, game), build, (w) => waits.push(w));
  await go(1); await desk.measure(); assert.deepEqual([desk.size(1), desk.size(2)], [{ gb: 8, known: true }, { gb: 3, known: false }]); assert.equal(desk.memory(1, 2).free, 23, '30 less the 7 it will still take'); assert.equal(desk.memory(1, 2).needs, 16);
  free = 18; let second = false; const two = go(2).then(() => { second = true; }); await wait(40); assert.equal(second, false, '18 - 7 is less than 8 and 4 spare'); assert.match(waits[0], /short of free memory for another window, which takes about 8 GB/);
  studios.set(1, { parent: 0, gb: 8 }); await desk.measure(); await two; assert.equal(open.size, 2, 'the first is done growing, and 18 are still free');
  await desk.leave(2); await desk.measure(); commit = 11; await desk.measure(); assert.equal(desk.room(1), false, 'what Windows can still give counts too'); assert.equal(desk.room(2), true, 'a small game fits'); assert.equal(desk.room(), true);
  await assert.rejects(desk.together(1, 2), /not have enough free memory for 3 more Studio windows now: 11 GB are free, and this needs 16/);
});
test('this PC can be measured', { skip: process.platform !== 'win32' }, async () => {
  const m = memoryReader(), alive = setInterval(() => {}, 1000); try { const r = await m.read(); assert.ok(r && r.commit > 0 && r.commit < 1e5, JSON.stringify(r)); for (const s of r.studios.values()) assert.ok(s.gb > 0 && s.parent >= 0); assert.ok(await m.read(), 'and again, by the same helper'); } finally { clearInterval(alive); m.stop(); }
});
