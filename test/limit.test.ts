// What Claude Code says when the plan is used up, from a stand-in program that talks like it.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { claudeRunner, EMPTY, OUT_OF_STEPS, singleModels, stepWarnings, USED_UP } from '../server/runner.ts';

const root = mkdtempSync(join(tmpdir(), 'rgm-')); after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
const run = async (lines: object[]) => {
  const exe = join(root, `claude-${Math.random().toString(36).slice(2)}.mjs`), base = { session_id: 's1', uuid: 'u', parent_tool_use_id: null };
  writeFileSync(exe, `import { createInterface } from 'node:readline'; const say = (o) => process.stdout.write(JSON.stringify(o) + '\\n'); createInterface({ input: process.stdin }).on('line', (l) => { const m = JSON.parse(l);
    if (m.type === 'control_request') say({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response: { commands: [], models: [], account: {} } } });
    if (m.type === 'user') for (const x of ${JSON.stringify([{ type: 'system', subtype: 'init', mcp_servers: [], tools: [], model: 'm', cwd: '.' }, ...lines].map((x) => ({ ...base, ...x })))}) say(x); }).on('close', () => process.exit(0));`);
  return claudeRunner(() => ({ exe, env: { ...process.env } }))({ cwd: root, prompt: 'Hi', system: '', model: 'claude-opus-5-6', maxTurns: 3, files: [], tools: [], gate: () => ({ allow: true }), onEvent: () => {} }).done;
};
const said = (error?: string) => ({ type: 'assistant', ...(error ? { error } : {}), message: { role: 'assistant', content: [{ type: 'text', text: 'x' }] } }), refused = (more = {}) => ({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: 1_900_000_000, rateLimitType: 'five_hour', ...more } }), end = (is_error: boolean, result: string) => ({ type: 'result', subtype: 'success', is_error, result, modelUsage: {}, total_cost_usd: 0, usage: {}, permission_denials: [] });

test('a used-up plan is told apart from other errors, with the time it is back', { timeout: 40_000 }, async () => {
  const [plain, opus, text, busy, extra] = await Promise.all([run([refused(), said('rate_limit'), end(true, "You've hit your session limit")]), run([refused({ rateLimitType: 'seven_day_opus' }), said('rate_limit'), end(false, 'x')]), run([said('rate_limit'), end(true, "You've hit your weekly limit · resets Jan 3")]), run([said('rate_limit'), end(true, 'API Error: 429 too many requests')]), run([refused(), said(), end(false, 'Done')])]);
  assert.deepEqual([plain.ok, plain.limit], [false, { resets: 1_900_000_000_000 }]); assert.deepEqual([opus.ok, opus.limit], [false, { resets: 1_900_000_000_000, only: 'opus' }]); assert.deepEqual(text.limit, { resets: null });
  assert.deepEqual((await run([refused({ rateLimitType: undefined }), said('rate_limit'), end(true, "You've hit your Fable 5 limit")])).limit, { resets: 1_900_000_000_000, only: 'fable' });
  assert.deepEqual([busy.ok, busy.limit], [false, undefined], 'only busy for a moment'); assert.deepEqual([extra.ok, extra.limit], [true, undefined], 'extra usage let it go on');
  const broke = await run([said('billing_error'), end(true, 'Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.')]); assert.deepEqual(broke.limit, { resets: null }); assert.ok(EMPTY.test('Credit balance too low'));
  const capped = await run([said(), { ...end(true, ''), subtype: 'error_max_budget_usd', errors: ['Reached maximum budget ($1)'] }]); assert.deepEqual(capped.limit, { resets: null, key: 'amount' });
  for (const no of ['Reached the step limit for one run.', 'usage limit']) assert.ok(!USED_UP.test(no)); assert.ok(USED_UP.test("You've hit your usage limit. Upgrade to Pro or try again at 3:10 PM."));
});
test('an agent hears in time that its steps run out, once early and once right before the end', async () => {
  const at = (max: number, per = 1) => { const warn = stepWarnings(max, (left, last) => `${left}${last ? '!' : ''}`, per), out: string[] = []; for (let i = 1; i <= max * per; i++) { const s = warn(i); if (s) out.push(`${i}:${s}`); } return out; };
  assert.deepEqual(at(150), ['125:25', '142:8!']); assert.deepEqual(at(150, 3), ['375:75', '426:24!']); assert.deepEqual(at(20), ['15:5', '18:2!']); assert.equal(stepWarnings(150, undefined)(149), '');
  const over = await run([said(), { ...end(true, ''), subtype: 'error_max_turns', errors: ['Reached maximum number of turns (3)'] }]); assert.deepEqual([over.ok, over.error, over.limit], [false, OUT_OF_STEPS, undefined]);
});
test('the bar of a single model stays when an answer leaves it out', () => {
  const fable = { display_name: 'Fable', utilization: 4, resets_at: '2027-01-04T19:00:00Z' }, before = Date.parse('2027-01-01'), after = Date.parse('2027-01-05');
  assert.deepEqual(singleModels([fable], before), [fable]); assert.deepEqual(singleModels(undefined, before), [fable]); assert.deepEqual(singleModels(undefined, after), []); singleModels([fable], before); assert.deepEqual(singleModels([], before), []); assert.deepEqual(singleModels(undefined, before), []);
});
