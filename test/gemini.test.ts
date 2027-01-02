// Google's real program against a stand-in for its server. Skipped when it has not been downloaded (set GAME_MAKER_GEMINI to its .exe).
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { z } from 'zod';
import { ROOT } from '../server/config.ts';
import { fetchPackage } from '../server/download.ts';
import { makeGate } from '../server/gate.ts';
import { geminiEnv, geminiModels, geminiProgram, geminiRunner, nearestEffort, oldGemini, plainSchema, readLimits } from '../server/gemini.ts';
import { OUT_OF_STEPS, SIGNED_OUT_GEMINI, type AgentEvent } from '../server/runner.ts';

const exe = geminiProgram(join(ROOT, 'data')), root = mkdtempSync(join(tmpdir(), 'gemini-')), skip = !exe && 'Gemini is not downloaded';
after(() => { try { rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* Windows holds on to it for a while */ } });
/** The tests stay out of the real home. */
const home = () => ({ ...geminiEnv(), USERPROFILE: root, HOME: root });
const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

async function standIn() {
  const asked: any[] = [], steps: any[] = [];
  const server = createServer(async (q, r) => {
    let s = ''; for await (const c of q) s += c; const body = s ? JSON.parse(s) : {};
    const main = (body.tools ?? []).length > 0; if (main) asked.push({ url: q.url, ...body }); // the other question is for a title
    const step = main ? steps.shift() ?? 'Finished.' : 'Title', parts = typeof step === 'string' ? [{ text: step }] : (Array.isArray(step[0]) ? step : [step]).map((c: any) => ({ functionCall: { name: `mcp_app_${c[0]}`, args: { toolSummary: 'Working', ...c[1] } } }));
    if (step?.status) { r.writeHead(step.status, { 'Content-Type': 'application/json' }).end(JSON.stringify(step.body)); return; }
    r.writeHead(200, { 'Content-Type': 'text/event-stream' }).end(`data: ${JSON.stringify({ candidates: [{ content: { role: 'model', parts }, finishReason: 'STOP', index: 0 }], usageMetadata: { promptTokenCount: 10, cachedContentTokenCount: 4, candidatesTokenCount: 2, totalTokenCount: 12 } })}\n\n`);
  }).listen(0, '127.0.0.1'); await new Promise((ok) => server.once('listening', ok)); after(() => { server.closeAllConnections(); server.close(); });
  return { asked, steps, env: () => ({ ...home(), GEMINI_API_KEY: 'pretend', GOOGLE_GEMINI_BASE_URL: `http://127.0.0.1:${(server.address() as any).port}` }) };
}

test('a Gemini agent has only our tools, every call passes the gate, and it can be resumed', { skip, timeout: 90_000 }, async () => {
  const { asked, steps, env } = await standIn(), dir = join(root, 'game'); mkdirSync(dir); writeFileSync(join(dir, 'a.luau'), 'return 1\n'); writeFileSync(join(root, 'secret.txt'), 'SECRET-TEXT'); writeFileSync(join(dir, 'GEMINI.md'), 'NOT-OURS');
  const run = geminiRunner(() => exe, env, root), events: AgentEvent[] = []; let submitted = '', during = () => {}, handle: ReturnType<typeof run>;
  const go = (prompt: string, resume?: string, more: object = {}) => (handle = run({ cwd: dir, prompt, resume, system: 'You are the Scripter.', model: 'gemini-4-carbon', effort: 'xhigh', maxTurns: 20, files: ['Read', 'Write', 'Edit', 'Glob', 'Grep'], gate: makeGate(dir, { write: true }), onEvent: (e) => events.push(e),
    tools: [{ name: 'submit_for_review', description: 'Hand in', schema: { summary: z.string() }, run: async (a) => { submitted = a.summary; during(); return 'Submitted.'; } }, { name: 'photo', description: 'A picture', schema: {}, run: async () => [{ type: 'image' as const, data: PIXEL, mime: 'image/png' }] }], ...more })).done;
  for (const ms of [0, 400]) { const p = go('Never mind'); await new Promise((ok) => setTimeout(ok, ms)); handle!.stop(); const end = await Promise.race([p, new Promise<null>((ok) => setTimeout(ok, 8000, null))]); assert.equal(end?.stopped, true); }
  events.length = 0; asked.length = 0; steps.push(['Edit', { file_path: 'a.luau', old_string: 'return 1', new_string: 'return 2' }], ['Read', { file_path: '../secret.txt' }], ['photo', {}], ['submit_for_review', { summary: 'It works' }], 'All done.');
  const r = await go('Do the task'); assert.equal(r.error, undefined); assert.ok(r.ok); assert.equal(readFileSync(join(dir, 'a.luau'), 'utf8'), 'return 2\n'); assert.equal(submitted, 'It works');
  const names = (a: any) => a.tools.flatMap((t: any) => t.functionDeclarations.map((f: any) => f.name)).sort(), all = names(asked[0]);
  assert.deepEqual(all, ['list_resources', 'manage_task', ...['Edit', 'Glob', 'Grep', 'Read', 'Write', 'photo', 'submit_for_review'].map((n) => `mcp_app_${n}`), 'read_resource'].sort(), 'nothing of its own that reaches a file, the web or a command line');
  assert.match(asked[0].url, /gemini-4-carbon/); assert.equal(asked[0].generationConfig.thinkingConfig.thinkingLevel, 'HIGH', 'Carbon has no more than high'); assert.match(JSON.stringify(asked[0].systemInstruction), /You are the Scripter/); assert.doesNotMatch(JSON.stringify(asked), /NOT-OURS|SECRET-TEXT/);
  assert.ok(JSON.stringify(asked[3]).includes(PIXEL.slice(0, 50)), 'it sees pictures'); assert.ok(events.some((e) => e.kind === 'image')); assert.equal(events.filter((e) => e.kind === 'problem').length, 1); assert.deepEqual(events.filter((e) => e.kind === 'tool').map((e: any) => e.name), ['Edit', 'Read', 'mcp__app__photo', 'mcp__app__submit_for_review']); assert.ok(!JSON.stringify(events).includes('toolSummary'));
  assert.deepEqual(events.filter((e) => e.kind === 'text'), [{ kind: 'text', text: 'All done.' }]); assert.deepEqual(r.used, { cost: null, input: 50, cached: 20, output: 10 });
  const id = (events.find((e) => e.kind === 'session') as any).id; steps.push(['submit_for_review', { summary: 'x' }]); during = () => assert.ok(handle.push('Also make it blue'));
  const again = await go('One more thing', id); assert.equal(again.error, undefined); assert.equal(again.used!.input, 70, 'the count goes on'); assert.match(JSON.stringify(asked.at(-1).contents), /Do the task.*One more thing.*Also make it blue/s); assert.match(asked.at(-1).url, /carbon/); assert.deepEqual(names(asked.at(-1)), all);
  assert.deepEqual(events.filter((e) => e.kind === 'read'), [{ kind: 'read', texts: ['Also make it blue'] }]); during = () => {};
  // Stopped in the middle, it still goes on later.
  steps.push(['submit_for_review', { summary: 'y' }]); during = () => handle.stop(); assert.equal((await go('Third', id)).stopped, true); during = () => {}; steps.length = 0; assert.equal((await go('Fourth', id)).error, undefined); assert.match(JSON.stringify(asked.at(-1).contents), /Do the task.*Fourth/s);
  for (let i = 0; i < 6; i++) steps.push(['Read', { file_path: 'a.luau' }]); assert.equal((await go('Long', id, { maxTurns: 4 })).error, OUT_OF_STEPS); steps.length = 0;
  // What goes wrong comes as a message of the model, which must not look like finished work.
  const no = (status: number, state: string, message: string, reason: string) => ({ status, body: { error: { code: status, status: state, message, details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason, domain: 'cloudcode-pa.googleapis.com' }] } } }); events.length = 0;
  steps.push(['Read', { file_path: 'a.luau' }], no(429, 'RESOURCE_EXHAUSTED', 'You have exhausted your capacity on this model. Your quota will reset after 3h12m5s.', 'QUOTA_EXHAUSTED')); const full = await go('Fifth', id); assert.equal(full.ok, false); assert.deepEqual(full.limit, { resets: null, only: 'gemini' }, full.error); assert.ok(!events.some((e) => e.kind === 'text'));
  steps.length = 0; steps.push(no(401, 'UNAUTHENTICATED', 'Request had invalid authentication credentials.', 'CREDENTIALS_MISSING')); const out = await go('Sixth', id); assert.equal(out.error, SIGNED_OUT_GEMINI); assert.equal(out.limit, undefined); steps.length = 0; assert.equal((await go('Seventh', id)).error, undefined);
  const lost = await go('Back', '0123456789abcdef.00000000-0000-4000-8000-000000000000'); assert.equal(lost.lost, true); assert.equal((await go('Other', undefined, { model: 'gemini-none' })).error, 'This Google account cannot use gemini-none. Choose another model in Settings.');
});
test('the models of the account and how long each can think', { skip, timeout: 60_000 }, async () => {
  const { env, asked } = await standIn(), l = await geminiModels(exe!, env(), root); assert.ok(l.some((m) => m.id === 'gemini-4-neon' && m.efforts.includes('xhigh'))); assert.deepEqual(l.find((m) => m.id === 'gemini-4-carbon')?.efforts, ['low', 'medium', 'high']); assert.equal(asked.length, 0);
  assert.equal(nearestEffort('max', ['low', 'high']), 'high'); assert.equal(nearestEffort('low', ['medium']), 'medium'); assert.equal(nearestEffort('high', []), undefined);
});
test('a key that lies around on this PC is never used, and old conversations are tidied up', () => {
  process.env.GEMINI_API_KEY = 'real'; process.env.GOOGLE_API_KEY = 'real'; try { assert.ok(!('GEMINI_API_KEY' in geminiEnv()) && !('GOOGLE_API_KEY' in geminiEnv())); } finally { delete process.env.GEMINI_API_KEY; delete process.env.GOOGLE_API_KEY; }
  const runs = join(root, 'tidy', 'gemini', 'runs'); for (const n of ['a'.repeat(16), 'b'.repeat(16), 'something else']) mkdirSync(join(runs, n), { recursive: true }); const old = new Date(Date.now() - 40 * 86_400_000); utimesSync(join(runs, 'a'.repeat(16)), old, old); utimesSync(join(runs, 'something else'), old, old);
  oldGemini(join(root, 'tidy')); assert.deepEqual(readdirSync(runs).sort(), ['b'.repeat(16), 'something else']);
});
test('a program that is one file is checked and put in its place, and a damaged one is not', async () => {
  const data = Buffer.from('the program'), p = { version: '1', url: 'x', sha512: createHash('sha512').update(data).digest('base64'), file: 'agy.exe' }, ask = (body: Buffer) => (async () => new Response(new Uint8Array(body), { headers: { 'content-length': String(body.length) } })) as typeof fetch, to = join(root, 'tools', 'gemini-1'), seen: (number | null)[] = [];
  await fetchPackage(p, to, (n) => seen.push(n), ask(data)); assert.deepEqual(readdirSync(to), ['agy.exe']); assert.equal(readFileSync(join(to, 'agy.exe'), 'utf8'), 'the program'); assert.equal(seen.at(-1), 100);
  await assert.rejects(fetchPackage(p, `${to}-bad`, () => {}, ask(Buffer.from('something else'))), /damaged/); assert.equal(existsSync(`${to}-bad`), false); assert.equal(existsSync(`${to}-bad.part`), false);
});
test('every tool is described in the part of JSON Schema that Gemini takes', () => {
  const of = (s: z.ZodRawShape) => plainSchema(z.toJSONSchema(z.object(s), { io: 'input' })).properties, number = { type: 'number' };
  assert.deepEqual(of({ at: z.tuple([z.number(), z.number(), z.number()]).describe('Where'), path: z.array(z.tuple([z.number(), z.number()])).max(5) }), { at: { type: 'array', items: number, minItems: 3, maxItems: 3, description: 'Where' }, path: { type: 'array', items: { type: 'array', items: number, minItems: 2, maxItems: 2 }, maxItems: 5 } }, 'a list of fixed length says what is in it');
  assert.deepEqual(of({ mixed: z.tuple([z.string(), z.number()]) }).mixed.items, { anyOf: [{ type: 'string' }, number] });
  assert.deepEqual(of({ how: z.enum(['', 'low']).default('low'), what: z.enum(['a', 'b']), one: z.literal(5) }), { how: { type: 'string', description: 'Without it: "low". One of: "", "low".' }, what: { type: 'string', enum: ['a', 'b'] }, one: { type: 'number', description: 'One of: 5.' } }, 'no choice may be empty');
  assert.deepEqual(of({ maybe: z.string().nullable(), any: z.union([z.string(), z.array(z.string())]), n: z.number().int().positive(), x: z.number().gt(0) }), { maybe: { type: 'string', nullable: true }, any: { anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] }, n: { type: 'integer', minimum: 1 }, x: { type: 'number', minimum: 0, description: 'More than 0.' } });
  const all = plainSchema({ type: 'object', $defs: { P: { type: 'object', properties: { q: { type: ['integer', 'null'] } }, required: ['q', 'gone'] } }, properties: { p: { $ref: '#/$defs/P' }, free: { type: 'object', additionalProperties: { type: 'number' } }, odd: {}, list: { type: 'array' } } });
  assert.deepEqual(all.properties, { p: { type: 'object', properties: { q: { type: 'integer', nullable: true } }, required: ['q'] }, free: { type: 'object', properties: {}, description: 'Any names, each with: {"type":"number"}.' }, odd: { type: 'string' }, list: { type: 'array', items: { type: 'string' } } });
});
test('how full the plan is', () => {
  const at = '2027-01-09T05:07:51Z', resets = '2027-01-09T05:07:51.000Z', answer = (groups: object[]) => ({ status: 'SUCCESS', usage: { input_tokens: 0 }, command: { name: 'usage', data: { description: 'x', groups } } }), week = { id: 'gemini-weekly', name: 'Weekly Limit Remaining', window: 'weekly', remaining_fraction: 1, reset_time: at };
  assert.deepEqual(readLimits(answer([{ name: 'Gemini Models', buckets: [week] }])), [{ name: 'This week', percent: 0, resets }], 'what a free account says');
  assert.deepEqual(readLimits(answer([{ name: 'Gemini Models', buckets: [{ ...week, remaining_fraction: 0.38 }, { id: 'gemini-5h', window: '5h', remaining_fraction: 0, reset_time: 'x' }] }, { name: 'Other', buckets: [week] }])), [{ name: 'This week', group: 'Gemini models', percent: 62, resets }, { name: 'Current 5 hours', group: 'Gemini models', percent: 100, resets: null }, { name: 'This week', group: 'Other', percent: 0, resets }]);
  assert.deepEqual(readLimits('nothing'), []); assert.deepEqual(readLimits(null), []);
});
test('without a sign-in it says so', { skip, timeout: 30_000 }, async () => {
  const r = await geminiRunner(() => null, home, root)({ cwd: root, prompt: 'x', system: 'x', model: '', maxTurns: 1, files: [], tools: [], gate: makeGate(root, { write: false }), onEvent: () => {} }).done; assert.equal(r.error, SIGNED_OUT_GEMINI); assert.equal(r.ok, false); assert.ok(existsSync(root));
});
