// An AI model that runs on this PC, for agents that write code. The owner has llama.cpp and a model in a folder; the app starts it when an agent needs it
// and ends it soon after, because it fills the graphics card. Claude Code does the agent's work as always, with its own folder and no account, and asks this model.
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import { createServer as plain } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { claudeRunner, cleanEnv, GONE, OUT_OF_STEPS, type Runner, type RunHandle, type RunOptions, type RunResult } from './runner.ts';
import type { LocalSet } from './settings.ts';

export interface LocalModel { /** Its file, from the chosen folder on. */ id: string; name: string; /** The file beside it that lets it see pictures, from the same folder on. */ eyes?: string }
export interface LocalInfo { state: 'off' | 'missing' | 'asleep' | 'starting' | 'ready' | 'failed'; /** What is missing or went wrong, in words. */ problem: string; models: LocalModel[]; /** How many agents work with it now. */ busy: number; /** The file for pictures is there but did not load. */ blind?: boolean }
const PROGRAM = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server', CONTEXT = [131_072, 65_536];
/** Only a part of these works on each word (A3B: 3 of 35 billion), so they are quick although most of it does not fit the graphics card. They come first. */ const SPARSE = /\bA\d+(\.\d+)?B\b/i;
export const NO_EYES = '(A picture was here. You cannot see pictures, so work with what the tools tell you in words.)';

/** Qwen4-35B-A3B-UD-Q4_K_M-00001-of-00002.gguf: Qwen4 35B A3B */
export const modelName = (file: string) => file.split(/[\\/]/).pop()!.replace(/\.gguf$/i, '').replace(/-0*1-of-\d+$/, '').replace(/[-_.](?:UD[-_])?(?:I?Q\d\w*|BF16|F16|F32)$/i, '').replace(/[-_]+/g, ' ').trim();
/** The program and the models in a folder and two levels below it. Helpers of other models, such as the ones that guess ahead, are no models of their own. */
export function lookIn(folder: string): { program: string | null; models: LocalModel[] } {
  const files: string[] = []; const walk = (d: string, deep: number) => { let list; try { list = readdirSync(d, { withFileTypes: true }); } catch { return; } for (const e of list) { const f = d ? join(d, e.name) : e.name; if (e.isDirectory()) { if (deep && !/^(\.|node_modules$)/.test(e.name)) walk(f, deep - 1); } else if (e.isFile() && (e.name.toLowerCase() === PROGRAM || /\.gguf$/i.test(e.name))) files.push(f); } };
  if (folder) walk(folder, 2);
  const models = files.filter((f) => /\.gguf$/i.test(f) && !/(^|[\\/])(mmproj|dflash|mtp|draft|eagle)|-draft/i.test(f.slice(folder.length)) && !/-0*(?:[2-9]|[1-9]\d+)-of-\d+\.gguf$/i.test(f)).map((f) => ({ id: f.slice(resolve(folder).length).replace(/^[\\/]+/, ''), name: modelName(f) }) as LocalModel);
  // mmproj-Qwen4-35B-A3B-BF16.gguf says whose it is. One that is only called mmproj-BF16.gguf belongs to the model it lies beside, when that is the only one there.
  const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, ''), at = (f: string) => dirname(f);
  for (const f of files.filter((x) => /(^|[\\/])mmproj[^\\/]*\.gguf$/i.test(x)).sort((a, b) => a.length - b.length)) { const id = f.slice(resolve(folder).length).replace(/^[\\/]+/, ''), of = plain(modelName(f).replace(/^mmproj/i, '').replace(/\b(?:BF16|F16|F32|Q\d\w*)$/i, '')), beside = models.filter((m) => at(m.id) === at(id)); for (const m of models) if (!m.eyes && (of ? plain(m.name) === of : beside.length === 1 && beside[0] === m)) m.eyes = id; }
  return { program: files.find((f) => f.toLowerCase().endsWith(PROGRAM)) ?? null, models: models.sort((a, b) => Number(SPARSE.test(b.name)) - Number(SPARSE.test(a.name)) || a.name.localeCompare(b.name)) };
}
/** What the makers of a model say it should be set to. */
const LIKES: [RegExp, string[]][] = [[/qwen/i, ['--temp', '1.0', '--top-p', '0.95', '--top-k', '20', '--min-p', '0']]];
/** `can`: the program's own help, because older versions stop at a word they do not know. */
export function startWith(model: string, port: number, context: number, count: number, can: string, /** The file that lets it see pictures. */ eyes = ''): string[] {
  const has = (x: string) => new RegExp(`(^|[\\s,])${x}(?![\\w-])`, 'm').test(can);
  return ['-m', model, '--host', '127.0.0.1', '--port', String(port), '-a', 'local', '-c', String(context), '-np', String(count), ...(count > 1 && has('--kv-unified') ? ['--kv-unified'] : []), ...(has('--no-webui') ? ['--no-webui'] : []), ...(has('--moe-cache-fit') ? ['--moe-cache-fit'] : []), '-ub', '2048', '-b', '2048', ...(eyes && has('--mmproj') ? ['--mmproj', eyes, /* On the processor: a picture takes 29 seconds instead of 15, but code is written 10% faster, because the card keeps its room for the model. */ ...(has('--no-mmproj-offload') ? ['--no-mmproj-offload'] : [])] : []), ...LIKES.find(([n]) => n.test(model.split(/[\\/]/).pop()!))?.[1] ?? []];
}
/** The model only reads words, and its program refuses a request with a picture in it, so those become a sentence. */
export function onlyWords(v: any): any {
  if (Array.isArray(v)) return v.map(onlyWords); if (!v || typeof v !== 'object') return v;
  if ((v.type === 'image' || v.type === 'document') && v.source && typeof v.source === 'object') return { type: 'text', text: NO_EYES, ...(v.cache_control ? { cache_control: v.cache_control } : {}) };
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'input' || k === 'input_schema' ? x : onlyWords(x)]));
}
const free = () => new Promise<number>((ok, no) => { const s = plain(); s.once('error', no); s.listen(0, '127.0.0.1', () => { const { port } = s.address() as { port: number }; s.close(() => ok(port)); }); });
const alive = (port: number) => fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(3000) }).then((r) => r.ok, () => false);

export interface LocalDeps { dataDir: string; get: () => LocalSet; /** The Claude Code that does the agent's work. */ claude: () => string | null; changed: () => void; /** For tests. */ as?: string[]; rest?: number; wait?: number; runner?: typeof claudeRunner }
export function localAi(d: LocalDeps) {
  const home = join(d.dataDir, 'local'), note = join(home, 'running.json'), secret = randomBytes(24).toString('hex'), REST = d.rest ?? 180_000, WAIT = d.wait ?? 300_000;
  let now: { p: ChildProcess; port: number; context: number; of: string; sees: boolean } | null = null, /** The file for pictures that this model did not start with. */ blinded = '', coming: Promise<void> | null = null, problem = '', busy = 0, ended = false, sleep: NodeJS.Timeout | undefined, door: Server | null = null, doorPort = 0, seen: { folder: string; at: number; found: ReturnType<typeof lookIn> } | null = null;
  const found = (fresh = false) => { const { folder } = d.get(); if (fresh || seen?.folder !== folder || Date.now() - seen.at > 30_000) seen = { folder, at: Date.now(), found: lookIn(folder) }; return seen.found; };
  const wanted = () => { const s = d.get(), f = found(), m = f.models.find((x) => x.id === s.model) ?? f.models[0]; return { s, program: f.program, model: m ?? null, of: JSON.stringify([s.folder, m?.id, s.count]) }; };
  const missing = () => { const { s, program, model } = wanted(); return !s.folder ? 'Choose the folder with llama.cpp and a model first.' : !existsSync(s.folder) ? 'That folder is not there any more.' : !program ? `There is no ${PROGRAM} in that folder. It comes with llama.cpp.` : !model ? 'There is no model (.gguf) in that folder.' : ''; };
  // Left running when the app was cut off: it would keep the graphics card full. Only ended when that number still belongs to this program.
  try { const old = JSON.parse(readFileSync(note, 'utf8')) as { pid: number }; if (Number.isInteger(old.pid) && process.platform === 'win32' && execFileSync('tasklist', ['/FI', `PID eq ${old.pid}`, '/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true }).toLowerCase().includes(`"${PROGRAM}"`)) process.kill(old.pid); } catch { /* there is none */ } rmSync(note, { force: true });

  function end() { clearTimeout(sleep); const was = now; now = null; if (was) { was.p.kill(); rmSync(note, { force: true }); d.changed(); } }
  async function open(): Promise<void> { // between Claude Code and the model, because pictures have to be taken out
    if (door) return; door = createServer((q, r) => {
      const no = (code: number, message: string) => { r.writeHead(code, { 'Content-Type': 'application/json' }); r.end(JSON.stringify({ type: 'error', error: { type: 'api_error', message } })); }, path = (q.url ?? '').split('?')[0];
      if (q.headers.authorization !== `Bearer ${secret}` || q.headers.origin) return no(403, 'Not allowed'); if (q.method !== 'POST' || !/^\/v1\/messages(\/count_tokens)?$/.test(path)) return no(404, 'Not found'); if (!now) return no(503, 'The model is not running');
      const parts: Buffer[] = []; q.on('data', (c) => parts.push(c)); q.on('error', () => {}); q.on('end', () => {
        let text; try { const said = JSON.parse(Buffer.concat(parts).toString('utf8')); text = JSON.stringify(now?.sees ? said : onlyWords(said)); } catch { return no(400, 'This could not be read'); } if (!now) return no(503, 'The model is not running');
        const up = request({ host: '127.0.0.1', port: now.port, path, method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(text), Authorization: `Bearer ${secret}` } }, (a) => { r.writeHead(a.statusCode ?? 502, { 'Content-Type': a.headers['content-type'] ?? 'application/json' }); a.pipe(r); a.on('error', () => r.destroy()); });
        up.on('error', () => { if (r.headersSent) r.destroy(); else no(502, 'The model stopped answering'); }); r.on('close', () => up.destroy()); up.end(text); // an agent that stops must not leave it writing
      });
    }); door.requestTimeout = 0; await new Promise<void>((ok, no) => { door!.once('error', no); door!.listen(0, '127.0.0.1', ok); }); doorPort = (door.address() as { port: number }).port; door.unref();
  }
  async function start(context: number, eyes: string): Promise<string | null> {
    const { s, program, model, of } = wanted(), port = await free(); let can = ''; const [exe, ...before] = d.as ?? [program!]; try { can = execFileSync(exe, [...before, '--help'], { encoding: 'utf8', windowsHide: true, timeout: 30_000, maxBuffer: 1e7, stdio: ['ignore', 'pipe', 'ignore'] }); } catch (e: any) { can = String(e.stdout ?? ''); } if (ended) return 'The app is closing';
    const p = spawn(exe, [...before, ...startWith(join(s.folder, model!.id), port, context, s.count, can, eyes && join(s.folder, eyes))], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], env: { ...cleanEnv(), LLAMA_API_KEY: secret, ANTHROPIC_API_KEY: undefined } }); let last = '', gone = false; p.stderr!.on('data', (c) => { last = (last + c).slice(-6000); });
    const over = new Promise<void>((ok) => { const x = () => { gone = true; ok(); if (now?.p === p) { now = null; rmSync(note, { force: true }); problem = 'The model ended by itself.'; d.changed(); } }; p.once('exit', x); p.once('error', (e) => { last += `\nerror: ${e.message}`; x(); }); });
    if (p.pid) { mkdirSync(home, { recursive: true }); writeFileSync(note, JSON.stringify({ pid: p.pid })); }
    for (const t0 = Date.now(); !gone && !ended && Date.now() - t0 < WAIT;) { if (await alive(port)) { now = { p, port, context, of, sees: !!eyes && /--mmproj(?![\w-])/.test(can) }; return null; } await Promise.race([over, new Promise((r) => setTimeout(r, 400))]); }
    const slow = !gone; p.kill(); rmSync(note, { force: true }); if (ended) return 'The app is closing'; if (slow) return 'The model took longer than five minutes to start.';
    const why = last.split('\n').filter((l) => /error|fail|unable|not enough|out of memory/i.test(l)).slice(-2).map((l) => l.replace(/^[\d.\s]*[EWI]\s+/, '').trim()).join(' ').slice(0, 300); return `The model did not start.${why ? ` It said: ${why}` : ''}`;
  }
  async function ready() {
    const lack = missing(); if (lack) throw new Error(lack); if (now && now.of !== wanted().of && busy <= 1) end(); if (now) return;
    coming ??= (async () => { problem = ''; d.changed(); await open(); let bad: string | null = null; const eyes = wanted().model?.eyes ?? ''; for (const c of CONTEXT) { bad = await start(c, eyes === blinded ? '' : eyes); if (!bad || ended) break; } if (bad && eyes && eyes !== blinded && !ended) for (const c of CONTEXT) { bad = await start(c, ''); if (!bad) blinded = eyes; if (!bad || ended) break; } if (bad) throw new Error(bad); })().catch((e) => { problem = e.message; throw e; }).finally(() => { coming = null; d.changed(); });
    return coming;
  }
  const env = () => ({ ...cleanEnv(), ANTHROPIC_API_KEY: undefined, ANTHROPIC_BASE_URL: `http://127.0.0.1:${doorPort}`, ANTHROPIC_AUTH_TOKEN: secret, CLAUDE_CONFIG_DIR: join(home, 'claude'), CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', CLAUDE_CODE_ATTRIBUTION_HEADER: '0', API_TIMEOUT_MS: '3000000', ANTHROPIC_DEFAULT_HAIKU_MODEL: 'local', ANTHROPIC_DEFAULT_SONNET_MODEL: 'local', ANTHROPIC_DEFAULT_OPUS_MODEL: 'local' });

  const runner: Runner = (o: RunOptions) => {
    let inner: RunHandle | null = null, stopped = false, give = () => {}; const box: string[] = [], halt = new Promise<void>((ok) => { give = ok; });
    const done = (async (): Promise<RunResult> => {
      const fail = (error: string, local: 'down' | 'task'): RunResult => ({ ok: false, stopped: false, error, limit: { resets: null, local }, undelivered: box.splice(0) }); busy++; clearTimeout(sleep); d.changed();
      try {
        try { await Promise.race([ready(), halt]); } catch (e: any) { return stopped ? { ok: false, stopped, undelivered: box.splice(0) } : fail(e.message, 'down'); } if (stopped) return { ok: false, stopped, undelivered: box.splice(0) };
        inner = (d.runner ?? claudeRunner)(() => ({ exe: d.claude(), env: env() }))({ ...o, key: undefined, budget: undefined, model: 'local', effort: '', window: Math.min(o.window ?? Infinity, Math.round(now!.context / d.get().count * .76)) }); for (const t of box.splice(0)) inner.push(t);
        const r = await inner.done, used = r.used && { ...r.used, cost: 0 }; // the price Claude Code gives is that of a model it does not know
        if (!r.error || r.stopped || r.error === OUT_OF_STEPS || GONE.test(r.error)) return { ...r, used, limit: undefined };
        return { ...r, used, limit: { resets: null, local: now ? 'task' : 'down' } };
      } finally { busy--; if (!busy) { clearTimeout(sleep); sleep = setTimeout(end, d.get().on ? REST : 0); sleep.unref(); } d.changed(); }
    })();
    return { push: (t) => inner ? inner.push(t) : !stopped && !!box.push(t), stop: () => { stopped = true; give(); inner?.stop(); }, done };
  };
  return {
    runner, name: () => wanted().model?.name ?? 'the model',
    /** Whether it gets to see pictures. */ sees: () => { const e = wanted().model?.eyes; return now ? now.sees : !!e && e !== blinded; },
    /** It can be given work now. */ can: () => !ended && d.get().on && !missing() && !!d.claude(),
    info: (fresh = false): LocalInfo => { const f = found(fresh), lack = missing() || (d.claude() ? '' : 'Claude Code has to be on this PC for this, because it does the work with the model. No Claude plan is used.'); return { state: !d.get().on ? 'off' : lack ? 'missing' : coming ? 'starting' : now ? 'ready' : problem ? 'failed' : 'asleep', problem: lack || problem, models: f.models, busy, blind: !!blinded }; },
    /** Starts it once, to see that it works on this PC. */
    async test() { clearTimeout(sleep); busy++; try { const t0 = Date.now(); await ready(); const took = Math.round((Date.now() - t0) / 1000), t1 = Date.now(), r = await fetch(`http://127.0.0.1:${now!.port}/v1/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secret}` }, body: JSON.stringify({ messages: [{ role: 'user', content: 'Write a Luau function that counts the parts in a model, with a short comment on every line.' }], max_tokens: 300 }), signal: AbortSignal.timeout(120_000) }).then((x) => x.json() as any); if (!r.choices) throw new Error(`The model did not answer.${typeof r.error?.message === 'string' ? ` It said: ${r.error.message.slice(0, 200)}` : ''}`); return { took, speed: Math.round(r.timings?.predicted_per_second ?? (r.usage?.completion_tokens ?? 0) / ((Date.now() - t1) / 1000)) }; } finally { busy--; if (!busy) { sleep = setTimeout(end, REST); sleep.unref(); } d.changed(); } },
    /** The owner changed something: what runs for nobody ends, so the next start uses it. */
    set() { problem = ''; blinded = ''; seen = null; if (now && !busy) end(); d.changed(); },
    stop() { ended = true; end(); door?.close(); door?.closeAllConnections(); },
  };
}
