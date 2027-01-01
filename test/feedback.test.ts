// The feedback form of a game, read and answered through a stand-in for Roblox.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openDb } from '../server/db.ts';
import { cleaned, gameFeedback, inCode, LONGEST, WAITING } from '../server/feedback.ts';

const AT = { store: 'Feedback_v1', prefix: 'User_', scope: '' }, T = 1_790_000_000;
const msg = (id: string, text: string, more: object = {}) => ({ id, t: T, kind: 'Bug', text, shown: `#${text}`, open: true, replies: [], ...more });
function setup(all: Record<string, unknown>) {
  const dir = mkdtempSync(join(tmpdir(), 'gm-feedback-')), db = openDb(join(dir, 'x.db')), live = { all, rev: 1, writes: 0, before: null as null | (() => void), lost: false, needs: '', more: false }, no = (n: string) => { if (live.needs === n) throw Object.assign(new Error('No'), { needs: n }); };
  const f = gameFeedback({ db, folder: () => dir, me: async () => 7, names: async (ids) => Object.fromEntries(ids.filter((i) => i !== '30').map((i) => [i, `Player${i}`])),
    keys: async (_g, b) => { no('list'); return { keys: b.store === AT.store ? Object.keys(live.all).filter((k) => k.startsWith(b.prefix)) : [], more: live.more }; },
    entry: async (_g, at, change) => { no('read'); if (change) no('update'); return live.all[at.key] === undefined ? undefined : { value: structuredClone(live.all[at.key]), revision: String(live.rev) }; },
    write: async (_g, at, was, v) => { live.before?.(); if (was.revision !== String(live.rev)) throw new Error('Could not change the saved data: the game saved something newer there in the meantime.'); live.all[at.key] = structuredClone(v); live.rev++; live.writes++; if (live.lost) throw Object.assign(new Error('Roblox could not be reached.'), { unsure: true }); } });
  return { f, live, dir, of: (p: string) => live.all[`User_${p}`] as any[] };
}

test('feedback is found in the code and shown newest first, only as Roblox\'s filter let it through', async () => {
  const x = setup({ User_10: [msg('A', 'raw one'), msg('B', 'two', { t: T + 50, kind: 'Idea', open: false, replies: [{ t: T + 60, by: 7, text: 'Thanks' }, { t: T + 70, by: 9, text: 'Yes' }] })], User_30: [msg('C', 'three', { t: T + 20 })], User_40: {}, Users: [msg('Z', 'other')] });
  writeFileSync(join(x.dir, 'PlayerData.luau'), 'local s = D:GetDataStore("Saves")\nlocal k = "Player_" .. userId'); writeFileSync(join(x.dir, 'FeedbackService.luau'), 'local store = StudioStores.GetDataStore("Feedback_v1" .. suffix)\nlocal index = StudioStores.GetOrderedDataStore("FeedbackIndex_v1" .. suffix)\nlocal function keyFor(userId: number): string\n\treturn "User_" .. userId\nend');
  assert.deepEqual(inCode(x.dir), { guess: AT, delivers: false }); let p = await x.f.look(1); assert.deepEqual([p.at, p.guess, p.messages], [null, AT, []], 'nothing is read before the owner agreed');
  p = await x.f.connect(1, AT); assert.deepEqual(p.messages.map((m) => [m.id, m.name, m.kind, m.text, m.open]), [['B', 'Player10', 'Idea', '#two', false], ['C', 'Player 30', 'Bug', '#three', true], ['A', 'Player10', 'Bug', '#raw one', true]]); assert.equal(JSON.stringify(p).includes('raw one"') && !JSON.stringify(p).includes('#raw one'), false);
  assert.deepEqual(p.messages[0].replies, [{ text: 'Thanks', at: (T + 60) * 1000, mine: true }, { text: 'Yes', at: (T + 70) * 1000, mine: false }]); assert.deepEqual([p.players, p.more, p.canClose, p.delivers, p.problem, x.live.writes], [3, false, true, false, '', 0]);
  writeFileSync(join(x.dir, 'FeedbackService.luau'), `if m.${WAITING} then`); assert.equal((await x.f.look(1)).delivers, true); assert.equal((await x.f.connect(1, null)).at, null); assert.equal(x.of('10').length, 2);
});

test('a reply waits for the game under its own name, can be changed and taken back, and loses nothing the game saved in between', async () => {
  const x = setup({ User_10: [msg('A', 'one', { extra: { keep: 1 } })] }); await x.f.connect(1, AT); let once = true;
  x.live.before = () => { if (once) { once = false; x.of('10').push(msg('N', 'new')); x.live.rev++; } };
  await x.f.reply(1, '10', 'A', ' Fixed in the\tnext update! '); const [a, n] = x.of('10'); assert.equal(n.id, 'N'); assert.deepEqual([a[WAITING].text, a[WAITING].by, a.open, a.replies, a.extra], ['Fixed in the next update!', 7, true, [], { keep: 1 }], 'unfiltered text is never among the replies'); assert.ok(Math.abs(a[WAITING].t - Date.now() / 1000) < 5);
  assert.equal((await x.f.look(1)).messages.find((m) => m.id === 'A')!.waiting!.text, 'Fixed in the next update!'); await x.f.reply(1, '10', 'A', 'Better words'); assert.equal(x.of('10')[0][WAITING].text, 'Better words'); await x.f.reply(1, '10', 'A', null); assert.equal(WAITING in x.of('10')[0], false); await assert.rejects(x.f.reply(1, '10', 'A', null), /has it already/);
  await x.f.close(1, '10', 'A', true); assert.equal(x.of('10')[0].open, false); await x.f.close(1, '10', 'A', false); assert.equal(x.of('10')[0].open, true);
  await Promise.all([x.f.reply(1, '10', 'A', 'One'), x.f.reply(1, '10', 'N', 'Two')]); assert.deepEqual(x.of('10').map((m) => m[WAITING].text), ['One', 'Two']);
  await assert.rejects(x.f.reply(1, '10', 'gone', 'Hi'), /not there any more/); await assert.rejects(x.f.reply(1, '99', 'A', 'Hi'), /not there any more/); await assert.rejects(async () => x.f.reply(1, '../10', 'A', 'Hi'), /not there any more/); await assert.rejects(x.f.reply(1, '10', 'A', '  '), /Write something/); assert.throws(() => cleaned('é'.repeat(LONGEST + 1)), /too long/); assert.equal(cleaned('é'.repeat(LONGEST)).length, LONGEST);
});

test('trouble is worded for the owner, and what the app does not know is left alone', async () => {
  const x = setup({ User_10: [msg('A', 'one')] }); x.live.needs = 'list'; await assert.rejects(x.f.connect(1, AT), /tick "read", "list" and "update"/); assert.equal((await x.f.look(1)).at, null); x.live.needs = ''; await x.f.connect(1, AT);
  x.live.needs = 'update'; await assert.rejects(x.f.reply(1, '10', 'A', 'Hi'), /may not change/); x.live.needs = 'list'; assert.match((await x.f.look(1)).problem, /may not list/); x.live.needs = '';
  x.live.lost = true; await x.f.reply(1, '10', 'A', 'Once'); assert.deepEqual([x.live.writes, x.of('10')[0][WAITING].text], [1, 'Once'], 'an answer that got lost is not sent twice'); x.live.lost = false;
  x.live.all = { User_10: [{ id: 'B' }, msg('A', 'one')] }; assert.deepEqual((await x.f.look(1)).messages.map((m) => m.id), ['A'], 'a damaged one does not hide the others'); await x.f.reply(1, '10', 'A', 'Two'); assert.deepEqual([x.of('10').length, x.of('10')[0].id, x.of('10')[1][WAITING].text], [2, 'B', 'Two'], 'and stays as it was'); x.live.writes = 1;
  x.live.all = { User_10: { cash: 5, cars: [{ name: 'Viper' }] } }; assert.match((await x.f.look(1)).problem, /leaves it alone/); await assert.rejects(x.f.reply(1, '10', 'A', 'Hi'), /not there any more/); assert.equal(x.live.writes, 1); await assert.rejects(x.f.connect(1, { ...AT, prefix: 'a"b' }), /quotes/); await assert.rejects(x.f.connect(1, { ...AT, prefix: '' }), /Give the name/);
});
