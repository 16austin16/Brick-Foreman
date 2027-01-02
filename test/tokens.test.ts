import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { openDb } from '../server/db.ts';
import { counter, dayOf, split, tips, tokens, type TokenRow } from '../server/tokens.ts';
import { record } from '../server/usage.ts';

const dir = mkdtempSync(join(tmpdir(), 'rgm-tokens-')); after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
const T = Date.now(), NOON = new Date(T - 86_400_000).setHours(12, 0, 0, 0), at = (min: number) => new Date(NOON + min * 60_000).toISOString(); // never over midnight, which would make two days of it
const says = (id: string, min: number, kept: number, stored: number, out: number, content: object[] = []) => JSON.stringify({ type: 'assistant', timestamp: at(min), message: { id, content, usage: { input_tokens: 0, cache_read_input_tokens: kept, cache_creation_input_tokens: stored, output_tokens: out } } });
const uses = (id: string, name: string, input: object = {}) => ({ type: 'tool_use', id, name, input }), got = (id: string, content: unknown) => JSON.stringify({ type: 'user', timestamp: at(0), message: { content: [{ type: 'tool_result', tool_use_id: id, content }] } });
const picture = { type: 'image', source: { type: 'base64', data: 'A'.repeat(5000) } };
const count = (lines: string[]) => { const c = counter(); for (const l of lines) c.line(l); const all = Object.values(c.done()); assert.equal(all.length, 1); return all[0]; };

test('a conversation is split into thinking, writing, new material, reading again and loading again', () => {
  const d = count([
    JSON.stringify({ type: 'user', message: { content: 'Build it' } }), says('a', 0, 0, 20_000, 1000), says('a', 0, 0, 20_000, 1000, [uses('t1', 'mcp__vertex-forge__batch', { steps: 'x'.repeat(290) })]), got('t1', 'y'.repeat(6600)),
    says('b', 1, 20_000, 3000, 500, [uses('t2', 'Read')]), got('t2', [{ type: 'text', text: 'z' }, picture]), says('c', 2, 23_000, 2000, 100), 'not json', '{"type":"system"}',
  ]);
  assert.equal(d.steps, 3); assert.equal(d.think + d.write, 1600); assert.ok(d.write >= 100 && d.write < 110, String(d.write)); assert.equal(d.reread, 43_000); assert.equal(d.again, 0);
  assert.equal(d.stored, 1500, 'what was written is stored in the chat once'); assert.equal(d.fresh, 20_000 + 2000 + 1500); assert.equal(d.fresh + d.stored + d.again, 25_000, 'nothing is lost');
  assert.deepEqual(d.tools.batch.slice(0, 3), [1, 2000, 0]); assert.deepEqual(d.tools.Read.slice(0, 3), [1, 1500, 1]); assert.equal(d.tools.batch[3], 4000, 'both later steps read it');
});

test('why a chat was loaded again: a pause, too many pictures, a summary, or something else', () => {
  const lines = (min: number, between: string[] = []) => [says('a', 0, 0, 200_000, 10), ...between, says('b', min, 20_000, 181_000, 10)];
  assert.deepEqual(count(lines(70)).loads, { pause: [1, 180_000], pictures: [0, 0], summary: [0, 0], other: [0, 0] }); assert.deepEqual(count(lines(2)).loads.other, [1, 180_000]);
  const many = [says('p', 1, 200_000, 100, 10, [uses('t', 'find_photos')]), got('t', Array(120).fill(picture)), says('q', 2, 20_000, 300_000, 10)]; assert.equal(count([says('a', 0, 0, 200_000, 10), ...many]).loads.pictures[0], 1);
  const s = count([says('a', 0, 0, 200_000, 10), JSON.stringify({ type: 'user', isCompactSummary: true, message: { content: 'So far' } }), says('b', 1, 20_000, 30_000, 10)]); assert.deepEqual(s.loads.summary, [1, 30_000]); assert.equal(s.again, 30_000); assert.equal(s.fresh, 200_000);
  assert.equal(count([says('a', 0, 0, 200_000, 10), says('b', 1, 190_000, 11_000, 10)]).again, 0, 'a little is normal');
});

test('the price of the runs is shared out in full, and what stands out is named', () => {
  const day = count([says('a', 0, 0, 400_000, 9000, [uses('t', 'Read')]), got('t', 'y'.repeat(60_000)), says('b', 80, 0, 430_000, 9000)]), row = split({ who: 'agent', name: 'Modeler', model: 'm', effort: 'xhigh', cost: 50 }, [day]);
  assert.ok(Math.abs(Object.values(row.parts).reduce((a, b) => a + b) - 50) < 1e-6); assert.equal(row.steps, 2); assert.equal(row.chat, 415_000); assert.equal(row.tools[0].name, 'Read'); assert.equal(row.loads.pause.times, 1);
  assert.ok(tips([row]).some((t) => t.id === 'pause' && /happened once/.test(t.text))); assert.deepEqual(tips([]), []);
  const r = (o: Partial<TokenRow>): TokenRow => ({ ...row, tools: [], loads: { pause: { times: 0, cost: 0 }, pictures: { times: 0, cost: 0 }, summary: { times: 0, cost: 0 }, other: { times: 0, cost: 0 } }, chat: 1000, parts: { think: 25, write: 5, fresh: 10, reread: 10, again: 0 }, ...o });
  assert.deepEqual(tips([r({}), r({ who: 'reviewer', name: 'Reviewer', effort: 'high' }), r({ name: 'Lead', effort: 'high', chat: 500_000 })]).map((t) => t.id), ['checks', 'think', 'long']);
});

test('only new conversations are read, and runs without one are counted', async () => {
  const db = openDb(join(dir, 'x.db')), home = join(dir, 'projects'); mkdirSync(join(home, 'one'), { recursive: true }); mkdirSync(join(home, 'two'));
  const used = (session: string, provider: string, cost: number | null) => record(db, { who: 'agent', name: 'Scripter', provider, model: 'm', effort: 'high', session, ms: 1, game: 1, task: 1 }, { cost, input: 10, cached: 0, output: 5 });
  used('aaaa', 'claude', 3); used('bbbb', 'claude', 2); used('cccc', 'codex', null); used('gone', 'claude', 1);
  const file = (d: string, id: string, lines: string[]) => writeFileSync(join(home, d, `${id}.jsonl`), lines.join('\n')); file('one', 'aaaa', [says('a', 0, 0, 1000, 10)]); file('two', 'aaaa', [says('a', 0, 0, 1000, 10), says('a2', 1, 1000, 100, 10)]); file('one', 'bbbb', [says('b', 0, 0, 1000, 10)]); file('one', 'other', ['x']);
  let news = () => {}; const t = tokens({ db, changed: () => news(), dir: () => home }), ready = async () => { for (let i = 0; i < 400; i++) { const u = t.use(0, null); if (u.state !== 'reading') return u; await new Promise((r) => setTimeout(r, 25)); } throw new Error('it never finished'); };
  const first = t.use(0, null); assert.equal(first.state, 'reading'); assert.equal(first.of, 2); const u = await ready(); assert.equal(u.state, 'ready'); assert.equal(u.cost, 5); assert.equal(u.missing, 2); assert.equal(u.rows.length, 1); assert.equal(u.rows[0].steps, 3, 'the larger copy counts');
  assert.equal(t.use(0, null).state, 'ready', 'nothing is read twice'); assert.equal(t.use(0, 2).state, 'none'); assert.equal(t.use(Date.now() + 86_400_000, null).state, 'none');
  file('one', 'bbbb', [says('b', 0, 0, 1000, 10), says('b2', 1, 1000, 100, 10)]); assert.equal(t.use(0, null).of, 1); assert.equal((await ready()).rows[0].steps, 4); assert.equal(dayOf(new Date(2026, 0, 5).getTime()), '2026-01-05'); t.stop(); void news; db.close?.();
});
