import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

// Identity and settings are passed per call, so the user's own git config is neither needed nor changed.
const BASE = ['-c', 'user.name=Brick Foreman', '-c', 'user.email=game-maker@localhost', '-c', 'core.autocrlf=false',
  '-c', 'core.longpaths=true', '-c', 'core.quotepath=false', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null',
  '-c', 'core.fsyncMethod=batch']; // thousands of new files are made safe on disk together, not one by one

/** Project files of the modeling programs. They are most of a game's size, and only a Modeler opens them. */
export const EDITABLE = /\.(vforge|blend)$/i;
/** The list of a copy that leaves files out, or null for a full one and for the game itself. It is this copy's own, so the settings of the game's git stay as they are. */
function thinList(dir: string): string | null {
  try { const m = /^gitdir: (.+)$/m.exec(readFileSync(join(dir, '.git'), 'utf8')), f = m && join(resolve(dir, m[1].trim()), 'info', 'sparse-checkout'); return f && existsSync(f) ? f : null; } catch { return null; } // the game's own .git is a folder
}
export const isThin = (dir: string) => !!thinList(dir);
const SPARSE = ['-c', 'core.sparseCheckout=true'];
export function git(cwd: string, ...args: string[]): Promise<string> {
  return new Promise((ok, no) => execFile('git', [...BASE, ...(isThin(cwd) ? SPARSE : []), ...args], { cwd, maxBuffer: 64e6, windowsHide: true }, (e, out, err) =>
    e ? no(new Error((err || out || e.message).trim())) : ok(out)));
}
/** Puts everything new into git, and says which file it is at. */
export function gitAddAll(cwd: string, each: (path: string) => void): Promise<void> {
  return new Promise((ok, no) => {
    const p = spawn('git', [...BASE, 'add', '-A', '--verbose'], { cwd, windowsHide: true }); let left = '', err = '';
    p.stdout.setEncoding('utf8').on('data', (s: string) => { const l = (left + s).split('\n'); left = l.pop()!; for (const x of l) { const m = /^add '(.*)'$/.exec(x); if (m) each(m[1]); } });
    p.stderr.setEncoding('utf8').on('data', (s: string) => { err = (err + s).slice(-4000); }); p.on('error', no); p.on('close', (code) => code ? no(new Error(err.trim() || `git stopped with ${code}`)) : ok());
  });
}
export const gitFile = (cwd: string, sha: string, path: string) => spawn('git', [...BASE, 'cat-file', 'blob', `${sha}:${path}`], { cwd, windowsHide: true });

/** The files of the approved version, without links and submodules. */
export async function treeOf(cwd: string): Promise<{ path: string; id: string; size: number }[]> { return (await git(cwd, 'ls-tree', '-r', '-l', '-z', 'HEAD')).split('\0').flatMap((l) => { const m = /^100\d{3} blob ([\da-f]{40,64}) +(\d+)\t([\s\S]+)$/.exec(l); return m ? [{ path: m[3], id: m[1], size: Number(m[2]) }] : []; }); }
/** What is in several of them, asked for at once: a program for each would take far longer. */
export function blobsOf(cwd: string, ids: string[]): Promise<Buffer[]> {
  if (!ids.length) return Promise.resolve([]);
  return new Promise((ok, no) => {
    const p = spawn('git', [...BASE, 'cat-file', '--batch'], { cwd, windowsHide: true }), parts: Buffer[] = []; let err = ''; p.stdout.on('data', (b: Buffer) => parts.push(b)); p.stderr.on('data', (s) => { err = (err + s).slice(-2000); }); p.on('error', no); p.stdin.on('error', () => { /* it ended early and says why */ });
    p.on('close', () => { const all = Buffer.concat(parts), out: Buffer[] = []; let at = 0; for (const id of ids) { const end = all.indexOf(10, at), m = end < 0 ? null : /^[\da-f]+ blob (\d+)$/.exec(all.toString('latin1', at, end)); if (!m) return no(new Error(err.trim() || `${id} is not in the game's history`)); out.push(all.subarray(end + 1, end + 1 + Number(m[1]))); at = end + 2 + Number(m[1]); } ok(out); });
    p.stdin.end(ids.join('\n') + '\n');
  });
}

export const head = async (cwd: string) => (await git(cwd, 'rev-parse', 'HEAD')).trim();
export const branchOf = (taskId: number) => `task/${taskId}`;

export async function initRepo(cwd: string) {
  await git(cwd, 'init', '-b', 'main');
  await git(cwd, 'add', '-A');
  await git(cwd, 'commit', '-m', 'New game');
}
/** thin: without the project files of the modeling programs. They stay part of the history, so nothing is taken out of the game. */
export async function addWorktree(repo: string, dir: string, taskId: number, thin = false) {
  const [, a, b] = /(\d+)\.(\d+)/.exec(thin ? await git(repo, '--version') : '') ?? []; if (!thin || Number(a) * 100 + Number(b) < 237) return void await git(repo, 'worktree', 'add', '-b', branchOf(taskId), dir, 'main'); // an older git would not notice when such a file is written after all
  await git(repo, 'worktree', 'add', '--no-checkout', '-b', branchOf(taskId), dir, 'main');
  const list = resolve(dir, (await git(dir, 'rev-parse', '--git-path', 'info/sparse-checkout')).trim()); mkdirSync(dirname(list), { recursive: true }); writeFileSync(list, '/*\n!*.vforge\n!*.blend\n'); await git(dir, 'read-tree', '-m', '-u', 'HEAD');
}
/** Brings the left-out files into a copy after all. What was changed in it stays. */
export async function fillWorktree(dir: string) {
  const list = thinList(dir); if (!list) return; writeFileSync(list, '/*\n'); await git(dir, 'sparse-checkout', 'reapply'); rmSync(list, { force: true });
}
const anyway = (dir: string) => isThin(dir) ? ['--sparse'] : [];
/** Remove the working copy. Work that was denied stays reachable under refs/denied/<id>, out of the branch list. */
export async function dropWorktree(repo: string, dir: string, taskId: number, keepAs?: string) {
  if (keepAs) await git(repo, 'update-ref', `refs/denied/${taskId}`, keepAs);
  if (existsSync(dir)) {
    await git(repo, 'worktree', 'remove', '--force', dir).catch(() => {});
    // a process that is still closing can hold a file for a moment on Windows
    if (existsSync(dir)) await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  }
  await git(repo, 'worktree', 'prune');
  await git(repo, 'branch', '-D', branchOf(taskId)).catch(() => {});
}
export async function commitAll(dir: string, message: string) {
  await git(dir, 'add', '-A', ...anyway(dir));
  if ((await git(dir, 'status', '--porcelain')).trim()) await git(dir, 'commit', '-m', message);
  return head(dir);
}
/** A step in the history without a change to its files, for work on files that git does not keep. */
export async function emptyCommit(dir: string, message: string) { await git(dir, 'commit', '--allow-empty', '-m', message); return head(dir); }
export interface FileChange { status: string; path: string }
export async function changes(dir: string, base: string, sha: string): Promise<FileChange[]> {
  const out = await git(dir, 'diff', '--name-status', '--no-renames', '-z', base, sha);
  const p = out.split('\0'); const list: FileChange[] = [];
  for (let i = 0; i + 1 < p.length; i += 2) list.push({ status: p[i], path: p[i + 1] });
  return list;
}
/** How an approved task got into the game, or null: its merge, how often it was undone since, and what came after it. */
export async function approvalOf(repo: string, taskId: number): Promise<{ sha: string; undo: string | null; later: number[] } | null> {
  const log = (await git(repo, 'log', '--first-parent', '--format=%H%x09%s')).split('\n').filter(Boolean).map((l) => l.split('\t') as [string, string]), of = (s: string) => Number(/\(task (\d+)(?:, version \d+)?\)$/.exec(s)?.[1]);
  const at = log.findIndex(([, s]) => s.startsWith('Approved: ') && of(s) === taskId); if (at < 0) return null;
  const undo = log.slice(0, at).find(([, s]) => s.startsWith('Undone: ') && of(s) === taskId);
  return { sha: log[at][0], undo: undo?.[0] ?? null, later: [...new Set(log.slice(0, at).filter(([, s]) => /^(Approved|Put back): /.test(s)).map(([, s]) => of(s)))].filter((n) => n && n !== taskId) };
}
/** Takes one commit back out of the game as a new commit. Everything stays in the history. `good` looks at the result first; when it throws, nothing changed. */
export async function takeOut(repo: string, sha: string, message: string, merge: boolean, good: () => Promise<unknown>, /** It may be a step without changed files. */ empty = false): Promise<{ ok: true } | { ok: false; files: string[] }> {
  const away = () => git(repo, 'reset', '--merge', 'HEAD');
  try { await git(repo, 'revert', '--no-commit', ...(merge ? ['-m', '1'] : []), sha); } catch (e) {
    const files = (await git(repo, 'diff', '--name-only', '--diff-filter=U').catch(() => '')).trim().split('\n').filter(Boolean); if (!files.length) throw e; await away(); return { ok: false, files };
  }
  if (!empty && !(await git(repo, 'diff', '--cached', '--name-only')).trim()) { await git(repo, 'revert', '--quit').catch(() => {}); return { ok: false, files: [] }; }
  try { await good(); } catch (e) { await away(); throw e; }
  await git(repo, 'commit', ...(empty ? ['--allow-empty'] : []), '-m', message); return { ok: true };
}
export type MergeResult = { ok: true } | { ok: false; conflict: boolean; message: string };
export async function mergeInto(dir: string, sha: string, message: string, keepConflicts = false): Promise<MergeResult> {
  try { await git(dir, 'merge', '--no-ff', '-m', message, sha); return { ok: true }; } catch (e: any) {
    const conflict = !!(await git(dir, 'diff', '--name-only', '--diff-filter=U').catch(() => '')).trim();
    if (conflict && !keepConflicts) await git(dir, 'merge', '--abort');
    return { ok: false, conflict, message: e.message };
  }
}
/** Files that this work and the game itself both changed since they were last the same, and whose approved work that was. */
export async function sharedWith(repo: string, sha: string): Promise<{ files: string[]; by: string[]; tasks: number[] }> {
  const base = (await git(repo, 'merge-base', 'main', sha)).trim(), names = async (to: string) => (await git(repo, 'diff', '--name-only', '--no-renames', '-z', base, to)).split('\0').filter(Boolean), none = { files: [], by: [], tasks: [] };
  const theirs = new Set(await names('main')); if (!theirs.size) return none; const files = (await names(sha)).filter((f) => theirs.has(f)); if (!files.length) return none;
  const log = await git(repo, 'log', '--first-parent', '-m', '--format=%s', `${base}..main`, '--', ...files.map((f) => `:(literal)${f}`)), found = new Map([...log.matchAll(/^(?:Approved|Put back): (.*) \(task (\d+)/gm)].map((m) => [Number(m[2]), m[1]])); return { files, by: [...found.values()], tasks: [...found.keys()] };
}
/** Everything this copy changed since it was last the same as the game, saved in git or not. */
export async function touchedIn(dir: string): Promise<string[]> {
  const base = (await git(dir, 'merge-base', 'main', 'HEAD')).trim(); return [...new Set((await git(dir, 'diff', '--name-only', '--no-renames', '-z', base) + await git(dir, 'ls-files', '--others', '--exclude-standard', '-z')).split('\0').filter(Boolean))];
}
/** Where both only added lines at the same spot, both stay: the approved ones first. Everything else stays marked, with what was there before. */
export function keepBoth(text: string): { text: string; left: boolean } {
  const out = text.replace(/^<{7} [^\n]*\n((?:(?!<{7} |\|{7} |>{7} )[^\n]*\n)*)\|{7} [^\n]*\n={7}\r?\n((?:(?!<{7} |\|{7} |>{7} )[^\n]*\n)*)>{7} [^\n]*(?:\n|$)/gm, (_all, mine, theirs) => theirs + mine); return { text: out, left: /^(<{7}|>{7}) /m.test(out) };
}
/** Brings the approved game into a copy. `open` still has to be sorted out by somebody; `whole` are files that are never joined: this copy keeps its own. */
export async function joinIn(dir: string, main: string, shared: string[], isWhole: (f: string) => boolean): Promise<{ open: string[]; whole: string[]; both: string[] } | null> {
  const message = 'Bring in the approved game', was = await head(dir), m = await mergeInto(dir, main, message, true); if (!m.ok && !m.conflict) return null;
  const list = async () => (await git(dir, 'diff', '--name-only', '--diff-filter=U', '-z')).split('\0').filter(Boolean), at = (sha: string, f: string) => git(dir, 'rev-parse', `${sha}:${f}`).catch(() => ''), whole: string[] = [], both: string[] = [];
  for (const f of shared.filter(isWhole)) { const mine = await at(was, f); if (mine === await at(main, f)) continue; whole.push(f); if (mine) await git(dir, 'checkout', '--ignore-skip-worktree-bits', was, '--', f); else await git(dir, 'rm', '-f', '--quiet', ...anyway(dir), '--', f).catch(() => {}); }
  for (const f of m.ok ? [] : await list()) {
    if ((await git(dir, 'ls-files', '-u', '--', f)).trim().split('\n').length !== 3) continue; await git(dir, 'checkout', '--conflict=diff3', '--', f); const file = join(dir, f), text = readFileSync(file, 'latin1'), now = keepBoth(text); // latin1 keeps every byte as it is
    if (now.text !== text) { writeFileSync(file, now.text, 'latin1'); both.push(f); } if (!now.left && now.text !== text) await git(dir, 'add', ...anyway(dir), '--', f);
  }
  const open = await list(); if (!open.length && (!m.ok || whole.length)) await git(dir, 'commit', '--no-verify', ...(m.ok ? ['--amend'] : []), '-m', message); return { open, whole, both };
}
