import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** The Rojo program itself. Rokit's launcher on the PATH only works in folders that have a rokit.toml, so look behind it first. */
export function findRojo(): string | undefined {
  const store = join(homedir(), '.rokit', 'tool-storage', 'rojo-rbx', 'rojo');
  if (existsSync(store)) {
    for (const v of readdirSync(store).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))) { const p = join(store, v, 'rojo.exe'); if (existsSync(p)) return p; }
  }
  try {
    const p = execFileSync('where.exe', ['rojo'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split(/\r?\n/)[0];
    execFileSync(p, ['--version'], { cwd: homedir(), stdio: 'ignore', windowsHide: true });
    return p;
  } catch { return undefined; }
}
