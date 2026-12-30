import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changed, differences } from '../server/savedata.ts';
import { tableAt } from '../web/src/table.ts';

const NOTES: any = { notes: [{ id: 1, text: 'Fix the gate', done: false }, { id: 2, text: 'Third mini game', done: false }, 'loose'], version: 3 };
test('changes to saved data touch only what they name, and the owner sees what really differs', () => {
  const next: any = changed(NOTES, [{ do: 'set', path: ['notes', '1', 'done'], value: 'true' }]); assert.equal(NOTES.notes[1].done, false, 'the original stays'); assert.deepEqual(next, { ...NOTES, notes: [NOTES.notes[0], { id: 2, text: 'Third mini game', done: true }, 'loose'] });
  assert.deepEqual(differences(NOTES, next), [{ at: 'notes > 2. "Third mini game" > done', now: 'false', then: 'true' }]);
  const less = changed(NOTES, [{ do: 'remove', path: ['notes', '0'] }]); assert.deepEqual(differences(NOTES, less).map((d) => [d.at, d.then]), [['notes > 1. "Fix the gate"', null]], 'the ones that move up are not a change'); assert.match(differences(NOTES, less)[0].now!, /Fix the gate/);
  const more = changed(NOTES, [{ do: 'add', path: ['notes'], value: '"new"' }, { do: 'set', path: ['by'], value: '"me"' }, { do: 'remove', path: ['version'] }]); assert.deepEqual(differences(NOTES, more), [{ at: 'notes > 4. "new"', now: null, then: '"new"' }, { at: 'version', now: '3', then: null }, { at: 'by', now: null, then: '"me"' }]);
  // One ticked and another gone at once. Without words of their own, or moved around, nothing is guessed.
  assert.deepEqual(differences(NOTES, changed(NOTES, [{ do: 'set', path: ['notes', '1', 'done'], value: 'true' }, { do: 'remove', path: ['notes', '0'] }])), [{ at: 'notes > 1. "Fix the gate"', now: 'id: 1\ntext: "Fix the gate"\ndone: false', then: null }, { at: 'notes > 2. "Third mini game" > done', now: 'false', then: 'true' }]);
  assert.deepEqual(differences([1, 2, 3], [1, 3]), [{ at: '2', now: '2', then: null }]); assert.equal(differences(['a', 'b', 'c'], ['c', 'a']).length, 5); assert.deepEqual(differences(['a', 'b'], ['b', 'a']).map((x) => x.then), ['"b"', '"a"']);
  assert.deepEqual(differences(5, changed(5, [{ do: 'set', path: [], value: '6' }])), [{ at: '', now: '5', then: '6' }]); assert.deepEqual(differences(NOTES, structuredClone(NOTES)), []);
  for (const [c, why] of [[{ do: 'set', path: ['notes', '9', 'done'], value: 'true' }, /no "9"/], [{ do: 'set', path: ['notes', '9'], value: '1' }, /no "9"/], [{ do: 'remove', path: ['nope'] }, /no "nope"/], [{ do: 'set', path: ['constructor', 'x'], value: '1' }, /no "constructor"/], [{ do: 'set', path: ['__proto__'], value: '{}' }, /cannot be used/], [{ do: 'add', path: ['version'], value: '1' }, /not a list/], [{ do: 'set', path: ['version'], value: 'three' }, /not JSON/], [{ do: 'set', path: ['version'] }, /Give the new value/], [{ do: 'remove', path: [] }, /cannot be removed/]] as any) assert.throws(() => changed(NOTES, [c]), why);
});
test('a table is found where an agent wrote one, and nowhere else', () => {
  const lines = ['Here:', '| Note | Where it stands | Price |', '|---|:---|---:|', '| Paint \\| polish | **Built** | 5 |', '| Trophy |', 'After'], t = tableAt(lines, 1)!;
  assert.deepEqual(t, { lines: 4, table: { head: ['Note', 'Where it stands', 'Price'], right: [false, false, true], rows: [['Paint | polish', '**Built**', '5'], ['Trophy', '', '']] } }); assert.equal(tableAt(lines, 0), null); assert.equal(tableAt(lines, 5), null);
  assert.ok(tableAt(['a | b', '--- | ---', '1 | 2'], 0)); assert.equal(tableAt(['this | that', 'and more | text'], 0), null); assert.equal(tableAt(['| a | b |', '|---|'], 0), null); assert.equal(tableAt(['One', '---'], 0), null);
});
