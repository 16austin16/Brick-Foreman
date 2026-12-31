import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import type { Role } from './db.ts';
import { slug } from './slug.ts';

/** A saved way of making something, usable in every game. Plain files, so they are easy to back up, edit or share. */
export interface Style { id: string; name: string; about: string; roles: Role[]; careful: boolean; guide: string; pictures: string[]; created: number; updated: number; /** The picture chosen as the thumbnail. */ cover?: string; /** Which piece of which game it was saved from. */ from?: string; /** Who made it, when it came from somebody else. */ by?: string; /** Which shared thing it is a copy of. */ share?: string }
export type StyleInput = Partial<Pick<Style, 'name' | 'about' | 'roles' | 'careful' | 'guide' | 'from' | 'by' | 'share'>>;
const PIC = /\.(png|jpe?g)$/i;
export const MAX_GUIDE = 20_000;

/** The pictures of something in the library. The one its owner chose as the thumbnail comes first, everywhere, and then the one drawn of a 3D model. */
export const picturesIn = (d: string, cover?: string, drawn?: string) => existsSync(join(d, 'pictures')) ? readdirSync(join(d, 'pictures')).filter((f) => PIC.test(f)).sort((a, b) => Number(b === cover) - Number(a === cover) || Number(b === drawn) - Number(a === drawn) || (a < b ? -1 : 1)) : [];
/** Writes that choice into the item's own file. */
export function setCover(d: string, file: string, picture: string) {
  if (!picturesIn(d).includes(picture)) throw new Error('That picture is no longer there'); const at = join(d, file); writeFileSync(at, JSON.stringify({ ...JSON.parse(readFileSync(at, 'utf8')), cover: picture }, null, 2));
}
/** Copies pictures into a library folder, up to eight in all, so the originals can move or change. */
export function addPictures(d: string, from: string[], most = 8) {
  mkdirSync(join(d, 'pictures'), { recursive: true });
  for (const p of from.filter((p) => PIC.test(p) && statSync(p, { throwIfNoEntry: false })?.isFile() && statSync(p).size < 6e6).slice(0, Math.max(0, most - picturesIn(d).length)))
    copyFileSync(p, join(d, 'pictures', `${String(picturesIn(d).length + 1).padStart(2, '0')}-${Math.random().toString(36).slice(2, 6)}${extname(p).toLowerCase()}`));
}

export function openStyles(root: string) {
  const all = join(root, 'styles'); mkdirSync(all, { recursive: true });
  const dir = (id: string) => { if (!/^[a-z0-9-]+$/.test(id) || !existsSync(join(all, id, 'style.json'))) throw new Error('There is no such style'); return join(all, id); };
  const get = (id: string): Style => { const d = dir(id), s = JSON.parse(readFileSync(join(d, 'style.json'), 'utf8')); return { ...s, id, guide: readFileSync(join(d, 'guide.md'), 'utf8'), pictures: picturesIn(d, s.cover) }; };
  return {
    get, dir, picture: (id: string, name: string) => join(dir(id), 'pictures', name), cover: (id: string, picture: string) => setCover(dir(id), 'style.json', picture),
    list: () => readdirSync(all).filter((id) => existsSync(join(all, id, 'style.json'))).map(get).sort((a, b) => b.updated - a.updated),
    /** Creates a style (id null) or changes one. Pictures are copied in, so the originals can move or change. */
    save(id: string | null, i: StyleInput, pictures: string[] = []): Style {
      const old = id ? get(id) : null, name = (i.name ?? old?.name ?? '').trim().slice(0, 80), guide = (i.guide ?? old?.guide ?? '').trim();
      if (!slug(name)) throw new Error('Give the style a name');
      if (!guide) throw new Error('Describe how it is made');
      if (guide.length > MAX_GUIDE) throw new Error(`The description is too long (${guide.length} characters, at most ${MAX_GUIDE}). Agents read all of it every time.`);
      if (!id) { const base = slug(name); id = base; for (let n = 2; existsSync(join(all, id)); n++) id = `${base}-${n}`; }
      const d = join(all, id); mkdirSync(d, { recursive: true }); addPictures(d, pictures);
      const roles = (i.roles ?? old?.roles ?? ['modeler']).filter((r) => r === 'modeler' || r === 'scripter');
      writeFileSync(join(d, 'guide.md'), guide + '\n');
      writeFileSync(join(d, 'style.json'), JSON.stringify({ name, about: (i.about ?? old?.about ?? '').trim().slice(0, 300), roles: roles.length ? roles : ['modeler'], careful: !!(i.careful ?? old?.careful), from: i.from ?? old?.from, by: i.by ?? old?.by, share: i.share ?? old?.share, cover: old?.cover, created: old?.created ?? Date.now(), updated: Date.now() }, null, 2));
      return get(id);
    },
    /** Out of the library, but not gone: the folder moves to library/removed. */
    remove(id: string) { const from = dir(id), to = join(root, 'removed'); mkdirSync(to, { recursive: true }); renameSync(from, join(to, `${id}-${Date.now()}`)); },
  };
}
export type Styles = ReturnType<typeof openStyles>;
