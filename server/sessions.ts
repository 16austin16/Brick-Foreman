// Claude Code's own saved sessions, only read: which game folders they worked in, and the end of what was said.
import { closeSync, existsSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export interface Said { role: 'user' | 'assistant'; text: string; at: number }
export interface SessionInfo { /** Whose session it is. */ from: 'claude' | 'codex'; id: string; title: string; folder: string; used: number }
export const MAX_SAID = 30, TAIL = 12_000_000; const MAX_TEXT = 4000;
export const sessionsDir = () => join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'projects');

const SECRET = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)|\b(?:sk-[\w-]{16,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|xox[abprs]-[\w-]{10,}|AKIA[0-9A-Z]{16})\b/g;
/** What a person or an agent wrote, without what programs put in between. */
export function words(text: string) {
  const t = text.replace(/<(system-reminder|pasted_content|local-command-[\w-]+|command-[\w-]+|task-notification)\b[^>]*>[\s\S]*?<\/\1>/g, '').trim();
  return /^(<|Caveat:|\[Request interrupted|This session is being continued)/.test(t) ? '' : t.replace(SECRET, '[removed: looked like a key]').slice(0, MAX_TEXT);
}
/** The last things said in a session. Sessions can be gigabytes, so only the end of the file is read. */
export function lastSaid(id: string, dir = sessionsDir()): Said[] {
  if (!/^[\w-]{8,64}$/.test(id) || !existsSync(dir)) return [];
  const file = readdirSync(dir).map((d) => join(dir, d, `${id}.jsonl`)).find((f) => existsSync(f)); if (!file) return [];
  const size = statSync(file).size, n = Math.min(size, TAIL), b = Buffer.alloc(n), fd = openSync(file, 'r'); try { readSync(fd, b, 0, n, size - n); } finally { closeSync(fd); }
  const lines = b.toString('utf8').split('\n'); if (n < size) lines.shift(); const said: Said[] = [];
  for (const l of lines) {
    if (!/"type":"(user|assistant)"/.test(l)) continue; let j: any; try { j = JSON.parse(l); } catch { continue; }
    if (j.isSidechain || j.isMeta || j.isCompactSummary || j.toolUseResult || !['user', 'assistant'].includes(j.type)) continue; const c = j.message?.content;
    const text = words(typeof c === 'string' ? c : Array.isArray(c) ? c.filter((x: any) => x?.type === 'text' && typeof x.text === 'string').map((x: any) => x.text).join('\n\n') : ''); if (text) said.push({ role: j.type, text, at: Date.parse(j.timestamp) || 0 });
  }
  return said.slice(-MAX_SAID);
}
