// A conversation keeps the instructions it began with, so what changed since is put in front of the next message. Claude Code's files are made up here.
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { z } from 'zod';
import { openDb } from '../server/db.ts';
import { keptIn, news, telling, toldBy, type Told } from '../server/told.ts';

const dir = mkdtempSync(join(tmpdir(), 'rgm-told-')), db = openDb(join(dir, 't.db')); after(() => { db.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); });
const tool = (name: string, schema: any, description = 'Gives work.') => ({ name, description, schema, run: () => '' }), old = { title: z.string().describe('Short') }, more = { ...old, trailer: z.boolean().default(false).describe('For a trailer') };
const S1 = 'You lead a studio.\n- Up to 2 agents work.\n- Nobody can make sounds.', S2 = 'You lead a studio.\n- Up to 2 agents work.\n- A trailer is a task with trailer set.';
const run = (o: any) => ({ cwd: dir, model: 'm', maxTurns: 1, files: [], gate: () => ({ allow: true }), onEvent: () => {}, prompt: 'Hi', ...o });

test('only what changed is said, and nothing when nothing did', () => {
  const a = toldBy(S1, [tool('create_task', old)]), b = toldBy(S2, [tool('create_task', more), tool('ring', { loud: z.boolean() })]); assert.equal(news(a, a), '');
  const n = news(a, b); assert.match(n, /A trailer is a task with trailer set/); assert.match(n, /No longer counts:\n- Nobody can make sounds\./); assert.match(n, /- create_task: trailer \(boolean\): For a trailer/); assert.ok(!/Up to 2 agents|Short|ring/.test(n), n);
  assert.match(news(a, toldBy(S1.replace('2 agents', '15 agents'), [])), /Up to 15 agents/);
  const deep = toldBy('', [tool('cut', { shots: z.array(z.object({ name: z.string(), side: z.enum(['left', 'right']).describe('Where') })) })]); assert.ok(deep.tools.some(([, x]) => x === 'shots[].side ("left" or "right"): Where'), JSON.stringify(deep.tools));
});
test('what a conversation goes by is found in its file, also far from the end, and what it was told since is remembered', () => {
  const home = join(dir, 'projects'), id = '11111111-2222-3333-4444-555555555555', file = join(home, 'F--Game', `${id}.jsonl`); mkdirSync(join(home, 'F--Game'), { recursive: true });
  const snap = (system: string, schema?: any) => JSON.stringify({ parentUuid: null, isSidechain: false, attachment: { type: 'prompt_snapshot', systemPrompt: [system], ...(schema ? { tools: [{ name: 'mcp__app__create_task', description: 'Gives work.', schema: { name: 'mcp__app__create_task', input_schema: z.toJSONSchema(z.object(schema)) } }] } : {}) }, type: 'attachment' }) + '\n';
  writeFileSync(file, snap('Much older.', old) + snap(S1) + snap(S1, old)); for (let i = 0; i < 9; i++) appendFileSync(file, JSON.stringify({ type: 'user', message: { content: `"type":"prompt_snapshot" ${'x'.repeat(1_100_000)}` } }) + '\n');
  const kept = keptIn(id, home)!; assert.deepEqual(kept, toldBy(S1, [tool('create_task', old)]), 'the last one counts'); assert.equal(keptIn('99999999-0000', home), null); assert.equal(keptIn('../x', home), null);
  let asked = 0; const tell = telling(db, (s) => { asked++; return keptIn(s, home); }), now = { system: S2, tools: [tool('create_task', more)], resume: id };
  const first = tell(run(now)); assert.match(first.prompt, /trailer set[^]*\nHi$/); first.onEvent({ kind: 'session', id });
  assert.equal(tell(run(now)).prompt, 'Hi', 'said once'); assert.equal(asked, 1); assert.match(tell(run({ ...now, system: S1 })).prompt, /Nobody can make sounds/);
  const fresh = tell(run({ ...now, resume: undefined })); assert.equal(fresh.prompt, 'Hi'); fresh.onEvent({ kind: 'session', id: 'another-session' }); assert.equal(tell(run({ ...now, resume: 'another-session' })).prompt, 'Hi');
  assert.equal(tell(run({ ...now, resume: 'gone-session' })).prompt, 'Hi'); assert.equal(telling(db, () => { throw new Error('locked'); })(run({ ...now, resume: 'unread-session' })).prompt, 'Hi', 'a file that cannot be read stops nothing');
});
