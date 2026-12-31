// The notes of a game's admin menu, read and changed through a stand-in for Roblox.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openDb } from '../server/db.ts';
import { gameNotes, guessWhere, layoutOf, LONGEST, STAND_IN } from '../server/notes.ts';

const AT = { store: 'AdminNotes_v1', key: 'Notes', scope: '' };
const note = (id: string, text: string, more: object = {}) => ({ id, t: 1_790_000_000, by: 7, text, shown: `#${text}`, done: false, ...more });
function setup(value: unknown) {
  const dir = mkdtempSync(join(tmpdir(), 'gm-notes-')), db = openDb(join(dir, 'x.db')), told: string[] = [], live = { value, rev: 1, writes: 0, before: null as null | (() => void), lost: false, needs: '' };
  const n = gameNotes({ db, folder: () => dir, me: async () => 7, tell: (_g, t) => told.push(t),
    entry: async (_g, at, change) => { if (live.needs === 'read' || (change && live.needs === 'update')) throw Object.assign(new Error("The owner's key. Tell them"), { needs: live.needs }); return at.store === AT.store && at.key === AT.key && live.value !== undefined ? { value: structuredClone(live.value), revision: String(live.rev) } : undefined; },
    write: async (_g, _at, was, v) => { live.before?.(); if (was.revision !== String(live.rev)) throw new Error('Could not change the saved data: the game saved something newer there in the meantime.'); live.value = structuredClone(v); live.rev++; live.writes++; if (live.lost) throw Object.assign(new Error('Roblox could not be reached.'), { unsure: true }); } });
  return { n, live, told, dir, list: () => live.value as any[] };
}

test('the notes are found in the code, shown newest first, and other admins\' words only as the game shows them', async () => {
  const x = setup([note('A', 'Fix the gate', { spot: { place: 'Auction House', pos: [1, 2, 3] } }), note('B', 'raw words', { by: 9, t: 1_790_000_100 }), note('C', 'Old', { done: true })]);
  mkdirSync(join(x.dir, 'Admin')); writeFileSync(join(x.dir, 'Admin', 'Other.luau'), 'local s = D:GetDataStore("Saves")\ns:GetAsync("x")'); writeFileSync(join(x.dir, 'Admin', 'AdminNotes.luau'), 'local store = StudioStores.GetDataStore("AdminNotes_v1" .. suffix)\nlocal KEY = "Notes"\nstore:GetAsync(KEY, options)');
  assert.deepEqual(guessWhere(x.dir), AT); let p = await x.n.look(1); assert.deepEqual([p.at, p.guess, p.notes], [null, AT, []], 'nothing is read before the owner agreed');
  await assert.rejects(x.n.connect(1, { ...AT, key: 'Nope' }), /Nothing is saved there yet/); assert.equal((await x.n.look(1)).at, null, 'a wrong place is not kept');
  p = await x.n.connect(1, AT); assert.deepEqual(p.notes.map((n) => [n.key, n.text, n.mine, n.done, n.place]), [['C', 'Old', true, true, ''], ['B', '#raw words', false, false, ''], ['A', 'Fix the gate', true, false, 'Auction House']]);
  assert.equal(p.notes[2].at, 1_790_000_000_000); assert.deepEqual([p.noAdd, p.canTick, p.hides, p.problem], ['', true, true, '']); assert.equal(x.live.writes, 0);
  p = await x.n.connect(1, null); assert.equal(p.at, null); assert.equal(x.list().length, 3, 'forgetting the place leaves the notes alone');
});

test('a note added here looks like the ones the game makes, and nothing the game saved in between is lost', async () => {
  const x = setup([note('A', 'Fix the gate')]); await x.n.connect(1, AT); let once = true;
  x.live.before = () => { if (once) { once = false; x.list().push(note('G', 'From a player server')); x.live.rev++; } };
  await x.n.add(1, '  Make the\tlot bigger\r\nand flatter '); assert.deepEqual(x.list().map((n) => n.id).slice(0, 2), ['A', 'G']); const made = x.list()[2];
  assert.deepEqual(Object.keys(made).sort(), ['by', 'done', 'id', 'shown', 't', 'text']); assert.deepEqual([made.by, made.done, made.text, made.shown], [7, false, 'Make the lot bigger\nand flatter', STAND_IN]);
  assert.match(made.id, /^[0-9A-F]{8}-[0-9A-F-]{27}$/); assert.ok(Math.abs(made.t - Date.now() / 1000) < 5 && Number.isInteger(made.t), 'in seconds, like the others');
  await Promise.all([x.n.add(1, 'One'), x.n.add(1, 'Two')]); assert.deepEqual(x.list().slice(3).map((n) => n.text), ['One', 'Two']);
  await assert.rejects(x.n.add(1, '  '), /Write something/); await assert.rejects(x.n.add(1, 'é'.repeat(LONGEST)), /too long/); assert.equal(x.list().length, 5);
  x.live.value = Array.from({ length: 200 }, (_, i) => note(`N${i}`, 'x')); await assert.rejects(x.n.add(1, 'More'), /already 200/);
  x.live.value = []; await x.n.add(1, 'After all were deleted'); assert.equal(x.list()[0].done, false, 'the layout is remembered'); x.live.value = {}; await x.n.add(1, 'Again'); assert.ok(Array.isArray(x.live.value));
});

test('an answer that got lost does not add a note twice, and trouble is worded for the owner', async () => {
  const x = setup([note('A', 'Fix the gate')]); await x.n.connect(1, AT); x.live.lost = true; await x.n.add(1, 'Once'); assert.equal(x.list().length, 2); await x.n.tick(1, ['A'], true); assert.equal(x.list()[0].done, true); x.live.lost = false;
  x.live.needs = 'update'; await assert.rejects(x.n.add(1, 'No'), /Your Roblox API key may not change/); x.live.needs = 'read'; const p = await x.n.look(1); assert.match(p.problem, /Your Roblox API key may not read/); assert.deepEqual(p.at, AT);
  x.live.needs = ''; x.live.value = 'gone wrong'; await assert.rejects(x.n.add(1, 'No'), /leaves it alone/); assert.equal(x.live.value, 'gone wrong');
});

test('notes are ticked off and handed to the orchestrator', async () => {
  const x = setup({ notes: [note('A', 'Fix the gate', { spot: { place: 'Lot' } }), note('B', 'Two\nlines'), note('C', 'raw', { by: 9 })], version: 3 }); await x.n.connect(1, AT);
  assert.deepEqual(Object.keys(await x.n.tick(1, ['A', 'gone'], true)), ['gone']); assert.deepEqual((x.live.value as any).notes.map((n: any) => n.done), [true, false, false]); assert.equal((x.live.value as any).version, 3); await assert.rejects(x.n.tick(1, ['gone'], true), /not there any more/);
  await x.n.send(1, ['B', 'A', 'C']); assert.equal(x.told.length, 1); assert.match(x.told[0], /these notes[^]*1\. #raw \(from another admin\)\n2\. Two \/ lines\n3\. Fix the gate \(written at: Lot\)$/); assert.ok((await x.n.look(1)).notes.every((n) => n.sent)); assert.equal(x.live.writes, 1, 'sending changes nothing in the game');
});

test('a list with fields the app does not know is only read', async () => {
  const x = setup([{ message: 'Hi', priority: 2, created: 1_790_000_000_123 }, { message: 'Ho', priority: 1, created: 1_790_000_000_124 }]); const p = await x.n.connect(1, AT); assert.match(p.noAdd, /"priority"/); assert.equal(p.canTick, false); assert.equal(p.notes[1].at, 1_790_000_000_123);
  await assert.rejects(x.n.add(1, 'No'), /"priority"/); await assert.rejects(x.n.tick(1, [p.notes[0].key], true), /cannot be ticked/); assert.equal(x.live.writes, 0); assert.equal(layoutOf([{ a: 1 }]), null); assert.equal(layoutOf({ a: 'x' }), null);
});
