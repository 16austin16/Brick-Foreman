import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { z } from 'zod';
import { fetchPackage } from './download.ts';
import { FILE_TOOLS, type Content } from './filetools.ts';
import type { Model } from './settings.ts';
import type { PlanLimit, Total } from './usage.ts';
import { cleanEnv, GONE, OUT_OF_STEPS, SIGNED_OUT_CODEX, stepWarnings, USED_UP, type Runner, type RunResult } from './runner.ts';

// OpenAI's own Codex program, unmodified, fetched only when somebody chooses Codex. The checksum is the one npm lists for this version.
const PACKAGE = {
  version: '0.180.0', url: 'https://registry.npmjs.org/@openai/codex/-/codex-0.180.0-win32-x64.tgz',
  sha512: 'd2lvL89PG2IqUOoF66EeGOUP9swhXcXDrjcEUqf0oEwa6jUWbGGpi6pnZWugr4UsqsHNcPgMlA5JnHINRH6g0Q==',
};
const folder = (dataDir: string) => join(dataDir, 'tools', `codex-${PACKAGE.version}`);
export function codexProgram(dataDir: string): string | null {
  const exe = process.env.GAME_MAKER_CODEX ?? join(folder(dataDir), 'package/vendor/x86_64-pc-windows-msvc/bin/codex.exe');
  return existsSync(exe) ? exe : null;
}
export const installCodex = (dataDir: string, progress: (percent: number | null) => void) => fetchPackage(PACKAGE, folder(dataDir), progress);

/** Codex gets a home of its own, so its sign-in, settings and history stay apart from any Codex the owner uses elsewhere. */
export function codexEnv(dataDir: string) {
  const home = join(dataDir, 'codex'); mkdirSync(home, { recursive: true });
  const file = join(home, 'config.toml');
  if (!existsSync(file)) writeFileSync(file, 'cli_auth_credentials_store = "auto"\ncheck_for_update_on_startup = false\nweb_search = "disabled"\n\n[analytics]\nenabled = false\n');
  const env = cleanEnv(); for (const k of Object.keys(env)) if (/^(CODEX_|OPENAI_)/.test(k)) delete env[k];
  return { ...env, CODEX_HOME: home };
}

/** Talks to one "codex app-server", OpenAI's interface for apps that run Codex. */
function connect(exe: string, env: Record<string, string | undefined>, on: { request(method: string, params: any): Promise<unknown>; notify(method: string, params: any): void; gone(why: string): void }) {
  const p = spawn(exe, ['app-server'], { env: env as NodeJS.ProcessEnv, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], cwd: env.CODEX_HOME });
  const waiting = new Map<number, { ok: (v: any) => void; no: (e: Error) => void }>(); let next = 1, err = '', over = false;
  const write = (m: object) => { if (!over) p.stdin.write(JSON.stringify(m) + '\n'); };
  const end = (why: string) => { if (over) return; over = true; for (const w of waiting.values()) w.no(new Error(why)); on.gone(why); };
  p.stdin.on('error', () => {}); p.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
  p.on('error', (e) => end(`Codex could not start: ${e.message}`)); p.on('exit', () => end(`Codex closed unexpectedly. ${err.trim().split('\n').at(-1) ?? ''}`.trim()));
  createInterface({ input: p.stdout }).on('line', async (line) => {
    let m: any; try { m = JSON.parse(line); } catch { return; }
    if (m.method && m.id !== undefined) { try { write({ id: m.id, result: await on.request(m.method, m.params) }); } catch (e: any) { write({ id: m.id, error: { code: -32000, message: String(e?.message ?? e) } }); } }
    else if (m.method) on.notify(m.method, m.params);
    else { const w = waiting.get(m.id); waiting.delete(m.id); if (m.error) w?.no(new Error(m.error.message)); else w?.ok(m.result); }
  });
  const call = <T = any>(method: string, params: object = {}) => new Promise<T>((ok, no) => { if (over) return no(new Error('Codex is closed')); const id = next++; waiting.set(id, { ok, no }); write({ id, method, params }); });
  return {
    call, close: () => { if (over) return; over = true; for (const w of waiting.values()) w.no(new Error('Codex is closed')); waiting.clear(); p.stdin.end(); p.kill(); }, // whoever still waits for an answer would wait forever
    hello: async () => { await call('initialize', { clientInfo: { name: 'brick_foreman', title: 'Brick Foreman', version: '1' }, capabilities: { experimentalApi: true, requestAttestation: false } }); write({ method: 'initialized' }); },
  };
}

export async function codexModels(exe: string, env: Record<string, string | undefined>): Promise<Model[]> {
  const c = connect(exe, env, { request: async () => { throw new Error('Not available'); }, notify: () => {}, gone: () => {} });
  const late = setTimeout(() => c.close(), 20_000);
  try { await c.hello(); return (await c.call('model/list')).data.filter((m: any) => !m.hidden).map((m: any) => ({ id: m.model, name: m.displayName, about: m.description ?? '', efforts: (m.supportedReasoningEfforts ?? []).map((e: any) => e.reasoningEffort).filter(Boolean) })); }
  finally { clearTimeout(late); c.close(); }
}

/** How full the ChatGPT plan is, asked from Codex itself. Nothing is sent to a model. Null: no plan limits apply. */
export async function codexLimits(exe: string, env: Record<string, string | undefined>): Promise<PlanLimit[] | null> {
  const c = connect(exe, env, { request: async () => { throw new Error('Not available'); }, notify: () => {}, gone: () => {} }), late = setTimeout(() => c.close(), 20_000), stop = new Promise<never>((_, no) => setTimeout(() => no(new Error('no answer')), 20_000).unref());
  const ask = async () => {
    await c.hello(); const r = await c.call('account/rateLimits/read').catch((e) => { if (/authentication required/i.test(e.message)) return null; throw e; }); if (!r) return null; // signed out, or an API key
    const all: any[] = Object.values(r.rateLimitsByLimitId ?? {}), main = r.rateLimits, others = all.filter((x) => x && x.limitId !== main?.limitId);
    const span = (min: number | null) => !min ? 'Current period' : min === 10_080 ? 'This week' : min % 1440 === 0 ? `Current ${min === 1440 ? 'day' : `${min / 1440} days`}` : min >= 60 ? `Current ${min === 60 ? 'hour' : `${Math.round(min / 60)} hours`}` : `Current ${min} minutes`;
    return [main, ...others].flatMap((x) => x ? [x.primary, x.secondary].flatMap((w) => w ? [{ name: `${span(w.windowDurationMins)}${x === main ? '' : `, ${x.limitName ?? x.limitId} only`}`, percent: w.usedPercent, resets: w.resetsAt ? new Date(w.resetsAt * 1000).toISOString() : null }] : []) : []);
  };
  try { return await Promise.race([ask(), stop]); } finally { clearTimeout(late); c.close(); }
}

// Everything Codex could do by itself is off. An agent has only the tools handed to it below, and each call passes the same gate as Claude's.
const OFF = Object.fromEntries(['apps', 'browser_use', 'browser_use_external', 'computer_use', 'goals', 'image_generation', 'memories', 'multi_agent', 'multi_agent_v2', 'plugins', 'shell_tool', 'skills', 'unified_exec', 'code_mode_host', 'tool_suggest', 'view_image', 'sleep_tool'].map((f) => [`features.${f}`, false]));

/** Codex tells an agent that its sandbox only reads. That is about Codex's own tools, which are off, and some agents gave up because of it. */
const CAN_WRITE = 'Write and Edit save files in your project folder. A note about a sandbox that only permits reading is not about your tools.';

export const codexRunner = (program: () => string | null, env: () => Record<string, string | undefined>): Runner => (o) => {
  let stopped = false, open = true, turn: string | null = null, thread = '', calls = 0, used: Total | undefined; const warn = stepWarnings(o.maxTurns, o.nearEnd);
  // A step is one answer of the model, however many tools it uses, as with Claude. Its use of tokens is told once for each.
  let answers = 0, next = true;
  let conn: ReturnType<typeof connect> | undefined, vf: Client | undefined;
  const queue: string[] = []; let finish = (_e?: string) => {};
  const tools = new Map<string, { full: string; spec: { description: string; inputSchema: unknown }; run: (a: any) => Promise<Content[]> }>();
  const schema = (s: z.ZodRawShape) => { const { $schema: _, ...j } = z.toJSONSchema(z.object(s), { io: 'input' }) as any; return j; };

  const input = (text: string) => [{ type: 'text', text, text_elements: [] }];
  const steer = async (text: string) => { try { await conn!.call('turn/steer', { threadId: thread, input: input(text), expectedTurnId: turn }); o.onEvent({ kind: 'read', texts: [text] }); } catch { queue.push(text); } };

  const done = (async (): Promise<RunResult> => {
    let error: string | undefined, limited = false;
    try {
      const exe = program(); if (!exe) throw new Error(SIGNED_OUT_CODEX);
      for (const n of o.files) tools.set(n, { full: n, spec: { description: FILE_TOOLS[n].description, inputSchema: schema(FILE_TOOLS[n].schema) }, run: async (a) => FILE_TOOLS[n].run(o.cwd, z.object(FILE_TOOLS[n].schema).parse(a)) });
      for (const t of o.tools) tools.set(t.name, { full: `mcp__app__${t.name}`, spec: { description: t.description, inputSchema: schema(t.schema) }, run: async (a) => { const r = await t.run(z.object(t.schema).parse(a)); return typeof r === 'string' ? [{ type: 'text', text: r }] : r; } });
      for (const [server, c] of Object.entries(o.mcp ?? {}) as [string, any][]) {
        vf = new Client({ name: 'brick-foreman', version: '1' });
        try { await vf.connect(new StdioClientTransport({ command: c.command, args: c.args, env: { ...(cleanEnv() as Record<string, string>), ...c.env }, stderr: 'ignore' })); }
        catch { throw new Error(`Could not connect to ${server}`); }
        for (const t of (await vf.listTools()).tools) {
          const full = `mcp__${server}__${t.name}`; if (o.hidden?.includes(full)) continue;
          tools.set(`vf_${t.name}`, { full, spec: { description: t.description ?? t.name, inputSchema: t.inputSchema }, run: async (a) => {
            const r: any = await vf!.callTool({ name: t.name, arguments: a }, undefined, { timeout: 300_000 });
            const parts: Content[] = r.content.map((x: any) => x.type === 'image' ? { type: 'image', data: x.data, mime: x.mimeType } : { type: 'text', text: x.text ?? '' });
            if (r.isError) throw new Error(parts.map((x) => x.type === 'text' ? x.text : '').join('\n')); return parts;
          } });
        }
      }
      if (stopped) throw new Error('stopped');

      const over = new Promise<string | undefined>((ok) => { finish = ok; });
      conn = connect(exe, env(), {
        gone: (why) => finish(why),
        notify: (method, p) => {
          if (p?.threadId && p.threadId !== thread) return; o.alive?.();
          if (method === 'thread/tokenUsage/updated') { const t = p.tokenUsage.total; if (t.outputTokens !== used?.output) next = true; used = { cost: null, input: t.inputTokens, cached: t.cachedInputTokens, output: t.outputTokens }; }
          if (method === 'turn/started') turn = p.turn.id;
          if (method === 'item/agentMessage/delta') o.onEvent({ kind: 'delta', text: p.delta });
          if (method === 'item/completed' && p.item.type === 'agentMessage' && p.item.text.trim()) o.onEvent({ kind: 'text', text: p.item.text });
          if (method === 'item/completed' && p.item.type === 'contextCompaction') o.onEvent({ kind: 'compacted' });
          if (method === 'turn/completed') {
            turn = null; const e = p.turn.error; limited = e?.codexErrorInfo === 'usageLimitExceeded';
            if (p.turn.status !== 'completed') return finish(e?.codexErrorInfo === 'unauthorized' ? SIGNED_OUT_CODEX : e?.message ?? 'Codex stopped before it was finished.');
            if (queue.length) { const texts = [...queue]; queue.length = 0; conn!.call('turn/start', { threadId: thread, input: input(texts.join('\n\n')) }).then((r) => { turn = r.turn.id; o.onEvent({ kind: 'read', texts }); }, (x) => { queue.unshift(...texts); finish(x.message); }); }
            else { open = false; finish(); }
          }
        },
        request: async (method, p) => {
          if (method !== 'item/tool/call') throw new Error('Not available.'); // no approvals, no extra permissions, no sign-in on the agent's behalf
          const reply = (parts: Content[], success: boolean) => ({ success, contentItems: parts.map((c) => c.type === 'image' ? { type: 'inputImage', imageUrl: `data:${c.mime};base64,${c.data}` } : { type: 'inputText', text: c.text }) });
          const t = tools.get(p.tool), problem = (text: string) => { o.onEvent({ kind: 'problem', text: text.slice(0, 600) }); return reply([{ type: 'text', text }], false); };
          if (!t) return problem(`There is no tool ${p.tool}.`);
          calls++; if (next) { answers++; next = false; } const steps = Math.max(answers, Math.ceil(calls / 20)); // the second only for when that is not told
          if (steps > o.maxTurns) { finish(OUT_OF_STEPS); return problem('Reached the step limit.'); }
          let args = p.arguments ?? {}; if (typeof args === 'string') try { args = JSON.parse(args); } catch { return problem('The arguments were not valid.'); }
          o.onEvent({ kind: 'tool', name: t.full, input: args });
          const v = o.gate(t.full, args); if (!v.allow) return problem(`Not allowed: ${v.reason}`);
          const near = warn(steps), more: Content[] = near ? [{ type: 'text', text: near }] : [];
          try { const parts = await t.run(v.input ?? args); for (const c of parts) if (c.type === 'image') o.onEvent({ kind: 'image', data: c.data, mime: c.mime }); return reply([...parts, ...more], true); }
          catch (e: any) { const r = problem(e instanceof z.ZodError ? z.prettifyError(e) : String(e?.message ?? e)); return near ? { ...r, contentItems: [...r.contentItems, ...reply(more, false).contentItems] } : r; }
        },
      });
      await conn.hello();
      const who = await conn.call('account/read', {}); if (!who.account && who.requiresOpenaiAuth) throw new Error(SIGNED_OUT_CODEX);
      const writes = o.files.includes('Write') && o.files.includes('Edit'), system = writes ? `${o.system}\n\n${CAN_WRITE}` : o.system;
      const common = { cwd: o.cwd, model: o.model || null, baseInstructions: system, approvalPolicy: 'never', sandbox: 'read-only', config: { ...OFF, web_search: 'disabled', project_doc_max_bytes: 0, 'skills.include_instructions': false, include_permissions_instructions: false } };
      const started = o.resume ? await conn.call('thread/resume', { ...common, threadId: o.resume, excludeTurns: true })
        : await conn.call('thread/start', { ...common, environments: [], dynamicTools: [...tools].map(([name, t]) => ({ type: 'function', name, ...t.spec })) });
      thread = started.thread.id; o.onEvent({ kind: 'session', id: thread });
      const r = await conn.call('turn/start', { threadId: thread, environments: [], input: input(o.resume && writes ? `${o.prompt}\n\n(${CAN_WRITE})` : o.prompt) /* an older conversation still has the note */, ...(o.effort ? { effort: o.effort } : {}) }); turn ??= r.turn.id;
      error = await over;
    } catch (e: any) { error = e?.message ?? String(e); }
    if (error && /401|unauthorized|not logged in/i.test(error)) error = SIGNED_OUT_CODEX;
    open = false; conn?.close(); await vf?.close().catch(() => {});
    return { ok: !error && !stopped, stopped, error: stopped ? undefined : error, lost: !!o.resume && !stopped && GONE.test(error ?? ''), used, limit: error && !stopped && (limited || USED_UP.test(error)) ? { resets: null } : undefined, undelivered: queue.splice(0) };
  })();
  return {
    push: (t) => { if (!open) return false; if (conn && turn) steer(t); else queue.push(t); return true; },
    stop: () => { stopped = true; open = false; finish(); conn?.close(); }, done,
  };
};

export interface Painting { prompt: string; /** Pictures to work from: to change one, or to keep its look. */ from?: string[]; transparent?: boolean }
/** Makes one picture with OpenAI's image model, through Codex's own image tool. It counts toward the ChatGPT plan that is signed in, never a paid key. */
export const codexPainter = (program: () => string | null, env: () => Record<string, string | undefined>, { most = 300_000, open = connect } = {}) => async ({ prompt, from = [], transparent }: Painting): Promise<Buffer> => {
  const exe = program(); if (!exe) throw new Error('Codex is not set up. The owner can sign in with a ChatGPT plan in Settings, Accounts.');
  let finish = (_e?: string) => {}, thread = '', data: Buffer | null = null, said = '', limit = ''; const over = new Promise<string | undefined>((ok) => { finish = ok; }), late = setTimeout(() => finish('The picture took too long. Try again.'), most);
  const conn = open(exe, env(), {
    gone: (why) => finish(why), request: async () => { throw new Error('Not available.'); },
    notify: (method, p) => {
      if (p?.threadId && p.threadId !== thread) return; const i = p?.item;
      if (method === 'item/completed' && i?.type === 'agentMessage') said = i.text;
      if (method === 'item/completed' && i?.type === 'imageGeneration') {
        if (i.failure) limit = `The pictures of the ChatGPT plan are used up${i.failure.resetsAt ? ` until ${new Date(i.failure.resetsAt * 1000).toLocaleString()}` : ''}.`;
        else if (i.result) data = Buffer.from(i.result, 'base64'); else if (i.savedPath && existsSync(i.savedPath)) data = readFileSync(i.savedPath);
        if (data || limit) finish();
      }
      if (method === 'turn/completed') { const e = p.turn.error; finish(e ? e.codexErrorInfo === 'unauthorized' ? SIGNED_OUT_CODEX : e.message : undefined); }
    },
  });
  try {
    await conn.hello(); const who = await conn.call('account/read', {}); if (who.account?.type !== 'chatgpt') throw new Error('Making pictures needs a ChatGPT plan signed in under Settings, Accounts.'); // with a key every picture would cost money
    const t = await conn.call('thread/start', { cwd: env().CODEX_HOME, model: null, ephemeral: true, approvalPolicy: 'never', sandbox: 'read-only', environments: [], config: { ...OFF, 'features.image_generation': true, web_search: 'disabled', project_doc_max_bytes: 0, 'skills.include_instructions': false },
      baseInstructions: 'You make exactly one picture with your image generation tool (image_gen.imagegen) and then end. When pictures are attached, include them with num_last_images_to_include. Pass the description on as it is, adding nothing of your own. Never make a second one. If you cannot, say why in one sentence.' });
    thread = t.thread.id;
    await conn.call('turn/start', { threadId: thread, environments: [], effort: 'low', input: [{ type: 'text', text: `${from.length ? 'Work from the attached picture or pictures. ' : ''}${transparent ? 'The background must be fully transparent. ' : ''}The picture:\n${prompt}`, text_elements: [] }, ...from.map((path) => ({ type: 'localImage', path }))] });
    const error = await over; if (error && !data) throw new Error(error); if (limit) throw new Error(limit);
    if (!data) throw new Error(`No picture was made.${said ? ` ${said.slice(0, 300)}` : ''}`); return data;
  } finally { clearTimeout(late); conn.close(); }
};
