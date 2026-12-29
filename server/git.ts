import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';

// Identity and settings are passed per call, so the user's own git config is neither needed nor changed.
const BASE = ['-c', 'user.name=Brick Foreman', '-c', 'user.email=game-maker@localhost', '-c', 'core.autocrlf=false',
  '-c', 'core.longpaths=true', '-c', 'core.quotepath=false', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null',
  '-c', 'core.fsyncMethod=batch']; // thousands of new files are made safe on disk together, not one by one

export function git(cwd: string, ...args: string[]): Promise<string> {
  return new Promise((ok, no) => execFile('git', [...BASE, ...args], { cwd, maxBuffer: 64e6, windowsHide: true }, (e, out, err) =>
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

export const head = async (cwd: string) => (await git(cwd, 'rev-parse', 'HEAD')).trim();
export const branchOf = (taskId: number) => `task/${taskId}`;

export async function initRepo(cwd: string) {
  await git(cwd, 'init', '-b', 'main');
  await git(cwd, 'add', '-A');
  await git(cwd, 'commit', '-m', 'New game');
}
export async function addWorktree(repo: string, dir: string, taskId: number) {
  await git(repo, 'worktree', 'add', '-b', branchOf(taskId), dir, 'main');
}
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
  await git(dir, 'add', '-A');
  if ((await git(dir, 'status', '--porcelain')).trim()) await git(dir, 'commit', '-m', message);
  return head(dir);
}
export interface FileChange { status: string; path: string }
export async function changes(dir: string, base: string, sha: string): Promise<FileChange[]> {
  const out = await git(dir, 'diff', '--name-status', '--no-renames', '-z', base, sha);
  const p = out.split('\0'); const list: FileChange[] = [];
  for (let i = 0; i + 1 < p.length; i += 2) list.push({ status: p[i], path: p[i + 1] });
  return list;
}
export type MergeResult = { ok: true } | { ok: false; conflict: boolean; message: string };
export async function mergeInto(dir: string, sha: string, message: string, keepConflicts = false): Promise<MergeResult> {
  try { await git(dir, 'merge', '--no-ff', '-m', message, sha); return { ok: true }; } catch (e: any) {
    const conflict = !!(await git(dir, 'diff', '--name-only', '--diff-filter=U').catch(() => '')).trim();
    if (conflict && !keepConflicts) await git(dir, 'merge', '--abort');
    return { ok: false, conflict, message: e.message };
  }
}
