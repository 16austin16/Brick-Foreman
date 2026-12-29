// How the agents reach Claude: through the Claude Code the owner installed and signed in to, or with the owner's API key.
import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import type { Db } from './db.ts';
import { cleanEnv } from './runner.ts';

export type ClaudeMode = 'plan' | 'key';
export type ClaudeState = 'checking' | 'in' | 'missing' | 'old' | 'out' | 'no-key' | 'bad-key';
export interface ClaudeInfo { state: ClaudeState; mode: ClaudeMode; version: string; payPerUse: boolean; hasKey: boolean; percent: null; error: string }
/** The oldest Claude Code this app was tried with. */
export const MIN_VERSION = '2.1.314';
export const older = (a: string, b: string) => { const [x, y] = [a, b].map((v) => v.split('.').map(Number)); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i]; return false; };

/** The owner's own Claude Code. Looked for each time, so installing it is noticed without restarting the app. */
export function findClaude(): string | null {
  const own = process.env.GAME_MAKER_CLAUDE; if (own) return existsSync(own) ? own : null;
  const { APPDATA = '', LOCALAPPDATA = '', PATH, Path } = process.env;
  return [join(homedir(), '.local', 'bin'), ...(PATH ?? Path ?? '').split(delimiter).filter(Boolean), join(LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links'), join(APPDATA, 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin')]
    .map((d) => join(d, 'claude.exe')).find((f) => existsSync(f)) ?? null;
}
/** The unmodified Claude Code that comes with Anthropic's agent kit. Only used with an API key, so that nothing has to be installed for it. */
const packed = () => createRequire(import.meta.url).resolve('@anthropic-ai/claude-agent-sdk-win32-x64/claude.exe');

/** Asks Anthropic whether a key works. Listing the models costs nothing. (GAME_MAKER_KEY_CHECK: a stand-in, for test/key-smoke.mjs.) */
export async function tryKey(key: string, ask: typeof fetch = fetch): Promise<'ok' | 'bad' | 'unknown'> {
  try {
    const r = await ask(`${process.env.GAME_MAKER_KEY_CHECK ?? 'https://api.anthropic.com'}/v1/models?limit=1`, { headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' }, signal: AbortSignal.timeout(15_000) });
    return r.ok ? 'ok' : r.status === 401 || r.status === 403 ? 'bad' : 'unknown';
  } catch { return 'unknown'; }
}

export function claudeAccount(d: { db: Db; dataDir: string; changed: (s: ClaudeState) => void; find?: () => string | null; ask?: typeof fetch }) {
  const find = d.find ?? findClaude, saved = d.db.get<{ value: string }>(`SELECT value FROM settings WHERE key='claude'`);
  let mode: ClaudeMode = saved?.value === 'key' ? 'key' : 'plan', state: ClaudeState = 'checking', key = '', keyBad = false, version = '', payPerUse = false, last = '', round = 0;
  const versions = new Map<string, string>();
  const info = (): ClaudeInfo => ({ state, mode, version, payPerUse: mode === 'key' || payPerUse, hasKey: !!key, percent: null, error: '' });
  const tell = () => { const now = JSON.stringify(info()); if (now !== last) { last = now; d.changed(state); } };
  const ask = (exe: string, args: string[]) => new Promise<string>((ok) => {
    const script = /\.cmd$/i.test(exe); // only the stand-ins used by the tests
    execFile(script ? `"${exe}"` : exe, args, { env: cleanEnv() as NodeJS.ProcessEnv, windowsHide: true, timeout: 20_000, shell: script }, (_e, out) => ok(String(out)));
  });
  async function look(): Promise<ClaudeState> {
    if (mode === 'key') return !key ? 'no-key' : keyBad ? 'bad-key' : 'in';
    const exe = find(); if (!exe) { version = ''; return 'missing'; }
    const id = `${exe}:${statSync(exe, { throwIfNoEntry: false })?.mtimeMs}`;
    if (!versions.get(id)) versions.set(id, (await ask(exe, ['--version'])).match(/\d+\.\d+\.\d+/)?.[0] ?? '');
    version = versions.get(id)!; if (!version || older(version, MIN_VERSION)) return 'old';
    try { const s = JSON.parse(await ask(exe, ['auth', 'status', '--json'])); payPerUse = !!s.authMethod && s.authMethod !== 'claude.ai'; return s.loggedIn === true ? 'in' : 'out'; } catch { return 'out'; }
  }
  let newest: Promise<boolean>;
  function check(): Promise<boolean> {
    const mine = ++round;
    return newest = (async () => {
      const found = await look(); if (mine !== round) return newest; // a newer check, or a change of choice, knows better
      state = found; tell(); return state === 'in';
    })();
  }
  const set = async (m: ClaudeMode) => { mode = m; state = 'checking'; d.db.run(`INSERT INTO settings(key, value) VALUES('claude', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, m); await check(); };
  // Installing, updating and signing in happen outside this app, so keep looking until it worked.
  let looking = false; const watch = setInterval(() => { if (looking || mode !== 'plan' || !['missing', 'old', 'out'].includes(state)) return; looking = true; void check().finally(() => { looking = false; }); }, 4000); watch.unref();
  return {
    info, check, set, stop: () => clearInterval(watch),
    /** What the agents run on. The key only ever goes to Claude Code itself. */
    program: () => mode === 'key' ? { exe: packed(), env: { ...cleanEnv(), ANTHROPIC_API_KEY: key } } : { exe: find(), env: cleanEnv() },
    /** The key saved on this PC, handed over by the desktop app when it starts. */
    async restore(k: string) { key = k; await check(); if (k && mode === 'key' && await tryKey(k, d.ask) === 'bad' && key === k) { keyBad = true; await check(); } },
    /** Checks a new key and starts using it. The desktop app keeps it only when this gives no error. */
    async use(k: string): Promise<string> {
      k = k.trim(); if (!/^sk-ant-[\w-]{10,300}$/.test(k)) return 'That is not a Claude API key. They start with sk-ant-.';
      const r = await tryKey(k, d.ask); if (r === 'bad') return 'Anthropic does not accept this key. Copy it again, or make a new one.'; if (r === 'unknown') return 'Could not reach Anthropic to check the key. Try again in a moment.';
      key = k; keyBad = false; await set('key'); return '';
    },
    async forget() { key = ''; keyBad = false; await set('plan'); },
    /** An agent was refused: with a key, that means the key. */
    async refused() { if (mode === 'key' && key && await tryKey(key, d.ask) === 'bad') keyBad = true; await check(); },
    /** Opens the owner's Claude Code in a window of its own. Signing in is between them and it. */
    open() {
      const exe = find(); if (!exe) return; const cwd = join(d.dataDir, 'claude-code'); mkdirSync(cwd, { recursive: true });
      const q = (s: string) => `'${s.replaceAll("'", "''")}'`;
      spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Start-Process -FilePath ${q(exe)} -WorkingDirectory ${q(cwd)} -WindowStyle Normal`], { env: cleanEnv() as NodeJS.ProcessEnv, windowsHide: true, stdio: 'ignore' }).on('error', () => {});
    },
  };
}
