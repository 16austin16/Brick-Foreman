// The real Codex program against a stand-in for OpenAI's server. Skipped when Codex has not been downloaded (set GAME_MAKER_CODEX to its .exe).
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { z } from 'zod';
import { codexEnv, codexLimits, codexPainter, codexProgram, codexRunner } from '../server/codex.ts';
import { codexSaid, codexSessions } from '../server/codexsessions.ts';
import { ROOT } from '../server/config.ts';
import { makeGate } from '../server/gate.ts';
import { OUT_OF_STEPS, type AgentEvent } from '../server/runner.ts';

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
    asked.push(JSON.parse(s)); if (steps[0] === 'used up') { steps.shift(); r.writeHead(429, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: { type: 'usage_limit_reached', message: 'The usage limit has been reached', plan_type: 'plus', resets_at: 1_900_000_000 } })); return; }
    const item = steps.shift() ?? { type: 'message', role: 'assistant', id: 'm', content: [{ type: 'output_text', text: 'Finished.' }] };
    r.writeHead(200, { 'Content-Type': 'text/event-stream' });
    for (const e of [{ type: 'response.created', response: { id: 'r' } }, ...[item].flat().map((item: any) => ({ type: 'response.output_item.done', item })), { type: 'response.completed', response: { id: 'r', usage: { input_tokens: 10, output_tokens: 1, total_tokens: 11 } } }]) r.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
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
  // Stopped while it starts: nobody may wait for an answer that never comes.
  for (const ms of [0, 50]) { const p = go('Never mind'); await new Promise((ok) => setTimeout(ok, ms)); handle!.stop(); const end = await Promise.race([p, new Promise<null>((ok) => setTimeout(ok, 8000, null))]); assert.equal(end?.stopped, true); }
  events.length = 0; const r = await go('Do the task'); assert.equal(r.error, undefined); assert.deepEqual(r.used, { cost: null, input: 10 * asked.length, cached: 0, output: asked.length }); const first = asked.length; assert.ok(r.ok);
  const names = (asked[0].tools ?? []).map((t: any) => t.name ?? t.type).sort();
  assert.deepEqual(names, ['Edit', 'Glob', 'Grep', 'Read', 'Write', 'message_user', 'submit_for_review']); // message_user is Codex's own question tool; it is refused below
  assert.match(JSON.stringify(asked[0].input), /You are the Scripter/); assert.doesNotMatch(JSON.stringify(asked[0].input), /skills_instructions/);
  const told = (a: any) => JSON.stringify([a.instructions, a.input]); assert.doesNotMatch(told(asked[0]), /permissions instructions|sandbox_mode|read-only/, 'Codex says nothing of its own locks, which our tools do not have'); assert.match(told(asked[0]), /Write and Edit save files/);
  assert.equal(readFileSync(join(dir, 'a.luau'), 'utf8'), 'return 2\n'); assert.equal(submitted, 'It works');
  assert.equal(existsSync(join(root, 'escaped.txt')), false); assert.equal(events.filter((e) => e.kind === 'problem').length, 2, 'both ways out were refused');
  assert.ok(events.some((e) => e.kind === 'text' && e.text === 'Finished.'));
  const id = events.find((e) => e.kind === 'session')!; steps.push(call('Read', { file_path: 'a.luau' }, 5));
  const again = await go('One more thing', (id as any).id); assert.equal(again.error, undefined); assert.equal(again.used!.output, asked.length, `the count goes on from the ${first} before`);
  assert.match(JSON.stringify(asked.at(-1).input), /Do the task.*One more thing.*return 2/s, 'it remembers the first run and still has its tools');
  assert.deepEqual((asked.at(-1).tools ?? []).map((t: any) => t.name ?? t.type).sort(), names); assert.match(JSON.stringify(asked.at(-1).input.slice(-4)), /Write and Edit save files/, 'also in a conversation that heard of the locks before');
  during = () => assert.ok(handle.push('Also make it blue')); steps.push(call('submit_for_review', { summary: 'x' }, 6)); assert.equal((await go('Third', (id as any).id)).error, undefined);
  assert.deepEqual(events.filter((e) => e.kind === 'read'), [{ kind: 'read', texts: ['Also make it blue'] }], 'the app hears that a message sent meanwhile was handed over'); assert.match(JSON.stringify(asked.at(-1).input), /Also make it blue/);
  const near: string[] = []; for (let i = 0; i < 10; i++) steps.push(call('Read', { file_path: i === 8 ? 'none.luau' : 'a.luau' }, 20 + i)); await run({ cwd: dir, prompt: 'Many', system: 'x', model: 'gpt-test', maxTurns: 12, files: ['Read'], gate: makeGate(dir, { write: true }), tools: [], onEvent: () => {}, nearEnd: (left) => { near.push(`${left}`); return 'Hand in now.'; } }).done; assert.deepEqual(near, ['3']); assert.equal(JSON.stringify(asked.at(-1).input).split('Hand in now.').length, 2, 'told once, also when that call failed');
  // Many tools in one answer are one step, and answer after answer runs out.
  const only = (prompt: string, maxTurns: number) => run({ cwd: dir, prompt, resume: (id as any).id, system: 'x', model: 'gpt-test', maxTurns, files: ['Read'], gate: makeGate(dir, { write: true }), tools: [], onEvent: () => {} }).done, read = (i: number) => call('Read', { file_path: 'a.luau' }, i);
  steps.push(Array.from({ length: 30 }, (_, i) => read(100 + i))); assert.equal((await only('Wide', 4)).error, undefined); for (let i = 0; i < 6; i++) steps.push(read(200 + i)); assert.equal((await only('Long', 4)).error, OUT_OF_STEPS); steps.length = 0;
  steps.push('used up'); const none = await go('Fourth', (id as any).id); assert.equal(none.ok, false); assert.deepEqual(none.limit, { resets: null }, none.error);
});

test('sessions Codex itself wrote are read right', { skip: !exe && 'Codex is not downloaded' }, async () => {
  const home = join(root, 'codex'), files = readdirSync(join(home, 'sessions'), { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.jsonl')).map((f) => join(home, 'sessions', f)); assert.equal(files.length, 2);
  // Written within moments of each other, so the order was luck; and Codex, just closed, may still write the last line.
  let list = await codexSessions(home); for (let i = 0; i < 30 && list[0]?.summary !== 'Many'; i++) { for (const f of files) { const t = readFileSync(f, 'utf8').includes('Do the task') ? 1000 : 2000; utimesSync(f, t, t); } await new Promise((r) => setTimeout(r, 100)); list = await codexSessions(home); }
  assert.deepEqual(list.map((s) => [s.cwd, s.summary]), [[join(root, 'game'), 'Many'], [join(root, 'game'), 'Do the task']], 'newest first');
  assert.deepEqual((await codexSaid(list[1].sessionId, home))!.map((x) => `${x.role}: ${x.text.replace(/\n\n\(Write and Edit save files[^)]*\)$/, '')}`), ['user: Do the task', 'assistant: Finished.', 'user: One more thing', 'assistant: Finished.', 'user: Third', 'user: Also make it blue', 'assistant: Finished.', 'user: Wide', 'assistant: Finished.', 'user: Long', 'user: Fourth']);
});

test('how full the plan is comes from Codex, and an account without a plan has none', { skip: !exe && 'Codex is not downloaded', timeout: 60_000 }, async () => {
  const asked: string[] = [], window = (used: number, sec: number) => ({ used_percent: used, limit_window_seconds: sec, reset_after_seconds: 60, reset_at: 1_800_000_000 });
  const server = createServer((q, r) => { asked.push(`${q.method} ${q.url}`); if (!/usage$/.test(q.url!)) { r.writeHead(404).end(); return; } r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify({ plan_type: 'plus', rate_limit: { allowed: true, limit_reached: false, primary_window: window(42, 18_000), secondary_window: window(7, 604_800) }, credits: null, additional_rate_limits: [{ limit_name: 'Codex Mini', metered_feature: 'codex_mini', rate_limit: { allowed: true, limit_reached: false, primary_window: window(3, 86_400), secondary_window: null } }] })); }).listen(0, '127.0.0.1');
  await new Promise((ok) => server.once('listening', ok)); after(() => { server.closeAllConnections(); server.close(); });
  const data = join(root, 'plan'), env = codexEnv(data), home = join(data, 'codex'), part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url'); writeFileSync(join(home, 'config.toml'), `cli_auth_credentials_store = "file"\ncheck_for_update_on_startup = false\nchatgpt_base_url = "http://127.0.0.1:${(server.address() as any).port}/backend-api"\n[analytics]\nenabled = false\n`);
  assert.equal(await codexLimits(exe!, env), null, 'not signed in'); // an invented account; nothing here is a real key
  const token = `${part({ alg: 'none' })}.${part({ email: 'test@example.com', exp: 4_000_000_000, 'https://api.openai.com/auth': { chatgpt_plan_type: 'plus', chatgpt_account_id: 'acc', chatgpt_user_id: 'u' } })}.x`; writeFileSync(join(home, 'auth.json'), JSON.stringify({ auth_mode: 'chatgpt', OPENAI_API_KEY: null, tokens: { id_token: token, access_token: token, refresh_token: 'made-up', account_id: 'acc' }, last_refresh: new Date().toISOString() }));
  const resets = new Date(1_800_000_000_000).toISOString(); assert.deepEqual(await codexLimits(exe!, env), [{ name: 'Current 5 hours', percent: 42, resets }, { name: 'This week', percent: 7, resets }, { name: 'Current day, Codex Mini only', percent: 3, resets }]);
  assert.ok(asked.length > 0 && !asked.some((x) => /responses/.test(x)), `nothing is sent to a model: ${asked}`); writeFileSync(join(home, 'auth.json'), JSON.stringify({ auth_mode: 'apikey', OPENAI_API_KEY: 'made-up' })); assert.equal(await codexLimits(exe!, env), null, 'an API key has no plan');
});

test('without a sign-in it says so', { skip: !exe && 'Codex is not downloaded', timeout: 30_000 }, async () => {
  const r = await codexRunner(() => exe, () => codexEnv(join(root, 'empty')))({ cwd: root, prompt: 'x', system: 'x', model: '', maxTurns: 5, files: [], gate: () => ({ allow: false, reason: '' }), tools: [], onEvent: () => {} }).done;
  assert.equal(r.error, 'You are not signed in to Codex.');
});

test('one picture is made with the plan, from a description and other pictures, and never with a key', async () => {
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'), asked: [string, any][] = []; let account: any = { type: 'chatgpt' }, says: [string, any][] = [], closed = 0;
  const open = (_exe: string, _env: any, on: any) => ({ hello: async () => {}, close: () => { closed++; }, call: async (method: string, p: any): Promise<any> => { asked.push([method, p]); if (method === 'account/read') return { account }; if (method === 'thread/start') return { thread: { id: 'T' } }; if (method === 'turn/start') setTimeout(() => { for (const [m, x] of says) on.notify(m, { threadId: 'T', ...x }); }, 1); return {}; } });
  const paint = codexPainter(() => 'codex.exe', () => ({ CODEX_HOME: root }), { most: 300, open: open as any }), item = (x: object): [string, any] => ['item/completed', { item: { type: 'imageGeneration', id: 'i', status: 'completed', failure: null, ...x } }], end: [string, any] = ['turn/completed', { turn: { error: null } }];
  says = [item({ result: PNG.toString('base64') }), end]; assert.deepEqual(await paint({ prompt: 'A red brick car', from: ['C:/a.png'], transparent: true }), PNG);
  const thread = asked.find(([m]) => m === 'thread/start')![1], turn = asked.find(([m]) => m === 'turn/start')![1]; assert.equal(thread.config['features.image_generation'], true); assert.equal(thread.config['features.shell_tool'], false); assert.equal(thread.ephemeral, true); assert.match(turn.input[0].text, /attached picture[^]*fully transparent[^]*A red brick car/); assert.deepEqual(turn.input[1], { type: 'localImage', path: 'C:/a.png' });
  const file = join(root, 'made.png'); writeFileSync(file, PNG); says = [item({ result: '', savedPath: file })]; assert.deepEqual(await paint({ prompt: 'x' }), PNG);
  says = [item({ result: '', failure: { type: 'usageLimitExceeded', limitId: 'x', resetsAt: 1_900_000_000 } })]; await assert.rejects(paint({ prompt: 'x' }), /used up until/);
  says = [['item/completed', { item: { type: 'agentMessage', text: 'That cannot be drawn.' } }], end]; await assert.rejects(paint({ prompt: 'x' }), /No picture was made\. That cannot be drawn/); says = []; await assert.rejects(paint({ prompt: 'x' }), /took too long/);
  account = { type: 'apiKey' }; const n = asked.length; await assert.rejects(paint({ prompt: 'x' }), /needs a ChatGPT plan/); assert.equal(asked.length, n + 1, 'nothing was started'); assert.equal(closed, 6);
});
