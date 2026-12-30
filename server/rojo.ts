import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const OLDEST = [7, 7]; // importing a place came with it
/** What the app says when something needs Rojo and it is not there. */
export const NO_ROJO = 'Rojo, which builds games, is not set up yet. The app downloads it by itself; the top of the window shows how far it is.';
/** The version of a Rojo program, when it runs and is new enough. */
export function rojoVersion(exe: string): string | null {
  try {
    const v = /\d+\.\d+\.\d+/.exec(execFileSync(exe, ['--version'], { cwd: homedir(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, timeout: 20_000 }))?.[0]; if (!v) return null;
    const [a, b] = v.split('.').map(Number); return a > OLDEST[0] || (a === OLDEST[0] && b >= OLDEST[1]) ? v : null;
  } catch { return null; }
}
/** The Rojo the owner installed. Rokit's launcher on the PATH only works in folders that have a rokit.toml, so look behind it first. */
export function findRojo(): string | undefined {
  if (process.env.GAME_MAKER_ROJO === 'none') return undefined; // for tests: a PC without it
  const store = join(homedir(), '.rokit', 'tool-storage', 'rojo-rbx', 'rojo');
  if (existsSync(store)) {
    for (const v of readdirSync(store).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))) { const p = join(store, v, 'rojo.exe'); if (existsSync(p) && rojoVersion(p)) return p; }
  }
  try { return execFileSync('where.exe', ['rojo'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split(/\r?\n/).filter(Boolean).find(rojoVersion); } catch { return undefined; }
}
