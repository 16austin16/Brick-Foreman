// Claude Code keeps the instructions and tool descriptions a conversation began with, and sends those again until it is summarized, whatever a later run is
// started with. So a long conversation would never hear of what this app learned since. This finds what changed, and puts only that in front of the next message.
import { closeSync, existsSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { Db } from './db.ts';
import type { AppTool, RunOptions } from './runner.ts';
import { sessionsDir } from './sessions.ts';

export interface Told { lines: string[]; /** One line for each tool and each thing it can be given: [tool, text]. */ tools: [string, string][] }
const plain = (name: string) => name.replace(/^mcp__app__/, '');
/** What a tool can be given, as lines. Only names, kinds and explanations: limits are said by the tool itself when one is passed. */
function fields(s: any, at = ''): string[] {
  if (!s || typeof s !== 'object') return [];
  const list = Array.isArray(s.enum) ? s.enum : undefined, own = at && (s.description || list || s.type) ? [`${at} (${list ? list.map((x: unknown) => JSON.stringify(x)).join(' or ') : Array.isArray(s.type) ? s.type.join(' or ') : s.type ?? 'any'})${s.description ? `: ${s.description}` : ''}`] : [];
  return [...own, ...Object.entries(s.properties ?? {}).flatMap(([k, v]) => fields(v, at ? `${at}.${k}` : k)), ...fields(s.items, at && s.items?.properties ? `${at}[]` : ''), ...(s.anyOf ?? []).flatMap((x: any) => x?.properties ? fields(x, at) : [])];
}
const toolLines = (name: string, description: string, schema: unknown): [string, string][] => [[plain(name), description.trim()], ...fields(schema).map((x): [string, string] => [plain(name), x.trim()])];
const split = (system: string) => [...new Set(system.split('\n').map((x) => x.trim()).filter(Boolean))];
export const toldBy = (system: string, tools: AppTool[]): Told => ({ lines: split(system), tools: tools.flatMap((t) => toolLines(t.name, t.description, z.toJSONSchema(z.object(t.schema), { io: 'input', unrepresentable: 'any' }))) });

const SNAP = '"type":"prompt_snapshot"', PIECE = 8_000_000;
/** What a conversation goes by, from Claude Code's own file of it. These can be hundreds of megabytes, so it is read from the end, and only so far. */
export function keptIn(session: string, dir = sessionsDir(), most = 200_000_000): Told | null {
  if (!/^[\w-]{8,64}$/.test(session) || !existsSync(dir)) return null;
  const file = readdirSync(dir).map((d) => join(dir, d, `${session}.jsonl`)).filter((f) => existsSync(f)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0]; if (!file) return null;
  const fd = openSync(file, 'r'); try {
    const line = (at: number) => { // the whole line around a place in the file
      const read = (from: number, n: number) => { const b = Buffer.alloc(Math.min(n, Math.max(0, size - from))); readSync(fd, b, 0, b.length, from); return b; }; let a = at, e = at;
      for (;;) { const from = Math.max(0, a - 65536), b = read(from, a - from), i = b.lastIndexOf(10); if (i >= 0) { a = from + i + 1; break; } a = from; if (!a) break; }
      for (;;) { const b = read(e, 262144), i = b.indexOf(10); if (i >= 0) { e += i; break; } e += b.length; if (e >= size) break; }
      return read(a, e - a).toString('utf8'); };
    const size = statSync(file).size; let end = size, system: string | null = null;
    while (end > 0 && size - end < most) {
      const from = Math.max(0, end - PIECE), b = Buffer.alloc(Math.min(size, end + SNAP.length) - from); readSync(fd, b, 0, b.length, from);
      for (let i = b.lastIndexOf(SNAP); i >= 0; i = i ? b.lastIndexOf(SNAP, i - 1) : -1) {
        let a: any; try { const j = JSON.parse(line(from + i)); a = j.isSidechain ? null : j.attachment; } catch { continue; } if (a?.type !== 'prompt_snapshot' || !Array.isArray(a.systemPrompt)) continue;
        system ??= a.systemPrompt.join('\n'); if (Array.isArray(a.tools)) return { lines: split(system!), tools: a.tools.flatMap((t: any) => toolLines(String(t.name), String(t.description ?? ''), t.schema?.input_schema)) };
      }
      end = from;
    }
    return system === null ? null : { lines: split(system), tools: [] };
  } finally { closeSync(fd); }
}

const like = (x: string) => x.slice(0, 24).toLowerCase(), short = (x: string) => x.length > 220 ? `${x.slice(0, 200).trimEnd()} …` : x;
/** What to say about the difference, or nothing. A new tool is left out, because Claude Code announces those itself. */
export function news(before: Told, now: Told): string {
  const had = new Set(before.lines), has = new Set(now.lines), fresh = now.lines.filter((x) => !had.has(x)), starts = new Set(fresh.map(like)), gone = before.lines.filter((x) => !has.has(x) && !starts.has(like(x)));
  const names = new Set(before.tools.map(([n]) => n)), old = new Set(before.tools.map((x) => x.join('\n'))), tools = now.tools.filter((x) => names.has(x[0]) && !old.has(x.join('\n')));
  if (!fresh.length && !gone.length && !tools.length) return '';
  return `[App] The app was updated or its settings changed since this conversation got its instructions. This counts from now on. It is for you: do not report it to the owner, and use it where it helps with what follows.
${fresh.length ? `\nNew, or in place of a line that began the same:\n${fresh.join('\n')}\n` : ''}${gone.length ? `\nNo longer counts:\n${gone.map(short).join('\n')}\n` : ''}${tools.length ? `\nTools you have, which can do more or are described differently now. Use these even if your own description of the tool does not have them:\n${tools.map(([n, x]) => `- ${n}: ${x}`).join('\n')}\n` : ''}`;
}

const KEEP = 60 * 86_400_000;
/** Remembers what each conversation was told, and adds what is new to the first message of a run that goes on with one. */
export function telling(db: Db, kept: (session: string) => Told | null = keptIn) {
  const save = (session: string, t: Told) => { db.run('INSERT INTO told(session, said, at) VALUES(?,?,?) ON CONFLICT(session) DO UPDATE SET said=excluded.said, at=excluded.at', session, JSON.stringify(t), Date.now()); db.run('DELETE FROM told WHERE at<?', Date.now() - KEEP); };
  return (o: RunOptions): RunOptions => {
    const now = toldBy(o.system, o.tools); let more = '';
    if (o.resume) try { const row = db.get<{ said: string }>('SELECT said FROM told WHERE session=?', o.resume), before = row ? JSON.parse(row.said) as Told : kept(o.resume); if (before) more = news(before, now); } catch { /* it goes on as before */ }
    return { ...o, prompt: more ? `${more}\n${o.prompt}` : o.prompt, onEvent: (e) => { if (e.kind === 'session') save(e.id, now); o.onEvent(e); } };
  };
}
