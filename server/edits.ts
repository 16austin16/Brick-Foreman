// Scripts the owner changed in Studio, on their way back into the game's files.
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { git } from './git.ts';

/** path: where it is in the place, with the kind of everything on the way. base: the fingerprint of what the app last put there, or nothing. */
export interface Edit { path: string; base: string; source: string }
/** take: only the owner changed it. merge: the app's version changed too, somewhere else in the file. choose: nobody but the owner can say which one is right. */
export interface Offer { id: string; name: string; file: string; how: 'take' | 'merge' | 'choose' | 'cannot'; why: string; diff: string; /** What the owner looked at. */ seen: string }
interface Worked extends Offer { text: string }

const flat = (s: string) => s.replace(/\r\n?/g, '\n'), MB = 1048576;
/** The same as the plugin's: tells whether two scripts are the same without sending them. */
export function fingerprint(s: string) { const b = Buffer.from(flat(s)); let h = 5381; for (const x of b) h = (h * 33 + x) % 4294967296; return `${b.length}:${h}`; }
export const plainName = (path: string) => path.replace(/:\w+/g, '');

/** Which file each script comes from, as Rojo itself says. Two things with one name in the same place cannot be told apart, so they have none. */
export async function filesOf(rojo: string, dir: string): Promise<Map<string, string | null>> {
  const said = await new Promise<string>((ok, no) => execFile(rojo, ['sourcemap', join(dir, 'default.project.json')], { cwd: dir, windowsHide: true, timeout: 60_000, maxBuffer: 64 * MB }, (e, so, se) => e ? no(new Error(`The game does not build: ${(se || so || e.message).trim()}`)) : ok(so)));
  interface Node { name: string; className: string; filePaths?: string[]; children?: Node[] } const out = new Map<string, string | null>();
  const walk = (list: Node[], path: string) => { for (const n of list) {
    const here = path ? `${path}.${n.name}:${n.className}` : n.className, file = n.filePaths?.find((f) => /\.luau?$/i.test(f)) ?? n.filePaths?.[0]; if (file) out.set(here, out.has(here) ? null : file.replaceAll('\\', '/')); walk(n.children ?? [], here);
  } };
  walk((JSON.parse(said) as Node).children ?? [], ''); return out;
}
/** What a file was when it had this fingerprint, from the history of the game. */
async function earlierText(dir: string, file: string, print: string): Promise<string | null> {
  if (!print) return null; const raw = await git(dir, 'log', '--format=', '--raw', '--no-abbrev', '--no-renames', '-n', '200', '--', file).catch(() => '');
  for (const blob of new Set([...raw.matchAll(/^:\d+ \d+ [0-9a-f]+ ([0-9a-f]{40,64}) /gm)].map((m) => m[1]))) { if (/^0+$/.test(blob)) continue; const t = await git(dir, 'cat-file', 'blob', blob).catch(() => ''); if (fingerprint(t) === print) return flat(t); }
  return null;
}
/** Runs git over texts that are in no project. */
async function overTexts(texts: Record<string, string>, args: string[]): Promise<{ code: number; out: string }> {
  const at = mkdtempSync(join(tmpdir(), 'bf-edit-')); try {
    for (const [n, t] of Object.entries(texts)) writeFileSync(join(at, n), t);
    return await new Promise((ok) => execFile('git', ['-c', 'core.autocrlf=false', '-c', 'core.safecrlf=false', ...args], { cwd: at, windowsHide: true, timeout: 30_000, maxBuffer: 16 * MB }, (e: any, out) => ok({ code: e ? typeof e.code === 'number' ? e.code : -1 : 0, out })));
  } finally { rmSync(at, { recursive: true, force: true, maxRetries: 3 }); }
}
const diffOf = async (a: string, b: string) => { const d = (await overTexts({ a, b }, ['diff', '--no-index', '--no-color', '--no-ext-diff', 'a', 'b'])).out; return d.slice(Math.max(0, d.indexOf('@@'))).slice(0, 200_000); };

/** What coming back would do to each script. Ones that are the same by now are left out. */
export async function workOut(rojo: string, dir: string, edits: Edit[]): Promise<Worked[]> {
  if (!edits.length) return []; const files = await filesOf(rojo, dir), out: Worked[] = [], root = resolve(dir) + sep;
  for (const e of edits) {
    const name = plainName(e.path), file = files.get(e.path), o = { id: e.path, name, file: file ?? '', diff: '', seen: '', text: e.source }, no = (why: string) => out.push({ ...o, how: 'cannot', why });
    if (file === undefined) { no("It is no longer in the game's files."); continue; } if (file === null) { no('There are two with this name in the same place, so the app cannot tell which file it is.'); continue; }
    if (!/\.luau?$/i.test(file)) { no(`It is made from ${file}, which is not a script.`); continue; }
    const full = resolve(dir, file); if (!full.startsWith(root)) { no("Its file is outside the game's folder."); continue; }
    if (!statSync(full, { throwIfNoEntry: false })?.isFile()) { no("It is no longer in the game's files."); continue; }
    const now = flat(readFileSync(full, 'utf8')), seen = `${fingerprint(now)}/${fingerprint(e.source)}`; if (now === e.source) continue;
    if (fingerprint(now) === e.base) { out.push({ ...o, how: 'take', why: '', diff: await diffOf(now, e.source), seen }); continue; }
    const base = await earlierText(dir, file, e.base);
    if (base !== null) { const m = await overTexts({ studio: e.source, base, app: now }, ['merge-file', '-p', 'studio', 'base', 'app']); if (m.code === 0) { if (m.out === now) continue; out.push({ ...o, how: 'merge', why: 'The app\'s version changed too since then, in other lines. Both changes are kept.', text: m.out, diff: await diffOf(now, m.out), seen }); continue; } }
    out.push({ ...o, how: 'choose', why: base === null ? 'The app cannot tell which version is newer. If the one in Studio is older, bringing it in undoes work.' : 'The app\'s version changed in the same lines. Bringing yours in replaces the whole script, so that change is lost.', diff: await diffOf(now, e.source), seen });
  }
  return out;
}
/** Writes a script the way its file ends its lines. */
export function writeScript(full: string, text: string) { const crlf = /\r\n/.test(readFileSync(full, 'utf8')); writeFileSync(full, crlf ? text.replace(/\n/g, '\r\n') : text); }
