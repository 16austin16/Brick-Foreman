import { execFile, spawn } from 'node:child_process';
import { homedir } from 'node:os';

export type SignIn = 'checking' | 'in' | 'out' | 'signing-in' | 'unfinished' | 'missing' | 'installing';
export interface Program { exe: () => string | null; env: () => Record<string, string | undefined>; /** For its own window, when that needs another one. */ loginEnv?: () => Record<string, string | undefined>; status: string[]; login: string[]; isIn: (failed: boolean, out: string) => boolean; install?: (progress: (percent: number | null) => void) => Promise<void> }

/**
 * Signing in to Codex or Gemini is done entirely by their own programs, in a window of theirs and on OpenAI's or Google's page in the browser.
 * This app only starts it and asks "signed in, yes or no"; it never sees a password, code or token.
 */
export function programSignIn(p: Program, changed: (s: SignIn) => void) {
  let state: SignIn = 'checking', open = false, percent: number | null = null, error = '';
  const set = (s: SignIn) => { if (s !== state) { state = s; changed(s); } };
  const isIn = () => new Promise<boolean>((ok) => {
    const exe = p.exe(); if (!exe) return ok(false);
    const script = /\.cmd$/i.test(exe); // only the stand-ins used by the tests
    execFile(script ? `"${exe}"` : exe, p.status, { env: p.env() as NodeJS.ProcessEnv, windowsHide: true, timeout: 20_000, shell: script }, (e, out) => ok(p.isIn(!!e, String(out))));
  });
  const check = async () => { const yes = await isIn(); if (yes) set('in'); else if (!open) set(p.exe() ? 'out' : 'missing'); return yes; };
  const login = () => {
    set('signing-in');
    // Start-Process gives the program a real window of its own (starting it directly would tie it to this hidden process),
    // where it can show its link and ask for a code if the browser cannot report back.
    const cmd = `Start-Process -FilePath '${p.exe()!.replaceAll("'", "''")}' -ArgumentList ${p.login.map((x) => `'${x}'`).join(',')} -WindowStyle Normal -Wait`;
    const w = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], { env: (p.loginEnv ?? p.env)() as NodeJS.ProcessEnv, windowsHide: true, stdio: 'ignore', cwd: homedir() });
    const end = async () => { if (!open) return; open = false; set(await isIn() ? 'in' : 'unfinished'); };
    w.on('error', end); w.on('exit', end);
  };
  return {
    state: () => state, check, info: () => ({ state, percent, error }),
    start() {
      if (open) return;
      open = true; error = '';
      if (p.exe()) return login();
      if (!p.install) { open = false; return; }
      percent = 0; set('installing');
      p.install((n) => { if (n !== percent) { percent = n; changed(state); } }).then(login, (e) => { open = false; error = `The download did not work: ${e.message}.`; set('missing'); });
    },
  };
}
