// Sharing something from the library, and an admin's look at what others shared. The service's side is share/src/shares.ts.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import type { Models } from './models.ts';
import type { ShareUser } from './share.ts';
import type { Styles } from './styles.ts';

export interface SharedFile { name: string; size: number; sha256: string; as?: string }
export interface Shared { id: string; kind: 'model' | 'style'; name: string; about: string; guide: string; roles?: ('modeler' | 'scripter')[]; careful?: boolean; file?: string; files: SharedFile[]; bytes: number; status: 'pending' | 'approved' | 'denied' | 'removed'; /** Why an admin said no. */ note: string; created: number; ref?: string; by?: string; way?: string }
export interface Sending { item: string; sent: number; total: number; error: string }
/** What would be sent, for the owner to see first. */
export interface Parcel { files: { label: string; size: number }[]; bytes: number; /** Places in the text that look like they are about the owner's PC. */ personal: string[] }
interface Ask { (path: string, o?: RequestInit, pass?: string, patience?: number): Promise<Response> }

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const picture = (b: Buffer) => b.subarray(1, 4).toString('latin1') === 'PNG' ? 'png' : b[0] === 0xff && b[1] === 0xd8 ? 'jpg' : null;
/** The pictures a .glb needs beside it. */
function textures(glb: Buffer): string[] {
  if (glb.toString('latin1', 0, 4) !== 'glTF' || glb.length < 20) throw new Error('The model\'s file is damaged');
  const j = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)));
  return [...new Set<string>((j.images ?? []).map((x: any) => x.uri).filter((u: unknown) => typeof u === 'string' && !u.startsWith('data:')).map((u: string) => decodeURIComponent(u)))];
}
const LABEL: Record<string, string> = { glb: 'The model', vforge: 'Editable Vertex Forge file', blend: 'Editable Blender file' };

export function uploads(d: { ask: Ask; user: () => ShareUser | null; models: Models; styles: Styles; /** Where files of others are kept while an admin looks at them. */ dir: string; changed: () => void }) {
  let sending: Sending | null = null, known = new Map<string, Shared>();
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
    pictures(m.pictures, (n) => d.models.picture(id, n)); return { files, about: { kind, ref: `${item}@${m.created}`, name: m.name, about: m.about, guide: m.how, file: m.file } };
  }
  const signedIn = () => { if (!d.user()) throw new Error('Sign in under Settings first'); }, find = (id: string) => { const s = known.get(id); if (!s) throw new Error('This is not here any more'); return s; };
  const forget = (id: string) => { known.delete(id); rmSync(join(d.dir, id), { recursive: true, force: true }); };
  /** One file of something shared, kept here once it is what the service said it is. */
  async function fetched(id: string, f: SharedFile, as = f.as ?? f.name) {
    const to = join(d.dir, id, as); if (existsSync(to) && statSync(to).size === f.size) return to;
    const b = Buffer.from(await (await call(`/shares/${id}/files/${f.name}`, {}, 5 * 60_000)).arrayBuffer()); if (sha(b) !== f.sha256) throw new Error('A file did not arrive in one piece. Try again.');
    mkdirSync(join(d.dir, id), { recursive: true }); const part = `${to}.${Math.random().toString(36).slice(2)}.part`; writeFileSync(part, b); renameSync(part, to); return to;
  }
  return {
    async list(): Promise<{ signedIn: boolean; admin: boolean; sending: Sending | null; mine: Shared[]; waiting: Shared[]; /** For admins: everything that is public now. */ approved: Shared[] }> {
      const u = d.user(); if (!u) { known = new Map(); return { signedIn: false, admin: false, sending: null, mine: [], waiting: [], approved: [] }; }
      const get = async (path: string) => ((await (await call(path)).json()) as { items: Shared[] }).items, [mine, waiting, approved] = await Promise.all([get('/shares/mine'), u.admin ? get('/shares/waiting') : [], u.admin ? get('/shares/approved') : []]);
      known = new Map([...approved, ...waiting, ...mine].map((s) => [s.id, s])); return { signedIn: true, admin: u.admin, sending, mine, waiting, approved };
    },
    parcel(item: string): Parcel {
      const p = pack(item), words = [p.about.name, p.about.about, p.about.guide].join('\n');
      return { files: p.files.map(({ label, size }) => ({ label, size })), bytes: p.files.reduce((n, f) => n + f.size, 0), personal: [...new Set(words.match(/[A-Za-z]:\\(?:[^\\"'`<>|\n]+\\)*[^\\\s"'`<>|]+|[\w.+-]+@[\w-]+\.[\w.]+/g) ?? [])].slice(0, 6) };
    },
    /** Starts sending; how far it is shows in list(). */
    async share(item: string) {
      signedIn(); if (sending && !sending.error) throw new Error('Something is being shared already. Wait until it is done.');
      const p = pack(item), now = sending = { item, sent: 0, total: p.files.reduce((n, f) => n + f.size, 0), error: '' }; let id = '';
      try { id = ((await (await post('/shares', { ...p.about, files: p.files.map(({ name, size, sha256, as }) => ({ name, size, sha256, as })) })).json()) as { id: string }).id; } catch (e) { sending = null; throw e; }
      d.changed();
      return { done: (async () => {
        try {
          for (const f of p.files) { await call(`/shares/${id}/files/${f.name}`, { method: 'PUT', body: new Uint8Array(readFileSync(f.path)) }, 20 * 60_000); now.sent += f.size; d.changed(); }
          await post(`/shares/${id}/done`); sending = null;
        } catch (e: any) { now.error = e.message; await call(`/shares/${id}`, { method: 'DELETE' }).catch(() => {}); }
        d.changed();
      })() };
    },
    clear() { if (sending?.error) sending = null; d.changed(); },
    async takeBack(id: string) { signedIn(); await call(`/shares/${find(id).id}`, { method: 'DELETE' }); forget(id); d.changed(); },
    /** An admin's answer. The reason is what the maker gets to read. */
    async decide(id: string, verdict: 'approve' | 'deny', note: string) { signedIn(); if (verdict === 'deny' && !note.trim()) throw new Error('Say why, so the maker knows what to change'); await post(`/shares/${find(id).id}/verdict`, { verdict, note }); forget(id); d.changed(); },
    /** A picture or the model, under the name the model knows it by. */
    async file(id: string, name: string) { const f = find(id).files.find((x) => (x.as ?? x.name) === name && !x.name.startsWith('source.')); if (!f) throw new Error('Not found'); return fetched(id, f); },
    async source(id: string) { const f = find(id).files.find((x) => x.name.startsWith('source.')); if (!f) throw new Error('It has no editable file'); return fetched(id, f); },
  };
}
