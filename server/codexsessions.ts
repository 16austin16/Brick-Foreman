// Codex's own saved sessions, only read: which game folders they worked in, and the end of what was said. Never its sign-in or settings.
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { createZstdDecompress } from 'node:zlib';
import { MAX_SAID, TAIL, words, type Said } from './sessions.ts';

export const codexHome = () => process.env.CODEX_HOME || join(homedir(), '.codex');
const NEWEST = 1500, HEAD = 4_000_000, FILE = /^rollout-.*-([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.jsonl(\.zst)?$/;

/** Every session's file, newest first. They are in folders by year, month and day; old ones may be compressed. */
async function files(home: string) {
  const root = join(home, 'sessions'); if (!existsSync(root)) return [];
  return (await readdir(root, { recursive: true, withFileTypes: true })).flatMap((e) => { const id = e.isFile() && e.name.match(FILE)?.[1]; return id ? [{ id, name: e.name, path: join(e.parentPath, e.name) }] : []; }).sort((a, b) => a.name < b.name ? 1 : -1);
}
function open(path: string, start = 0): Readable {
  const raw = createReadStream(path, { start }); if (!path.endsWith('.zst')) return raw;
  const z = createZstdDecompress(); raw.on('error', (e) => z.destroy(e)); z.on('close', () => raw.destroy()); return raw.pipe(z);
}
/** What was really said in one line of a session. Instructions, surroundings and tool calls are lines of their own kind. */
function saidIn(line: string): Said | null {
  if (!line.includes('"response_item"') || !line.includes('"message"')) return null; let j: any; try { j = JSON.parse(line); } catch { return null; }
  const p = j.payload; if (j.type !== 'response_item' || p?.type !== 'message' || !['user', 'assistant'].includes(p.role) || p.phase === 'commentary' || !Array.isArray(p.content)) return null;
  const text = p.content.flatMap((c: any) => {
    if (typeof c?.text !== 'string' || !['input_text', 'output_text'].includes(c.type)) return []; let t: string = c.text;
    if (p.role === 'user') { if (/^\s*# AGENTS\.md instructions/.test(t)) return []; t = t.split(/^## My request for Codex:?\s*$/m).at(-1)!; } // editors put the open files in front
    return words(t) || [];
  }).join('\n\n');
  return text ? { role: p.role, text, at: Date.parse(j.timestamp) || 0 } : null;
}
/** The folder it worked in and the first thing asked. Stops reading as soon as both are known. */
async function start(path: string): Promise<{ cwd: string; first: string } | null> {
  let cwd = '', rest = '', read = 0; const s = open(path); s.setEncoding('utf8');
  try {
    for await (const c of s) {
      read += c.length; const lines = (rest + c).split('\n'); rest = lines.pop()!;
      for (const l of lines) {
        if (!cwd) { const j = JSON.parse(l), m = j.payload; if (j.type !== 'session_meta' || typeof m?.cwd !== 'string' || (typeof m.source === 'object' && m.source && !('custom' in m.source))) return null; cwd = m.cwd.replace(/^\\\\\?\\(?=[a-z]:)/i, ''); continue; } // not the ones Codex starts by itself
        const x = saidIn(l); if (x?.role === 'user') return { cwd, first: x.text };
      }
      if (read > HEAD) break;
    }
  } catch { /* half written or damaged */ } finally { s.destroy(); }
  return cwd ? { cwd, first: '' } : null;
}
export async function codexSessions(home = codexHome()) {
  const names = new Map<string, string>(), index = join(home, 'session_index.jsonl');
  if (existsSync(index)) for (const l of readFileSync(index, 'utf8').split('\n')) try { const j = JSON.parse(l); if (j.id && j.thread_name) names.set(j.id, String(j.thread_name)); } catch { /* the last line may be half written */ }
  const todo = (await files(home)).slice(0, NEWEST), out: { sessionId: string; customTitle?: string; summary: string; cwd: string; lastModified: number; from: 'codex' }[] = [];
  await Promise.all(Array.from({ length: 12 }, async () => { for (let f; (f = todo.shift());) { const x = await start(f.path); if (x) out.push({ sessionId: f.id, customTitle: names.get(f.id), summary: x.first.replace(/\s+/g, ' '), cwd: x.cwd, lastModified: (await stat(f.path).catch(() => null))?.mtimeMs ?? 0, from: 'codex' }); } }));
  return out;
}
/** The last things said in a session, or null when Codex has no session with this id. */
export async function codexSaid(id: string, home = codexHome()): Promise<Said[] | null> {
  const f = (await files(home)).find((x) => x.id === id); if (!f) return null;
  const from = f.path.endsWith('.zst') ? 0 : Math.max(0, (await stat(f.path)).size - TAIL), said: Said[] = [], s = open(f.path, from); s.setEncoding('utf8');
  const take = (l: string) => { const x = saidIn(l); if (x) { said.push(x); if (said.length > MAX_SAID) said.shift(); } }; let rest = '', cut = from > 0;
  for await (const c of s) { const lines = (rest + c).split('\n'); rest = lines.pop()!; if (cut && lines.length) { lines.shift(); cut = false; } lines.forEach(take); }
  if (!cut) take(rest); return said;
}
