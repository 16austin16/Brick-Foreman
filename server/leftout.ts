import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { copyFile, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import type { Game } from './db.ts';
import { inside } from './gate.ts';
import { never } from './importing.ts';
import type { AppTool } from './runner.ts';

/** Large files of an imported game are not copied for every task. Agents fetch a copy of the ones they need; the owner's own files are only read. */
const MB = 1024 * 1024, MOST = 1024 * MB, size = (n: number) => n < MB / 10 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / MB).toFixed(1)} MB`, isFile = (p: string) => !!statSync(p, { throwIfNoEntry: false })?.isFile();
const tidy = (p: string) => p.replaceAll('\\', '/').replace(/^\.?\/+|\/+$/g, '');

/** The files the import left out, as it wrote them down. Secrets, tools and places are never among them. */
export function leftOut(game: Game): string[] {
  const i = game.imported ? JSON.parse(game.imported) : null, list = join(game.path, '.git', 'info', 'exclude'); if (!i || i.ownGit || !existsSync(list)) return [];
  return [...new Set(readFileSync(list, 'utf8').split('\n').filter((l) => l.startsWith('/')).map((l) => l.slice(1).replace(/\\(.)/g, '$1')))].filter((f) => !never(f) && isFile(join(game.path, f)));
}
const print = (p: string) => new Promise<string>((ok, no) => { const h = createHash('sha1'); createReadStream(p).on('data', (b) => h.update(b)).on('end', () => ok(h.digest('hex'))).on('error', no); });
/** Left-out files an agent changed in its copy. They are not part of the version history, so that work would be lost. */
export async function lostWork(game: Game, dir: string): Promise<string[]> {
  const out: string[] = []; for (const f of leftOut(game)) { const [a, b] = [join(dir, f), join(game.path, f)]; if (isFile(a) && (statSync(a).size !== statSync(b).size || await print(a) !== await print(b))) out.push(f); } return out;
}
/** One of them as an agent handed it in, and the owner's file it was made from. */
export interface Large { path: string; size: number; print: string; was: { size: number; print: string } }
export async function largeWork(game: Game, dir: string): Promise<Large[]> {
  const one = async (p: string) => ({ size: statSync(p).size, print: await print(p) }); return Promise.all((await lostWork(game, dir)).map(async (path) => ({ path, ...await one(join(dir, path)), was: await one(join(game.path, path)) })));
}
export { size as sizeOf };
async function put(from: string, to: string) { mkdirSync(dirname(to), { recursive: true }); await copyFile(from, `${to}.bf-new`); try { await rename(`${to}.bf-new`, to); } catch (e: any) { await rm(`${to}.bf-new`, { force: true }); throw new Error(`${to} could not be replaced. Close it in other programs and try again. (${e.code ?? e.message})`); } }
export async function keepLarge(keep: string, dir: string, list: Large[]) { for (const x of list) await put(join(dir, x.path), join(keep, 'new', x.path)); }
/** Puts the new large files into the game, or the old ones back. What stands there is always kept first, and only a file that is still the expected one is replaced.
 *  Gives back how to undo exactly this. */
export async function swapLarge(root: string, keep: string, list: Large[], way: 'in' | 'out'): Promise<() => Promise<void>> {
  const at = (x: Large) => { const f = inside(root, join(root, x.path)); if (!f) throw new Error(`${x.path} is not in the game's folder.`); return f; }, there = way === 'in' ? 'old' : 'new', next = way === 'in' ? 'new' : 'old', done: Large[] = [];
  for (const x of list) {
    const f = at(x); if (!isFile(f) || await print(f) !== (way === 'in' ? x.was.print : x.print)) throw new Error(`${x.path} was changed or taken away in the meantime, so it is not replaced.${way === 'in' ? ' Request a change, and say that the file is a newer one now.' : ''}`);
    if (way === 'in') await put(f, join(keep, 'old', x.path)); if (!isFile(join(keep, next, x.path))) throw new Error(`The other version of ${x.path} is not there any more.`);
  }
  const back = async () => { for (const x of done.splice(0)) await put(join(keep, there, x.path), at(x)); };
  try { for (const x of list) { await put(join(keep, next, x.path), at(x)); done.push(x); } } catch (e) { await back(); throw e; }
  return back;
}
export const LEFT_OUT = (n: number) => `\n${n} large files of this game, such as 3D models and their sources, are not in your folder but do exist. Find them with list_big_files and get a copy with get_big_files; do not ask the owner for them.\n`;

export function bigFiles(game: Game, dir: string): AppTool[] {
  if (!leftOut(game).length) return [];
  return [{ name: 'list_big_files', description: 'Large files of this game that are not in your project folder, with their sizes.', schema: { find: z.string().default('').describe('Part of the path, for example "Kit.glb" or "Assets/Source"') },
    run: ({ find }) => { const l = leftOut(game).filter((f) => f.toLowerCase().includes(tidy(find).toLowerCase())); return l.length ? `${l.slice(0, 200).map((f) => `${f} (${size(statSync(join(game.path, f)).size)})${existsSync(join(dir, f)) ? ', you have it' : ''}`).join('\n')}${l.length > 200 ? `\nand ${l.length - 200} more; search for part of the name` : ''}` : 'Nothing like that was left out.'; } },
  { name: 'get_big_files', description: 'Puts a copy of large files into your project folder, at the same path. Give files or whole folders, and only what you need. Change or replace one only when the task asks for it: handed in, it takes the place of the file the owner has after approval, and the old one is kept.', schema: { paths: z.array(z.string()).min(1).max(100) },
    run: async ({ paths }) => {
      const all = leftOut(game), got = new Set<string>(), none: string[] = [];
      for (const p of paths as string[]) { const want = tidy(p).toLowerCase(), hit = want ? all.filter((f) => f.toLowerCase() === want || f.toLowerCase().startsWith(`${want}/`)) : []; if (!hit.length) none.push(p); hit.forEach((f) => got.add(f)); }
      const need = [...got].filter((f) => !existsSync(join(dir, f))), bytes = need.reduce((n, f) => n + statSync(join(game.path, f)).size, 0); if (bytes > MOST) throw new Error(`That is ${size(bytes)} together. Get at most ${size(MOST)} at a time, only what you need.`);
      for (const f of need) { const from = inside(game.path, f), to = inside(dir, f); if (!from || !to) throw new Error(`${f} cannot be used.`); mkdirSync(dirname(to), { recursive: true }); await copyFile(from, to); }
      return [got.size ? `In your folder now:\n${[...got].join('\n')}` : '', none.length ? `Not among the large files: ${none.join(', ')}` : ''].filter(Boolean).join('\n');
    } }];
}
