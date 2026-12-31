import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, dirname, join } from 'node:path';
import { goesTo, keyWith, partsFile, partsText } from './arrange.ts';
import type { Db } from './db.ts';
import { slug } from './slug.ts';
import { addPictures, picturesIn, setCover } from './styles.ts';

/** A finished 3D model kept for any game. Plain files, like styles. */
export interface SavedModel { id: string; name: string; about: string; how: string; /** Words to find it by. */ tags?: string[]; /** What the model is called in a game: ReplicatedStorage.Models.<file>. */ file: string; pictures: string[]; key: string; game: string; created: number; /** The picture chosen as the thumbnail. */ cover?: string; /** The picture the app drew of the 3D model itself. It goes first unless another one was chosen. */ drawn?: string; /** Who made it, when it came from somebody else. */ by?: string; /** Which shared thing it is a copy of. */ share?: string; /** Which editable files were saved with it: vforge, blend. */ editable: string[] }
/** A model in a game's folder: Assets/Models/<name>/<name>.glb, with its textures and its Vertex Forge or Blender file beside it. */
export interface GameModel { name: string; path: string; key: string }

/** Search words as they are kept: short, lower case, each once. */
export const cleanTags = (l: unknown): string[] => [...new Set((Array.isArray(l) ? l : []).map((x) => String(x).toLowerCase().replace(/[^\p{L}\p{N} -]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 30).trim()).filter((x) => /[\p{L}\p{N}]/u.test(x)))].slice(0, 12);

/** The files a model can be worked on with again: Vertex Forge's and Blender's. */
export const SOURCES = ['vforge', 'blend'];
const keys = new Map<string, { stamp: string; key: string }>();
/** Tells whether two models are the same, whatever they are called. Read again only when the file changed. */
export function keyOf(path: string) {
  const s = statSync(path), stamp = `${s.mtimeMs}:${s.size}`, old = keys.get(path); if (old?.stamp === stamp) return old.key;
  const key = createHash('sha1').update(readFileSync(path)).digest('hex').slice(0, 20); keys.set(path, { stamp, key }); return key;
}
export function gameModels(game: string): GameModel[] {
  const base = join(game, 'Assets', 'Models'), found: GameModel[] = [];
  for (const f of existsSync(base) ? readdirSync(base, { recursive: true, encoding: 'utf8' }).sort() : []) {
    const name = basename(f).replace(/\.glb$/i, ''), path = join(base, f);
    if (/\.glb$/i.test(f) && !found.some((m) => m.name === name)) found.push({ name, path, key: keyWith(keyOf(path), partsText(path)) });
  }
  return found;
}
/** Goes into the game in parts, so it cannot stand in the world as one model. */
export const inParts = (m: GameModel) => { try { return goesTo(m.path) !== null; } catch { return true; } };

/** Models an imported game had already. Its place has them too, wherever its own code looks for them, so Studio is not asked to add them. Worked out once. By what is in them, and by name: one whose file changed later is still known as a model the game has. */
export function modelsBefore(db: Db, game: { id: number; path: string }): { keys: Set<string>; names: Set<string> } {
  const row = db.get<{ imported: string | null }>('SELECT imported FROM games WHERE id=?', game.id), i = row?.imported ? JSON.parse(row.imported) as { at: number; backup?: string; models?: string[]; names?: string[] } : null; if (!i) return { keys: new Set(), names: new Set() };
  if (!i.models || !i.names) {
    const now = gameModels(game.path); i.models ??= now.filter((m) => statSync(m.path).mtimeMs < i.at).map((m) => m.key);
    // Imported before names were written down: the list of its backup has them, also of files that changed since.
    let saved: string[] = []; try { saved = Object.keys(JSON.parse(readFileSync(`${i.backup}.json`, 'utf8')).sha256).filter((f) => /^Assets\/Models\/.*\.glb$/i.test(f)).map((f) => basename(f).replace(/\.glb$/i, '')); } catch { /* no backup any more */ }
    i.names = [...new Set([...saved, ...now.filter((m) => i.models!.includes(m.key)).map((m) => m.name)])]; db.update('games', game.id, { imported: JSON.stringify(i) });
  }
  return { keys: new Set(i.models), names: new Set(i.names) };
}

export function openModels(root: string) {
  const all = join(root, 'models'); mkdirSync(all, { recursive: true });
  const dir = (id: string) => { if (!/^[a-z0-9-]+$/.test(id) || !existsSync(join(all, id, 'model.json'))) throw new Error('There is no such model'); return join(all, id); };
  const get = (id: string): SavedModel => { const d = dir(id), m = JSON.parse(readFileSync(join(d, 'model.json'), 'utf8')); return { ...m, id, pictures: picturesIn(d, m.cover, m.drawn), editable: SOURCES.filter((type) => existsSync(join(d, `source.${type}`))) }; };
  const write = (d: string, m: Omit<SavedModel, 'id' | 'pictures' | 'editable'>) => writeFileSync(join(d, 'model.json'), JSON.stringify(m, null, 2));
  const named = (name: unknown) => { const n = String(name ?? '').trim().slice(0, 80); if (!slug(n)) throw new Error('Give the model a name'); return n; };
  const glb = (id: string) => join(dir(id), 'files', `${get(id).file}.glb`);
  return {
    get, dir, glb, source: (id: string) => { const type = get(id).editable[0]; if (!type) throw new Error('This model was saved without its editable file'); return join(dir(id), `source.${type}`); }, picture: (id: string, name: string) => join(dir(id), 'pictures', name), cover: (id: string, picture: string) => setCover(dir(id), 'model.json', picture),
    list: () => readdirSync(all).filter((id) => existsSync(join(all, id, 'model.json'))).map(get).sort((a, b) => b.created - a.created),
    /** Gives a saved model the picture drawn of it. A copy from before this was written down may have the same one already. */
    keepDrawn(id: string, path: string) {
      const d = dir(id), at = join(d, 'model.json'), b = readFileSync(path), has = () => picturesIn(d).find((p) => readFileSync(join(d, 'pictures', p)).equals(b)); if (!has()) addPictures(d, [path], 9);
      const drawn = has(); if (drawn) writeFileSync(at, JSON.stringify({ ...JSON.parse(readFileSync(at, 'utf8')), drawn }, null, 2));
    },
    /** Copies a model out of a game, so it stays the way it is now whatever happens there. */
    save(m: GameModel, i: { name: string; about: string; how: string; tags?: string[]; game: string }, pictures: string[]): SavedModel {
      const name = named(i.name), base = slug(name); let id = base; for (let n = 2; existsSync(join(all, id)); n++) id = `${base}-${n}`;
      const d = join(all, id), folder = dirname(m.path), files = join(d, 'files'); mkdirSync(files, { recursive: true });
      // Its own folder comes along with everything in it (textures); from a shared folder only the model itself.
      if (basename(folder) === m.name && readdirSync(folder).filter((f) => /\.glb$/i.test(f)).length === 1) cpSync(folder, files, { recursive: true }); else for (const f of [m.path, partsFile(m.path)]) if (existsSync(f)) cpSync(f, join(files, basename(f)));
      for (const type of SOURCES) { const source = join(folder.slice(0, folder.lastIndexOf(join('Assets', 'Models'))), 'Assets', 'Source', `${m.name}.${type}`); if (existsSync(source)) cpSync(source, join(d, `source.${type}`)); }
      addPictures(d, pictures); write(d, { name, about: i.about.trim().slice(0, 2000), how: i.how.slice(0, 20_000), tags: cleanTags(i.tags), file: m.name, key: m.key, game: i.game, created: Date.now() });
      return get(id);
    },
    /** Keeps a model somebody else shared. Nothing of theirs decides where it is written. */
    add(i: { name: string; about: string; how: string; tags?: unknown; file: string; by: string; share: string }, from: { glb: string; textures: { as: string; path: string }[]; sources: { type: string; path: string }[]; pictures: string[] }): SavedModel {
      const name = named(i.name), base = slug(name), plain = i.file.replace(/[^A-Za-z0-9_ -]/g, '_').trim().slice(0, 80), file = !/[A-Za-z0-9]/.test(plain) ? 'Model' : /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(plain) ? `Model_${plain}` : plain; let id = base; for (let n = 2; existsSync(join(all, id)); n++) id = `${base}-${n}`;
      if (from.textures.some((t) => basename(t.as) !== t.as || !/^[\w -][\w .-]*\.(png|jpe?g)$/i.test(t.as)) || from.sources.some((x) => !SOURCES.includes(x.type))) throw new Error('This has a file in it that cannot be kept');
      const d = join(all, id), files = join(d, 'files'), glb = join(files, `${file}.glb`); mkdirSync(files, { recursive: true }); cpSync(from.glb, glb); for (const t of from.textures) cpSync(t.path, join(files, t.as)); for (const x of from.sources) cpSync(x.path, join(d, `source.${x.type}`));
      addPictures(d, from.pictures); write(d, { name, about: i.about.trim().slice(0, 2000), how: i.how.slice(0, 20_000), tags: cleanTags(i.tags), file, key: keyWith(keyOf(glb), partsText(glb)), game: '', by: i.by, share: i.share, created: Date.now() }); return get(id);
    },
    change(id: string, i: { name?: unknown; about?: unknown; how?: unknown; tags?: unknown }) { const { id: _, pictures: __, editable: ___, ...m } = get(id); write(dir(id), { ...m, name: named(i.name), about: String(i.about ?? '').trim().slice(0, 2000), how: typeof i.how === 'string' ? i.how.trim().slice(0, 20_000) : m.how, tags: Array.isArray(i.tags) ? cleanTags(i.tags) : m.tags }); return get(id); },
    /** Puts a copy into a game's folder and says which paths are new. Never over something that is there. */
    copyTo(id: string, game: string): string[] {
      const m = get(id), to = join(game, 'Assets', 'Models', m.file), from = dir(id);
      if (gameModels(game).some((x) => x.name.toLowerCase() === m.file.toLowerCase()) || existsSync(to)) throw new Error(`This game already has a model called ${m.file}`);
      cpSync(join(from, 'files'), to, { recursive: true }); const paths = [to];
      for (const type of SOURCES) { const source = join(game, 'Assets', 'Source', `${m.file}.${type}`); if (existsSync(join(from, `source.${type}`)) && !existsSync(source)) { cpSync(join(from, `source.${type}`), source); paths.push(source); } }
      return paths;
    },
    /** Out of the library, but not gone: the folder moves to library/removed. */
    remove(id: string) { const from = dir(id), to = join(root, 'removed'); mkdirSync(to, { recursive: true }); renameSync(from, join(to, `model-${id}-${Date.now()}`)); },
  };
}
export type Models = ReturnType<typeof openModels>;
