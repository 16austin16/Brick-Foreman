// The text players get when the servers restart. Roblox hands it to the game, and a script in the game has to show it.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const NOTE = 200;
/** As it is sent: one line, or nothing. */
export function restartNote(v: unknown): string {
  if (v === undefined || v === null) return ''; if (typeof v !== 'string') throw new Error('The message has to be text');
  const t = v.replace(/\s+/g, ' ').trim(); if (t.length > NOTE) throw new Error(`The message can have up to ${NOTE} characters`);
  if (Buffer.byteLength(JSON.stringify({ message: t })) > 500) throw new Error('This message is too long for Roblox, because of its special characters. Make it shorter.'); return t;
}
/** Does one of the game's scripts listen for a restart? */
export function hearsRestarts(dir: string): boolean {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.') || e.name === 'node_modules') continue; const at = join(dir, e.name);
    if (e.isDirectory() ? hearsRestarts(at) : /\.luau?$/i.test(e.name) && /\bServerRestartScheduled\b/.test(readFileSync(at, 'utf8'))) return true;
  }
  return false;
}
