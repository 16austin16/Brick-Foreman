// The controls on the Admin page: designed by the orchestrator, used by the owner, done by a script in the game.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { adminControls, isThere, readControl, TOPIC, valuesOf } from '../server/admin.ts';
import { openDb } from '../server/db.ts';

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'gm-admin-')), db = openDb(join(dir, 'x.db')), sent: { game: number; topic: string; data: any }[] = [], live = { needs: '', changes: 0 };
  const c = adminControls({ db, folder: () => dir, changed: () => live.changes++, player: async (n) => n === 'Builder' ? 156 : null, publish: async (game, topic, message) => { if (live.needs) throw Object.assign(new Error('No'), { needs: live.needs }); sent.push({ game, topic, data: JSON.parse(message) }); } });
  return { c, sent, live, listen: (s: string) => writeFileSync(join(dir, 'AppControls.server.luau'), s) };
}
const EVENT = { id: 'start_event', name: ' Start an  event ', group: 'Events', open: 'Choose', fields: [
  { id: 'intro', kind: 'note', label: 'Every server starts it.' }, { id: 'event', kind: 'choice', label: 'Which', options: ['Double cash', { value: 'rain', label: 'Rain of parts' }], buttons: true },
  { id: 'minutes', kind: 'slider', label: 'Minutes', min: 5, max: 60, step: 5, start: 15, half: true }, { id: 'color', kind: 'color', label: 'Banner', start: '#ff8800', half: true }, { id: 'parts', kind: 'choices', label: 'Parts', options: ['Engine', 'Wheel', 'Door'], when: { field: 'event', is: ['rain'] } },
  { id: 'loud', kind: 'yes_no', label: 'Tell everyone' }, { id: 'words', kind: 'long_text', label: 'Text', max: 20, when: { field: 'loud', is: [true] } }, { id: 'at', kind: 'time', label: 'When', optional: true }, { id: 'host', kind: 'player', label: 'Host', optional: true }] ,
  buttons: [{ id: 'start', label: 'Start' }, { id: 'stop', label: 'Stop', tone: 'danger', confirm: 'Stop it everywhere?' }] };

test('a control is designed freely, and mistakes in it are named', () => {
  const c = readControl(EVENT); assert.deepEqual([c.name, c.about, c.open, c.inline, c.buttons], ['Start an event', '', 'Choose', false, [{ id: 'start', label: 'Start', tone: 'main' }, { id: 'stop', label: 'Stop', tone: 'danger', confirm: 'Stop it everywhere?' }]]);
  assert.deepEqual(c.fields[1].options, [{ value: 'Double cash', label: 'Double cash' }, { value: 'rain', label: 'Rain of parts' }]); assert.equal(c.fields[3].start, '#FF8800'); assert.deepEqual(readControl({ id: 'bye', name: 'Bye' }).buttons, [{ id: 'send', label: 'Send to all servers', tone: 'main' }]);
  const no = (fields: object[], why: RegExp) => assert.throws(() => readControl({ id: 'xx', name: 'X', fields }), why), f = { id: 'aa', label: 'A' };
  no([{ ...f, kind: 'file' }], /kind is one of/); no([{ ...f, kind: 'text' }, { ...f, kind: 'text' }], /id of its own/); no([{ ...f, kind: 'choice', options: ['One'] }], /2 to 100/); no([{ ...f, kind: 'choice', options: ['a', 'a'] }], /different options/); no([{ ...f, kind: 'slider', min: 1 }], /min and max/);
  no([{ ...f, kind: 'text', when: { field: 'later', is: [1] } }], /stands before it/); no([{ ...f, kind: 'choice', options: ['a', 'b'], start: 'c' }], /Choose one/); no([{ ...f, kind: 'number', min: 1, max: 5, start: 9 }], /from 1 up to 5/); assert.throws(() => readControl({ id: 'Big Id', name: 'X' }), /small letters/); assert.throws(() => readControl({ id: 'xx', name: 'X', buttons: [{ id: 'a b', label: 'A' }] }), /Button "a b"/);
});

test('only what fits and is shown goes to the game', () => {
  const c = readControl(EVENT), base = { event: 'rain', minutes: 30, color: '#00ff00', parts: ['Wheel', 'Door'], loud: true, words: ' Hi\nall ', at: 1_800_000_000, host: ' Builder ' };
  assert.deepEqual(valuesOf(c, base), { event: 'rain', minutes: 30, color: '#00FF00', parts: ['Wheel', 'Door'], loud: true, words: 'Hi\nall', at: 1_800_000_000, host: 'Builder' });
  assert.deepEqual(valuesOf(c, { ...base, event: 'Double cash', loud: false, at: '', host: '' }), { event: 'Double cash', minutes: 30, color: '#00FF00', loud: false }, 'what is not shown stays away, also when something is in it'); assert.equal(isThere(c.fields[4], c.fields, { event: 'rain' }), true);
  assert.throws(() => valuesOf(c, { ...base, event: 'Nuke' }), /Choose one/); assert.throws(() => valuesOf(c, { ...base, parts: [] }), /Fill in "Parts"/); assert.throws(() => valuesOf(c, { ...base, parts: ['Bomb'] }), /from the list/); assert.throws(() => valuesOf(c, { ...base, minutes: 61 }), /up to 60/); assert.throws(() => valuesOf(c, { ...base, words: 'x'.repeat(21) }), /up to 20 letters/); assert.throws(() => valuesOf(c, undefined), /Fill in/);
});

test('the owner uses a control once a script in the game listens for it', async () => {
  const x = setup(), values = { event: 'rain', minutes: 5, color: '#00ff00', parts: ['Door'], loud: false, host: '@Builder' }; assert.equal(x.c.set(1, EVENT), 'added'); assert.deepEqual([x.c.look(1).controls[0].ready, x.c.look(2).controls], [false, []]); await assert.rejects(x.c.use(1, 'start_event', 'start', values), /No script in your game/);
  x.listen('local TOPIC = "Other"\nactions.start_event = 1'); assert.equal(x.c.look(1).controls[0].ready, false); x.listen(`local TOPIC = "${TOPIC}"\nactions.start_event = 1`); assert.equal(x.c.look(1).controls[0].ready, true);
  await x.c.use(1, 'start_event', 'start', values); const { id, at, ...rest } = x.sent[0].data; assert.deepEqual([x.sent[0].topic, rest], [TOPIC, { action: 'start_event', button: 'start', values: { event: 'rain', minutes: 5, color: '#00FF00', parts: ['Door'], loud: false, host: 156 } }]); assert.ok(id.length > 20 && Math.abs(at - Date.now() / 1000) < 5); assert.ok(x.c.look(1).controls[0].used);
  await assert.rejects(x.c.use(1, 'start_event', 'nope', values), /not there any more/); await assert.rejects(x.c.use(1, 'start_event', 'stop', { ...values, host: 'Nobody' }), /does not know a player called "Nobody"/); x.live.needs = 'publish'; await assert.rejects(x.c.use(1, 'start_event', 'stop', values), /for messaging-service and add it/); assert.equal(x.sent.length, 1);
  assert.equal(x.c.set(1, { id: 'start_event', name: 'Events', fields: [{ id: 'aa', kind: 'long_text', label: 'A', max: 800 }, { id: 'bb', kind: 'long_text', label: 'B', max: 800 }] }), 'changed'); assert.ok(x.c.look(1).controls[0].used, 'when it was used is kept'); x.live.needs = ''; await assert.rejects(x.c.use(1, 'start_event', 'send', { aa: 'x'.repeat(600), bb: 'y'.repeat(600) }), /too much text/);
  assert.throws(() => x.c.remove(1, 'nope'), /There are: start_event/); x.c.remove(1, 'start_event'); assert.deepEqual(x.c.look(1).controls, []); assert.equal(x.sent.length, 1);
});
