// Gemini, through Google's own Antigravity program, unmodified, and its interface for other apps (the Agent Client Protocol, "agy acp").
// Google's terms allow that, and do not allow using its sign-in anywhere else, so this app never touches the sign-in.
import { execFile, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fetchPackage } from './download.ts';
import { caller, ourTools, type OurTool } from './ourtools.ts';
import { cleanEnv, GONE, side, SIGNED_OUT_GEMINI, USED_UP, type Runner, type RunResult } from './runner.ts';
import type { Content } from './filetools.ts';
import type { Model } from './settings.ts';
import type { PlanLimit, Total } from './usage.ts';

// Fetched from Google only when somebody chooses Gemini. The checksum is the one Google's own installer checks.
const PACKAGE = {
  version: '1.6.7', url: 'https://storage.googleapis.com/antigravity-public/antigravity-cli/1.6.7-6098544143237120/windows-x64/cli_windows_x64.exe',
  sha512: Buffer.from('59bcd55817b88e2a499e709ee45aafe8fcd79e29f5f81c160ccf292e1229e027e25923e715b7b53ac0453b1b8580a5e7ea7312ba5c6455a3018cd072d7e9f11a', 'hex').toString('base64'), file: 'agy.exe',
};
const folder = (dataDir: string) => join(dataDir, 'tools', `gemini-${PACKAGE.version}`), own = (dataDir: string) => join(dataDir, 'gemini');
export function geminiProgram(dataDir: string): string | null { const exe = process.env.GAME_MAKER_GEMINI ?? join(folder(dataDir), PACKAGE.file); return existsSync(exe) ? exe : null; }
export const installGemini = (dataDir: string, progress: (percent: number | null) => void) => fetchPackage(PACKAGE, folder(dataDir), progress);

type Env = Record<string, string | undefined>;
/** No key from elsewhere on this PC: a run must never cost money by itself. The owner's real home stays: the program keeps a note in its .gemini folder there that somebody is signed in, and without it says nobody is. */
export function geminiEnv(): Env { const env = cleanEnv(); for (const k of Object.keys(env)) if (/^(GEMINI_|GOOGLE_|AGY_)/.test(k)) delete env[k]; return { ...env, AGY_CLI_DISABLE_AUTO_UPDATE: 'true' /* the version whose checksum was checked stays */ }; }

// Everything the program could do by itself is off: an agent defined without the built-in parts, which has only the tools handed to it below.
const AGENT = 'builder', FORBID = ['command(*)', 'read_file(*)', 'write_file(*)', 'read_url(*)', 'execute_url(*)', 'download_url(*)'];
function prepare(dir: string, system: string, url: string, secret: string, tools: Map<string, OurTool>) {
  for (const d of ['config/agents', 'antigravity-cli', 'empty']) mkdirSync(join(dir, d), { recursive: true });
  writeFileSync(join(dir, 'config/agents', `${AGENT}.md`), `---\nname: ${AGENT}\ndescription: Works for Brick Foreman\nexcludeDefaultComponents: true\ncommandExecutionPolicy: "off"\ntools: []\n---\n${system}\n`);
  writeFileSync(join(dir, 'antigravity-cli/settings.json'), JSON.stringify({ permissions: { allow: ['mcp(app/*)'], deny: FORBID } }));
  // "eager" shows a tool to the model as it is. Otherwise it would have to look it up in a file first.
  writeFileSync(join(dir, 'config/mcp_config.json'), JSON.stringify({ mcpServers: { app: { serverUrl: url, headers: { Authorization: `Bearer ${secret}` }, timeoutSeconds: 3600, tools: Object.fromEntries([...tools.keys()].map((n) => [n, { eager: true }])) } } }));
}

/**
 * Gemini takes only a part of JSON Schema for the arguments of a tool, and one tool it does not understand stops the whole run.
 * This says the same with what it knows; what gets lost in the shape goes into the description. Our own check of the arguments stays as strict as it was.
 */
export function plainSchema(s: any, defs: any = s?.$defs ?? s?.definitions ?? {}, deep = 0): any {
  if (!s || typeof s !== 'object' || deep > 12) return { type: 'string' };
  const go = (x: any) => plainSchema(x, defs, deep + 1), notes: string[] = s.default === undefined || s.default === '' || typeof s.default === 'object' ? [] : [`Without it: ${JSON.stringify(s.default)}.`], about = (x: any) => { const d = [s.description, ...notes].filter(Boolean).join(' '); return d ? { ...x, description: d } : x; };
  if (typeof s.$ref === 'string') return plainSchema({ ...defs[s.$ref.split('/').at(-1)], ...(s.description ? { description: s.description } : {}) }, defs, deep + 1);
  if (Array.isArray(s.allOf)) { const { allOf, ...rest } = s; return go(allOf.reduce((a: any, b: any) => ({ ...a, ...b, properties: { ...a.properties, ...b.properties }, required: [...(a.required ?? []), ...(b.required ?? [])] }), rest)); }
  const list: any[] | undefined = s.anyOf ?? s.oneOf ?? (Array.isArray(s.type) ? s.type.map((type: string) => ({ ...s, type, description: undefined })) : undefined);
  if (list) {
    const some = list.filter((x) => x?.type !== 'null'), nullable = some.length < list.length ? { nullable: true } : {}, kinds = [...new Map(some.map(go).map((x) => [JSON.stringify(x), x])).values()];
    return about(kinds.length === 1 ? { ...kinds[0], ...nullable, ...(kinds[0].description && !s.description ? { description: kinds[0].description } : {}) } : { anyOf: kinds.length ? kinds : [{ type: 'string' }], ...nullable });
  }
  const fixed: any[] | undefined = s.enum ?? ('const' in s ? [s.const] : undefined), type = s.type ?? (fixed ? typeof fixed[0] : s.properties ? 'object' : s.items || s.prefixItems ? 'array' : 'string'), keep = (...keys: string[]) => Object.fromEntries(keys.filter((k) => typeof s[k] === 'number').map((k) => [k, s[k]]));
  if (fixed) { if (fixed.every((x) => typeof x === 'string' && x)) return about({ type: 'string', enum: fixed }); notes.push(`One of: ${fixed.map((x) => JSON.stringify(x)).join(', ')}.`); return about({ type }); }
  if (type === 'array') {
    const each: any[] = Array.isArray(s.prefixItems) ? s.prefixItems : Array.isArray(s.items) ? s.items : [], many = each.length ? { minItems: each.length, maxItems: each.length } : keep('minItems', 'maxItems'), kinds = [...new Map(each.map(go).map((x) => [JSON.stringify(x), x])).values()];
    return about({ type, items: each.length ? kinds.length === 1 ? kinds[0] : { anyOf: kinds } : go(s.items ?? { type: 'string' }), ...many });
  }
  if (type === 'object') {
    const props = Object.entries(s.properties ?? {}); if (!props.length && s.additionalProperties && typeof s.additionalProperties === 'object') notes.push(`Any names, each with: ${JSON.stringify(go(s.additionalProperties))}.`);
    const required = (s.required ?? []).filter((k: string) => Object.hasOwn(s.properties ?? {}, k)); return about({ type, properties: Object.fromEntries(props.map(([k, v]) => [k, go(v)])), ...(required.length ? { required } : {}) });
  }
  if (type === 'integer' || type === 'number') {
    const step = type === 'integer' ? 1 : 0, out: any = { type, ...keep('minimum', 'maximum') }; if (typeof s.exclusiveMinimum === 'number') { out.minimum ??= s.exclusiveMinimum + step; if (!step) notes.push(`More than ${s.exclusiveMinimum}.`); } if (typeof s.exclusiveMaximum === 'number') { out.maximum ??= s.exclusiveMaximum - step; if (!step) notes.push(`Less than ${s.exclusiveMaximum}.`); }
    for (const k of ['minimum', 'maximum']) if (Math.abs(out[k]) >= Number.MAX_SAFE_INTEGER) delete out[k]; return about(out);
  }
  return about({ type: type === 'boolean' ? 'boolean' : 'string', ...(type === 'boolean' ? {} : keep('minLength', 'maxLength')), ...(typeof s.pattern === 'string' && type === 'string' ? { pattern: s.pattern } : {}) });
}

/** Hands our tools to one agent, on this PC only and with a secret of its own. */
async function serveTools(tools: Map<string, OurTool>, call: (name: string, args: any) => Promise<{ parts: Content[]; ok: boolean }>) {
  const secret = randomBytes(24).toString('hex'); let listed = () => {}; const ready = new Promise<void>((ok) => { listed = ok; });
  const server = createServer(async (q, r) => {
    const send = (code: number, body?: object) => { r.writeHead(code, { 'Content-Type': 'application/json' }); r.end(body ? JSON.stringify(body) : undefined); };
    try {
      if (q.headers.authorization !== `Bearer ${secret}` || q.headers.origin) return send(403); if (q.method !== 'POST') return send(405);
      const parts: Buffer[] = []; for await (const c of q) parts.push(c as Buffer); const m = JSON.parse(Buffer.concat(parts).toString('utf8')); if (m.id === undefined) return send(202);
      const ok = (result: object) => send(200, { jsonrpc: '2.0', id: m.id, result });
      if (m.method === 'initialize') return ok({ protocolVersion: m.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'app', version: '1' } });
      if (m.method === 'ping') return ok({});
      if (m.method === 'tools/list') { ok({ tools: [...tools].map(([name, t]) => ({ name, description: t.spec.description, inputSchema: plainSchema(t.spec.inputSchema) })) }); return listed(); }
      if (m.method === 'tools/call') {
        const name = String(m.params?.name), args = { ...m.params?.arguments }; for (const k of ['toolSummary', 'toolAction']) if (!tools.get(name)?.spec.inputSchema?.properties?.[k]) delete args[k]; // added by the program for its own page
        const a = await call(name, args); return ok({ content: a.parts.map((c) => c.type === 'image' ? { type: 'image', data: c.data, mimeType: c.mime } : { type: 'text', text: c.text }), isError: !a.ok });
      }
      send(200, { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Not available' } });
    } catch { if (!r.headersSent) send(400); else r.end(); }
  });
  server.requestTimeout = 0; await new Promise<void>((ok, no) => { server.once('error', no); server.listen(0, '127.0.0.1', ok); });
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`, secret, ready, close: () => { server.closeAllConnections(); server.close(); } };
}

/** Talks to one "agy acp". */
function connect(exe: string, args: string[], env: Env, cwd: string, on: { update(u: any): void; gone(why: string): void }) {
  const p = spawn(exe, ['acp', '--disable-telemetry', ...args], { env: env as NodeJS.ProcessEnv, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], cwd });
  const waiting = new Map<number, { ok: (v: any) => void; no: (e: Error) => void }>(); let next = 1, err = '', over = false;
  const write = (m: object) => { if (!over) p.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n'); };
  const end = (why: string) => { if (over) return; over = true; for (const w of waiting.values()) w.no(new Error(why)); waiting.clear(); on.gone(why); };
  const gone = new Promise<void>((ok) => { p.on('exit', () => ok()); p.on('error', () => ok()); });
  p.stdin.on('error', () => {}); p.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
  p.on('error', (e) => end(`Gemini could not start: ${e.message}`)); p.on('exit', () => end(`Gemini closed unexpectedly. ${err.trim().split('\n').at(-1) ?? ''}`.trim()));
  createInterface({ input: p.stdout }).on('line', (line) => {
    let m: any; try { m = JSON.parse(line); } catch { return; }
    if (m.method && m.id !== undefined) { // only our own tools, should it ever ask
      const ours = m.method === 'session/request_permission' && /^mcp_app_/.test(m.params?.toolCall?.name ?? ''), pick = ours && m.params.options?.find((x: any) => x.kind === 'allow_once');
      write(m.method === 'session/request_permission' ? { id: m.id, result: { outcome: pick ? { outcome: 'selected', optionId: pick.optionId } : { outcome: 'cancelled' } } } : { id: m.id, error: { code: -32601, message: 'Not available' } });
    } else if (m.method === 'session/update') on.update(m.params);
    else if (m.id !== undefined) { const w = waiting.get(m.id); waiting.delete(m.id); if (m.error) w?.no(Object.assign(new Error([m.error.message, typeof m.error.data === 'string' ? m.error.data : m.error.data?.message].filter(Boolean).join(': ')), { code: m.error.code })); else w?.ok(m.result); }
  });
  const call = <T = any>(method: string, params: object = {}) => new Promise<T>((ok, no) => { if (over) return no(new Error('Gemini is closed')); const id = next++; waiting.set(id, { ok, no }); write({ id, method, params }); });
  return {
    call, tell: (method: string, params: object) => write({ method, params }), gone,
    close: () => { if (over) return; over = true; for (const w of waiting.values()) w.no(new Error('Gemini is closed')); waiting.clear(); p.stdin.end(); p.kill(); },
    hello: async () => { await call('initialize', { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: 'brick-foreman', title: 'Brick Foreman', version: '1' } }); if (env.GEMINI_API_KEY) await call('authenticate', { methodId: 'gemini-api-key' }); },
  };
}
const signedOut = (e: any) => e?.code === -32000 || /authentication required|not signed in|unauthenticated/i.test(e?.message ?? '');
/** The plan's own words for it are not written down anywhere, so this is wide. */
const LIMIT = /RESOURCE_EXHAUSTED|exhausted your|quota|rate.?limit|usage limit|limit reached/i;
/** When it cannot go on, it says so as if the model had, and ends the turn as if all went well: "\n⚠ You have exhausted your quota on this model.\n". */
const trouble = (text: string) => /^\n⚠ ([\s\S]+)\n$/.exec(text)?.[1].trim() ?? '';
type Option = { id: string; currentValue: string; options: { value: string; name: string; description?: string }[] };
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'];
/** The thinking time itself, or the nearest one below that this model has. */
export const nearestEffort = (want: string, has: string[]): string | undefined => EFFORTS.slice(0, EFFORTS.indexOf(want) + 1).reverse().find((e) => has.includes(e)) ?? EFFORTS.find((e) => has.includes(e));

/** The models this account can use, and how long each can think. Nothing is sent to a model. */
export async function geminiModels(exe: string, env: Env, dataDir: string): Promise<Model[]> {
  const dir = join(own(dataDir), 'models'), cwd = join(dir, 'empty'); mkdirSync(cwd, { recursive: true });
  const c = connect(exe, [`--gemini-dir=${dir}`], env, cwd, { update: () => {}, gone: () => {} }), late = setTimeout(() => c.close(), 40_000);
  try {
    await c.hello(); const s = await c.call('session/new', { cwd, mcpServers: [] }), all: Option[] = s.configOptions ?? [], models = all.find((x) => x.id === 'model'), list: Model[] = [];
    for (const m of models?.options ?? []) {
      const now: Option[] = (await c.call('session/set_config_option', { sessionId: s.sessionId, configId: 'model', value: m.value })).configOptions ?? [];
      list.push({ id: m.value, name: side(m.value) === 'gemini' ? m.name : `${m.name} (Gemini plan)`, about: m.description ?? '', efforts: (now.find((x) => x.id === 'thought_level')?.options ?? []).map((x) => x.value).filter((x) => EFFORTS.includes(x)) });
    }
    return list;
  } finally { clearTimeout(late); c.close(); }
}

/** How full the plan is, asked from the program itself. Nothing is sent to a model. Null: no plan limits apply. */
export function geminiLimits(exe: string, env: Env): Promise<PlanLimit[] | null> {
  return new Promise((ok, no) => execFile(exe, ['usage', '--json'], { env: env as NodeJS.ProcessEnv, windowsHide: true, timeout: 30_000, maxBuffer: 4_000_000 }, (e, out, err) => {
    if (/sign in/i.test(String(err))) return ok(null); if (e) return no(new Error('no answer')); try { ok(readLimits(JSON.parse(String(out)))); } catch { no(new Error('no answer')); }
  }));
}
/** Groups of models that share limits, each with a limit per week and, on a paid plan, per 5 hours. */
export function readLimits(answer: any): PlanLimit[] {
  const groups = (answer?.command?.data?.groups ?? []) as any[];
  return groups.flatMap((g) => (g.buckets ?? []).flatMap((b: any): PlanLimit[] => {
    if (typeof b.remaining_fraction !== 'number') return []; const t = Date.parse(b.reset_time), span = `${b.window} ${b.id}`, when = /week/i.test(span) ? 'This week' : /5|five/i.test(span) ? 'Current 5 hours' : String(b.name ?? '').replace(/ remaining$/i, '') || 'Current period';
    return [{ name: when, ...(groups.length > 1 && g.name ? { group: String(g.name).replace(/ Models$/, ' models') } : {}), percent: Math.round(Math.max(0, Math.min(1, 1 - b.remaining_fraction)) * 100), resets: Number.isNaN(t) ? null : new Date(t).toISOString() }];
  }));
}

/** A conversation lives in the folder it began in, so its name here says both. */
const split = (id: string) => /^([a-f0-9]{16})\.([\w-]{8,80})$/.exec(id);
/** Conversations nobody went on with for a month. The app starts a new one from what it keeps itself. */
export function oldGemini(dataDir: string, now = Date.now()) {
  const runs = join(own(dataDir), 'runs'); if (!existsSync(runs)) return;
  for (const d of readdirSync(runs)) if (/^[a-f0-9]{16}$/.test(d)) try { if (now - statSync(join(runs, d)).mtimeMs > 30 * 86_400_000) rmSync(join(runs, d), { recursive: true, force: true }); } catch { /* next time */ }
}

export const geminiRunner = (program: () => string | null, env: () => Env, dataDir: string): Runner => (o) => {
  let stopped = false, open = true, answers = 0, told = 0, used: Total | undefined, before: Total = { cost: null, input: 0, cached: 0, output: 0 };
  let conn: ReturnType<typeof connect> | undefined, ours: Awaited<ReturnType<typeof ourTools>> | undefined, served: Awaited<ReturnType<typeof serveTools>> | undefined, halt = (_e: string) => {};
  const queue: string[] = [], hand = () => { const texts = queue.splice(0); o.onEvent({ kind: 'read', texts }); return texts.join('\n\n'); };
  let said = '', part = '', failed = ''; const spoken = () => { const text = said; said = ''; if (text.trim()) o.onEvent({ kind: 'text', text }); };

  const done = (async (): Promise<RunResult> => {
    let error: string | undefined; const ended = new Promise<never>((_, no) => { halt = (e) => no(new Error(e)); }); ended.catch(() => {});
    try {
      const exe = program(); if (!exe) throw new Error(SIGNED_OUT_GEMINI);
      const back = o.resume ? split(o.resume) : null, name = back?.[1] ?? randomBytes(8).toString('hex'), dir = join(own(dataDir), 'runs', name), cwd = join(dir, 'empty'), count = join(dir, 'used.json');
      if (o.resume && (!back || !existsSync(dir))) throw new Error('No conversation found.');
      ours = await ourTools(o); const call = caller(o, ours.tools, (calls) => Math.max(answers, Math.ceil(calls / 20)), (why) => halt(why));
      // Messages that came meanwhile go along with the result of its next tool call, as with Claude.
      served = await serveTools(ours.tools, async (n, args) => { const r = await call(n, args); return queue.length && !stopped ? { ...r, parts: [...r.parts, { type: 'text', text: `New message for you, sent while you were working:\n${hand()}` }] } : r; });
      if (stopped) throw new Error('stopped');
      prepare(dir, o.system, served.url, served.secret, ours.tools); utimesSync(dir, new Date(), new Date()); try { before = JSON.parse(readFileSync(count, 'utf8')); } catch { /* a new one */ }
      const sum = (u: any): Total => ({ cost: null, input: before.input + (u.inputTokens ?? 0) + (u.cachedReadTokens ?? 0) + (u.cachedWriteTokens ?? 0), cached: before.cached + (u.cachedReadTokens ?? 0), output: before.output + (u.outputTokens ?? 0) });
      const keep = (u: any, whole: boolean) => { if (!u) return; used = sum(u); if (whole) before = used; try { writeFileSync(count, JSON.stringify(used)); } catch { /* only the count */ } };
      let session = '';
      conn = connect(exe, [`--gemini-dir=${dir}`, `--agent=${AGENT}`], env(), cwd, {
        gone: (why) => halt(why),
        update: (p) => {
          if (p.sessionId !== session || !session) return; o.alive?.(); const u = p.update ?? {};
          if (u.sessionUpdate === 'agent_message_chunk' && u.content?.type === 'text') { failed = trouble(u.content.text); if (failed) return; if (u.messageId !== part) { spoken(); part = u.messageId; } said += u.content.text; o.onEvent({ kind: 'delta', text: u.content.text }); }
          else if (u.sessionUpdate === 'tool_call') { failed = ''; spoken(); }
          else if (u.sessionUpdate === 'usage_update') { const t = u._meta?.antigravity?.turnUsage; if (t && t.totalTokens !== told) { told = t.totalTokens; answers++; keep(t, false); } }
        },
      });
      const race = <T>(p: Promise<T>) => Promise.race([p, ended]);
      await race(conn.hello());
      let s: any; if (back) { s = await race(conn.call('session/resume', { sessionId: back[2], cwd, mcpServers: [] })).catch((e) => { throw /read session|not found|unknown session/i.test(e.message) || e.code === -32002 ? new Error('No conversation found.') : e; }); session = back[2]; }
      else { s = await race(conn.call('session/new', { cwd, mcpServers: [] })); session = s.sessionId; }
      const choose = async (id: string, value: string) => (await race(conn!.call('session/set_config_option', { sessionId: session, configId: id, value }))).configOptions as Option[];
      let options: Option[] = s.configOptions ?? []; const has = (id: string) => options.find((x) => x.id === id);
      if (o.model && has('model')?.currentValue !== o.model) { if (!has('model')?.options.some((x) => x.value === o.model)) throw new Error(`This Google account cannot use ${o.model}. Choose another model in Settings.`); options = await choose('model', o.model) ?? options; }
      const effort = o.effort ? nearestEffort(o.effort, has('thought_level')?.options.map((x) => x.value) ?? []) : undefined; if (effort && has('thought_level')!.currentValue !== effort) await choose('thought_level', effort);
      await race(Promise.race([served.ready, new Promise<void>((_, no) => setTimeout(() => no(new Error('Gemini did not ask for its tools.')), 30_000).unref())]));
      o.onEvent({ kind: 'session', id: `${name}.${session}` });
      for (let text: string | undefined = o.prompt; text !== undefined && !stopped;) {
        told = 0; failed = ''; const r: any = await race(conn.call('session/prompt', { sessionId: session, prompt: [{ type: 'text', text }] })); spoken(); keep(r.usage, true); if (failed && !stopped) throw new Error(failed);
        if (r.stopReason === 'refusal') throw new Error('Gemini declined to go on with this.'); if (r.stopReason !== 'end_turn' && !stopped) throw new Error('Gemini stopped before it was finished.');
        text = queue.length ? hand() : undefined;
      }
    } catch (e: any) { error = signedOut(e) ? SIGNED_OUT_GEMINI : e?.message ?? String(e); }
    open = false; spoken();
    conn?.close(); served?.close(); await ours?.close(); await Promise.race([conn?.gone, new Promise((ok) => setTimeout(ok, 3000).unref())]);
    return { ok: !error && !stopped, stopped, error: stopped ? undefined : error, lost: !!o.resume && !stopped && GONE.test(error ?? ''), used, limit: error && !stopped && (USED_UP.test(error) || LIMIT.test(error)) ? { resets: null, only: side(o.model) } : undefined, undelivered: queue.splice(0) };
  })();
  return { used: () => used, push: (t) => { if (!open) return false; queue.push(t); return true; }, stop: () => { stopped = true; open = false; halt('stopped'); }, done };
};
