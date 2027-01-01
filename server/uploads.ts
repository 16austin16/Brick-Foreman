// Sharing something from the library, and an admin's look at what others shared. The service's side is share/src/shares.ts.
import { createHash } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import type { Models } from './models.ts';
import type { ShareUser } from './share.ts';
import type { Styles } from './styles.ts';

export interface SharedFile { name: string; size: number; sha256: string; as?: string }
export interface Shared { id: string; kind: 'model' | 'style'; name: string; about: string; guide: string; tags?: string[]; roles?: ('modeler' | 'scripter')[]; careful?: boolean; file?: string; files: SharedFile[]; bytes: number; status: 'pending' | 'approved' | 'direct' | 'denied' | 'removed'; /** Why an admin said no. */ note: string; created: number; ref?: string; by?: string; way?: string; /** Only for the people in to. */ direct?: boolean; to?: Person[]; reports?: { note: string; by: string }[]; /** It is in the owner's library already, under this name. */ saved?: string }
export interface Person { id: number; name: string; handle: string | null; way: 'github' | 'discord' }
export interface PublicPage { items: Shared[]; next: string | null }
export interface Shares { signedIn: boolean; admin: boolean; /** Null: signed in before names were kept. */ handle: string | null; sending: Sending | null; mine: Shared[]; waiting: Shared[]; /** For admins: everything that is public now. */ approved: Shared[]; reported: Shared[]; withMe: Shared[]; blocked: Person[]; /** The service can share with friends. */ friends: boolean }
export interface Sending { item: string; /** The friend it goes to; missing: everyone. */ person?: string; sent: number; total: number; error: string }
/** What would be sent, for the owner to see first. */
export interface Parcel { files: { label: string; size: number }[]; bytes: number; /** Places in the text that look like they are about the owner's PC. */ personal: string[] }
interface Ask { (path: string, o?: RequestInit, pass?: string, patience?: number): Promise<Response> }

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const picture = (b: Buffer) => b.subarray(1, 4).toString('latin1') === 'PNG' ? 'png' : b[0] === 0xff && b[1] === 0xd8 ? 'jpg' : null;
/** The same of a file on this PC, reading no more of it than that takes. */
export function texturesOf(path: string): string[] { const f = openSync(path, 'r'); try { const head = Buffer.alloc(20); readSync(f, head, 0, 20, 0); const n = head.readUInt32LE(12); if (head.toString('latin1', 0, 4) !== 'glTF' || n > 64e6) throw new Error('The model\'s file is damaged'); const all = Buffer.alloc(20 + n); readSync(f, all, 0, 20 + n, 0); return textures(all); } finally { closeSync(f); } }
/** The pictures a .glb needs beside it. */
function textures(glb: Buffer): string[] {
  if (glb.toString('latin1', 0, 4) !== 'glTF' || glb.length < 20) throw new Error('The model\'s file is damaged');
  const j = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)));
  return [...new Set<string>((j.images ?? []).map((x: any) => x.uri).filter((u: unknown) => typeof u === 'string' && !u.startsWith('data:')).map((u: string) => decodeURIComponent(u)))];
}
const LABEL: Record<string, string> = { glb: 'The model', vforge: 'Editable Vertex Forge file', blend: 'Editable Blender file' };

export function uploads(d: { ask: Ask; user: () => ShareUser | null; models: Models; styles: Styles; /** Where files of others are kept while an admin looks at them. */ dir: string; changed: () => void }) {
  let sending: Sending | null = null, known = new Map<string, Shared>(); const open = new Map<string, Shared>();
  rmSync(d.dir, { recursive: true, force: true });
  async function call(path: string, o: RequestInit = {}, patience?: number) {
    // Looking something up can be asked again without harm, and the service's short hiccups are over in a moment.
    let r: Response | null = null; for (const pause of o.method ? [0] : [0, 400, 1500]) { if (pause) await new Promise((ok) => setTimeout(ok, pause)); r = await d.ask(path, o, undefined, patience).catch(() => null); if (r && r.status < 500) break; }
    if (!r) throw new Error('The sharing service cannot be reached. Check your internet and try again.');
    if (r.ok) return r; if (r.status >= 500) throw new Error('The sharing service had a problem. Try again in a moment.'); throw new Error((await r.json().catch(() => null) as any)?.error ?? 'The sharing service had a problem. Try again later.');
  }
  const post = (path: string, b: object = {}) => call(path, { method: 'POST', body: JSON.stringify(b) });
  function pack(item: string) {
    const [, kind, id] = item.match(/^(model|style)-([a-z0-9-]+)$/) ?? []; if (!id) throw new Error('This is not in your library');
    const files: (SharedFile & { path: string; label: string })[] = [], add = (name: string, path: string, label: string, as?: string) => { const b = readFileSync(path); files.push({ name, path, label, size: b.length, sha256: sha(b), ...(as ? { as } : {}) }); return b; };
    const pictures = (names: string[], of: (n: string) => string) => names.slice(0, 8).forEach((n, i) => { const type = picture(readFileSync(of(n))); if (type) add(`picture-${i + 1}.${type}`, of(n), `Picture ${i + 1}`); });
    if (kind === 'style') { const s = d.styles.get(id); pictures(s.pictures, (n) => d.styles.picture(id, n)); return { files, about: { kind, ref: `${item}@${s.created}`, name: s.name, about: s.about, guide: s.guide, roles: s.roles, careful: s.careful } }; }
    const m = d.models.get(id), path = d.models.glb(id); if (!m.editable.length) throw new Error('This model was saved without its editable file, so it cannot be shared. Save it again from a game that has the file.');
    const glb = add('model.glb', path, LABEL.glb);
    textures(glb).forEach((as, i) => { const at = join(dirname(path), as); if (basename(as) !== as || !existsSync(at)) throw new Error(`The model needs a picture that is not next to it (${as}), so it cannot be shared`); const type = picture(readFileSync(at)); if (!type) throw new Error(`${as} is not a PNG or JPEG picture, so the model cannot be shared`); add(`texture-${i + 1}.${type}`, at, `Texture ${as}`, as); });
    for (const type of m.editable) add(`source.${type}`, join(d.models.dir(id), `source.${type}`), LABEL[type]);
    pictures(m.pictures, (n) => d.models.picture(id, n)); return { files, about: { kind, ref: `${item}@${m.created}`, name: m.name, about: m.about, guide: m.how, file: m.file, tags: m.tags ?? [] } };
  }
  const signedIn = () => { if (!d.user()) throw new Error('Sign in under Settings first'); }, find = (id: string) => { const s = known.get(id) ?? open.get(id); if (!s) throw new Error('This is not here any more'); return s; };
  const forget = (id: string) => { known.delete(id); open.delete(id); rmSync(join(d.dir, id), { recursive: true, force: true }); };
  /** One file of something shared, kept here once it is what the service said it is. */
  async function fetched(id: string, f: SharedFile, as = f.as ?? f.name) {
    if (basename(as) !== as || !/^[\w -][\w .-]*$/.test(as)) throw new Error('This has a file in it that cannot be opened');
    const to = join(d.dir, id, as); if (existsSync(to) && statSync(to).size === f.size) return to;
    const b = Buffer.from(await (await call(`/shares/${id}/files/${f.name}`, {}, 5 * 60_000)).arrayBuffer()); if (sha(b) !== f.sha256) throw new Error('A file did not arrive in one piece. Try again.');
    mkdirSync(join(d.dir, id), { recursive: true }); const part = `${to}.${Math.random().toString(36).slice(2)}.part`; writeFileSync(part, b); renameSync(part, to); return to;
  }
  /** Marks what is in this owner's library already. */
  const kept = (l: Shared[]) => { const have = new Map([...d.models.list().map((m) => [m.share, `model-${m.id}`]), ...d.styles.list().map((s) => [s.share, `style-${s.id}`])] as [string | undefined, string][]); return l.map((s) => have.has(s.id) ? { ...s, saved: have.get(s.id)! } : s); };
  return {
    busy: () => !!sending && !sending.error,
    async list(): Promise<Shares> {
      const u = d.user(); if (!u) { known = new Map(); return { signedIn: false, admin: false, handle: null, sending: null, mine: [], waiting: [], approved: [], reported: [], withMe: [], blocked: [], friends: false }; }
      const get = async (path: string) => ((await (await call(path)).json()) as { items: Shared[] }).items, old = (e: Error) => { if (e.message === 'Not found') return null; throw e; }; // a service from before this
      const [mine, waiting, approved, reported, withMe, blocked] = await Promise.all([get('/shares/mine'), u.admin ? get('/shares/waiting') : [], u.admin ? get('/shares/approved') : [], u.admin ? get('/shares/reported').catch(old) : [], get('/shares/with-me').catch(old), call('/blocks').then((r) => r.json() as Promise<{ people: Person[] }>).then((r) => r.people).catch(old)]);
      known = new Map([...approved, ...waiting, ...reported ?? [], ...withMe ?? [], ...mine].map((s) => [s.id, s])); return { signedIn: true, admin: u.admin, handle: u.handle ?? null, sending, mine, waiting, approved, reported: reported ?? [], withMe: kept(withMe ?? []), blocked: blocked ?? [], friends: !!withMe };
    },
    /** What everybody may see. No account needed. */
    async everyone(find: string, kind: string, before: string): Promise<PublicPage> {
      const p = await call(`/public?${new URLSearchParams({ find, kind, before })}`).then((r) => r.json() as Promise<PublicPage>, (e) => { throw e.message === 'Not found' ? new Error('The public library is not online yet.') : e; });
      for (const s of p.items) open.set(s.id, s); return { ...p, items: kept(p.items) };
    },
    async people(name: string) { signedIn(); return ((await (await call(`/people?${new URLSearchParams({ name })}`)).json()) as { people: Person[] }).people; },
    /** One friend less. The last one ends the sharing. */
    async stop(id: string, person: number) { signedIn(); await call(`/shares/${find(id).id}/people/${person}`, { method: 'DELETE' }); d.changed(); },
    /** Out of this owner's list of what friends shared; block: nothing more from that person. */
    async letGo(id: string, block: boolean) { signedIn(); await call(`/shares/${find(id).id}/${block ? 'block' : 'with-me'}`, { method: block ? 'POST' : 'DELETE' }); forget(id); d.changed(); },
    async unblock(person: number) { signedIn(); await call(`/blocks/${person}`, { method: 'DELETE' }); d.changed(); },
    async report(id: string, note: string) { signedIn(); if (!note.trim()) throw new Error('Say what is wrong with it'); await post(`/shares/${find(id).id}/report`, { note }); },
    /** Copies something shared into this owner's library, where it stays whatever happens to it there. */
    async keep(id: string): Promise<string> {
      const s = find(id), there = kept([s])[0].saved; if (there) return there; const by = `${s.by ?? 'somebody'}${s.way ? ` (${s.way === 'github' ? 'GitHub' : 'Discord'})` : ''}`, pics = s.files.filter((f) => /^picture-\d\.(png|jpg)$/.test(f.name)); const get = async (l: SharedFile[]) => { const out: string[] = []; for (const f of l) out.push(await fetched(id, f)); return out; };
      if (s.kind === 'style') return `style-${d.styles.save(null, { name: s.name, about: s.about, guide: s.guide, roles: s.roles, careful: s.careful, by, share: id }, await get(pics)).id}`;
      const glb = s.files.find((f) => f.name === 'model.glb'), tex = s.files.filter((f) => /^texture-/.test(f.name)), src = s.files.filter((f) => /^source\.(vforge|blend)$/.test(f.name)); if (!glb) throw new Error('This has no model in it'); const [main, textures, sources, pictures] = [await get([glb]), await get(tex), await get(src), await get(pics)];
      return `model-${d.models.add({ name: s.name, about: s.about, how: s.guide, tags: s.tags, file: s.file ?? s.name, by, share: id }, { glb: main[0], textures: tex.map((f, i) => ({ as: f.as ?? f.name, path: textures[i] })), sources: src.map((f, i) => ({ type: f.name.split('.').pop()!, path: sources[i] })), pictures }).id}`;
    },
    parcel(item: string): Parcel {
      const p = pack(item), words = [p.about.name, p.about.about, p.about.guide, ...('tags' in p.about ? p.about.tags! : [])].join('\n');
      return { files: p.files.map(({ label, size }) => ({ label, size })), bytes: p.files.reduce((n, f) => n + f.size, 0), personal: [...new Set(words.match(/[A-Za-z]:\\(?:[^\\"'`<>|\n]+\\)*[^\\\s"'`<>|]+|[\w.+-]+@[\w-]+\.[\w.]+/g) ?? [])].slice(0, 6) };
    },
    /** Starts sending; how far it is shows in list(). With a friend it goes to them only, and nobody looks at it first.
     * done says what went wrong, or nothing. waits: whoever asked hears it from there, so it is not kept for list(). */
    async share(item: string, friend?: { id: number; name: string }, waits = false): Promise<{ done: Promise<string> }> {
      signedIn(); const had = friend && [...known.values()].find((s) => s.direct && s.status === 'direct' && s.ref === pack(item).about.ref); if (friend && had) { await post(`/shares/${had.id}/people`, { person: friend.id }); d.changed(); return { done: Promise.resolve('') }; }
      if (sending && !sending.error) throw new Error('Something is being shared already. Wait until it is done.');
      const p = pack(item), now: Sending = sending = { item, ...(friend ? { person: friend.name } : {}), sent: 0, total: p.files.reduce((n, f) => n + f.size, 0), error: '' }; let id = '';
      try { id = ((await (await post('/shares', { ...p.about, ...(friend ? { direct: true } : {}), files: p.files.map(({ name, size, sha256, as }) => ({ name, size, sha256, as })) })).json()) as { id: string }).id; } catch (e) { sending = null; throw e; }
      d.changed();
      return { done: (async () => {
        let bad = ''; try {
          for (const f of p.files) { await call(`/shares/${id}/files/${f.name}`, { method: 'PUT', body: new Uint8Array(readFileSync(f.path)) }, 20 * 60_000); now.sent += f.size; d.changed(); }
          await post(`/shares/${id}/done`, friend ? { person: friend.id } : {}); sending = null;
        } catch (e: any) { if (waits) sending = null; else now.error = e.message; bad = e.message; await call(`/shares/${id}`, { method: 'DELETE' }).catch(() => {}); }
        d.changed(); return bad;
      })() };
    },
    clear() { if (sending?.error) sending = null; d.changed(); },
    async takeBack(id: string) { signedIn(); await call(`/shares/${find(id).id}`, { method: 'DELETE' }); forget(id); d.changed(); },
    /** An admin's answer. The reason is what the maker gets to read. */
    async decide(id: string, verdict: 'approve' | 'deny' | 'keep', note: string) { signedIn(); if (verdict === 'deny' && !note.trim()) throw new Error('Say why, so the maker knows what to change'); await post(`/shares/${find(id).id}/verdict`, { verdict, note }); if (verdict !== 'keep') forget(id); d.changed(); },
    /** A picture or the model, under the name the model knows it by. */
    async file(id: string, name: string) { const f = find(id).files.find((x) => (x.as ?? x.name) === name && !x.name.startsWith('source.')); if (!f) throw new Error('Not found'); return fetched(id, f); },
    async source(id: string) { const f = find(id).files.find((x) => x.name.startsWith('source.')); if (!f) throw new Error('It has no editable file'); return fetched(id, f); },
  };
}
