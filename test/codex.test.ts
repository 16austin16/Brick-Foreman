// The real Codex program against a stand-in for OpenAI's server. Skipped when Codex has not been downloaded (set GAME_MAKER_CODEX to its .exe).
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { z } from 'zod';
import { codexEnv, codexProgram, codexRunner } from '../server/codex.ts';
import { ROOT } from '../server/config.ts';
import { makeGate } from '../server/gate.ts';
import type { AgentEvent } from '../server/runner.ts';

const exe = codexProgram(join(ROOT, 'data')), root = mkdtempSync(join(homedir(), '.rgm-codex-test-')); // Codex refuses a home under the temp folder
// Windows can hold on to the folder for a while after Codex ended. That says nothing about the app, so the next run tidies up then.
const tidy = (dir: string) => { try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* next time */ } };
for (const f of readdirSync(homedir())) if (f.startsWith('.rgm-codex-test-') && join(homedir(), f) !== root) tidy(join(homedir(), f));
after(() => tidy(root));

test('a Codex agent has only our tools, every call passes the gate, and it can be resumed', { skip: !exe && 'Codex is not downloaded', timeout: 60_000 }, async () => {
  const asked: any[] = [], steps: any[] = [];
  const server = createServer(async (q, r) => {
    let s = ''; for await (const c of q) s += c;
    if (q.method !== 'POST') { r.writeHead(404).end(); return; }
    asked.push(JSON.parse(s)); const item = steps.shift() ?? { type: 'message', role: 'assistant', id: 'm', content: [{ type: 'output_text', text: 'Finished.' }] };
    r.writeHead(200, { 'Content-Type': 'text/event-stream' });
    for (const e of [{ type: 'response.created', response: { id: 'r' } }, { type: 'response.output_item.done', item }, { type: 'response.completed', response: { id: 'r', usage: { input_tokens: 10, output_tokens: 1, total_tokens: 11 } } }]) r.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
    r.end();
  }).listen(0, '127.0.0.1'); await new Promise((ok) => server.once('listening', ok)); after(() => { server.closeAllConnections(); server.close(); });
  const dir = join(root, 'game'); mkdirSync(dir); writeFileSync(join(dir, 'a.luau'), 'return 1\n');
  codexEnv(root); const toml = join(root, 'codex', 'config.toml'); // the real settings, plus the stand-in as the server to use
  writeFileSync(toml, `model_provider = "fake"\n${readFileSync(toml, 'utf8')}\n[model_providers.fake]\nname = "fake"\nbase_url = "http://127.0.0.1:${(server.address() as any).port}/v1"\nwire_api = "responses"\nrequires_openai_auth = false\n`);
  const run = codexRunner(() => exe, () => codexEnv(root)), events: AgentEvent[] = []; let submitted = '';
  let during = () => {}, handle: ReturnType<typeof run>; const go = (prompt: string, resume?: string) => (handle = run({ cwd: dir, prompt, resume, system: 'You are the Scripter.', model: 'gpt-test', maxTurns: 20, files: ['Read', 'Write', 'Edit', 'Glob', 'Grep'], gate: makeGate(dir, { write: true }),
    tools: [{ name: 'submit_for_review', description: 'Hand in', schema: { summary: z.string() }, run: async (a) => { submitted = a.summary; during(); await new Promise((r) => setTimeout(r, 300)); return 'Submitted.'; } }], onEvent: (e) => events.push(e) })).done;
  const call = (name: string, a: object, i: number) => ({ type: 'function_call', id: `f${i}`, call_id: `c${i}`, name, arguments: JSON.stringify(a) });
  steps.push({ ...call('request_user_input', { questions: [{ id: 'a', header: 'A', question: 'A?', options: [{ label: 'x', description: 'x' }, { label: 'y', description: 'y' }] }] }, 0), namespace: 'message_user' }, call('Edit', { file_path: 'a.luau', old_string: '1', new_string: '2' }, 1), call('Write', { file_path: '../escaped.txt', content: 'x' }, 2), call('Read', { file_path: join(root, 'codex', 'config.toml') }, 3), call('submit_for_review', { summary: 'It works' }, 4));
  const r = await go('Do the task'); assert.equal(r.error, undefined); assert.deepEqual(r.used, { cost: null, input: 10 * asked.length, cached: 0, output: asked.length }); const first = asked.length; assert.ok(r.ok);
  const names = (asked[0].tools ?? []).map((t: any) => t.name ?? t.type).sort();
  assert.deepEqual(names, ['Edit', 'Glob', 'Grep', 'Read', 'Write', 'message_user', 'submit_for_review']); // message_user is Codex's own question tool; it is refused below
  assert.match(JSON.stringify(asked[0].input), /You are the Scripter/); assert.doesNotMatch(JSON.stringify(asked[0].input), /skills_instructions/);
  assert.equal(readFileSync(join(dir, 'a.luau'), 'utf8'), 'return 2\n'); assert.equal(submitted, 'It works');
  assert.equal(existsSync(join(root, 'escaped.txt')), false); assert.equal(events.filter((e) => e.kind === 'problem').length, 2, 'both ways out were refused');
  assert.ok(events.some((e) => e.kind === 'text' && e.text === 'Finished.'));
  const id = events.find((e) => e.kind === 'session')!; steps.push(call('Read', { file_path: 'a.luau' }, 5));
  const again = await go('One more thing', (id as any).id); assert.equal(again.error, undefined); assert.equal(again.used!.output, asked.length, `the count goes on from the ${first} before`);
  assert.match(JSON.stringify(asked.at(-1).input), /Do the task.*One more thing.*return 2/s, 'it remembers the first run and still has its tools');
  assert.deepEqual((asked.at(-1).tools ?? []).map((t: any) => t.name ?? t.type).sort(), names);
  during = () => assert.ok(handle.push('Also make it blue')); steps.push(call('submit_for_review', { summary: 'x' }, 6)); assert.equal((await go('Third', (id as any).id)).error, undefined);
  assert.deepEqual(events.filter((e) => e.kind === 'read'), [{ kind: 'read', texts: ['Also make it blue'] }], 'the app hears that a message sent meanwhile was handed over'); assert.match(JSON.stringify(asked.at(-1).input), /Also make it blue/);
});

test('without a sign-in it says so', { skip: !exe && 'Codex is not downloaded', timeout: 30_000 }, async () => {
  const r = await codexRunner(() => exe, () => codexEnv(join(root, 'empty')))({ cwd: root, prompt: 'x', system: 'x', model: '', maxTurns: 5, files: [], gate: () => ({ allow: false, reason: '' }), tools: [], onEvent: () => {} }).done;
  assert.equal(r.error, 'You are not signed in to Codex.');
});
