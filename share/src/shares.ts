// Uploading, and an admin's yes or no. An upload is seen by its owner and the admins only, until one of them approves it.
// Every file is announced with its size and fingerprint first and has to match, so what an admin looked at is what gets out.
import type { Env, User } from './index.ts';

interface FileInfo { name: string; size: number; sha256: string; /** What a texture is called next to the .glb. */ as?: string }
interface Share { id: string; user_id: number; ref: string; kind: 'model' | 'style'; name: string; about: string; guide: string; extra: string; files: string; bytes: number; status: string; note: string; created: number; decided: number | null }
export class Refused extends Error { status: number; constructor(message: string, status = 400) { super(message); this.status = status; } }

const MB = 1024 * 1024, DAY = 86_400_000;
export const LIMITS = { glb: 20 * MB, source: 60 * MB, picture: 6 * MB, texture: 10 * MB, share: 90 * MB, waiting: 5, perDay: 20, /** Stays under the 10 GB that Cloudflare gives for free. */ all: 9 * 1024 * MB };
const NAME = /^(?:model\.glb|source\.(?:vforge|blend)|picture-[1-8]\.(?:png|jpg)|texture-(?:[1-9]|1\d|20)\.(?:png|jpg))$/, ID = /^[a-f0-9]{24}$/;
const TYPES: Record<string, string> = { glb: 'model/gltf-binary', png: 'image/png', jpg: 'image/jpeg' };
const ext = (n: string) => n.split('.').pop()!, sort = (n: string) => n === 'model.glb' ? 'glb' : n.split(/[.-]/)[0] as 'source' | 'picture' | 'texture';
const words = (v: unknown, max: number, what: string, need = false) => { if (typeof v !== 'string') throw new Refused(`${what} is missing`); const t = v.trim(); if (need && !t) throw new Refused(`${what} is missing`); if (t.length > max) throw new Refused(`${what} is too long (at most ${max} characters)`); return t; };
const bucket = (env: Env, s: Share) => s.status === 'approved' ? env.MODELS : env.PENDING;
const get = (env: Env, id: string) => env.DB.prepare('SELECT * FROM shares WHERE id=?').bind(id).first<Share>();
const clear = (b: R2Bucket, s: Share) => b.delete((JSON.parse(s.files) as FileInfo[]).map((f) => `${s.id}/${f.name}`));

function announced(b: any): { kind: 'model' | 'style'; files: FileInfo[]; bytes: number } {
  const kind = b?.kind; if (kind !== 'model' && kind !== 'style') throw new Refused('Unknown kind');
  if (!Array.isArray(b.files) || b.files.length > 32) throw new Refused('Too many files');
  const files: FileInfo[] = b.files.map((f: any) => {
    if (typeof f?.name !== 'string' || !NAME.test(f.name)) throw new Refused('There is a file in it that cannot be shared'); const max = LIMITS[sort(f.name)];
    if (!Number.isInteger(f.size) || f.size < 1) throw new Refused('A file is empty'); if (f.size > max) throw new Refused(`${sort(f.name) === 'source' ? 'The editable file' : f.name} is ${(f.size / MB).toFixed(1)} MB. At most ${max / MB} MB can be shared.`);
    if (typeof f.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(f.sha256)) throw new Refused('A fingerprint is missing');
    if (sort(f.name) !== 'texture') return { name: f.name, size: f.size, sha256: f.sha256 };
    if (typeof f.as !== 'string' || !/^[\w -][\w .-]{0,99}\.(?:png|jpe?g)$/i.test(f.as)) throw new Refused('A texture has a name that cannot be shared'); return { name: f.name, size: f.size, sha256: f.sha256, as: f.as };
  });
  const beside = files.flatMap((f) => f.as ? [f.as.toLowerCase()] : []); if (new Set(beside).size !== beside.length || beside.some((n) => NAME.test(n))) throw new Refused('Two files in it have the same name');
  const has = (s: string) => files.filter((f) => sort(f.name) === s).length, bytes = files.reduce((n, f) => n + f.size, 0);
  if (new Set(files.map((f) => f.name)).size !== files.length) throw new Refused('A file is in it twice');
  if (kind === 'model' ? has('glb') !== 1 || has('source') < 1 : files.some((f) => sort(f.name) !== 'picture')) throw new Refused(kind === 'model' ? 'A model needs its .glb and its editable file' : 'Only pictures can go with a design choice');
  if (bytes > LIMITS.share) throw new Refused(`All of it together is ${(bytes / MB).toFixed(0)} MB. At most ${LIMITS.share / MB} MB can be shared.`);
  return { kind, files, bytes };
}

/** Looks inside just far enough to be sure a file is what its name says. */
async function looksRight(env: Env, key: string, f: FileInfo) {
  const part = async (offset: number, length: number) => new Uint8Array(await (await env.PENDING.get(key, { range: { offset, length: Math.min(length, f.size - offset) } }))!.arrayBuffer()), b = await part(0, 64), text = new TextDecoder('latin1').decode(b);
  switch (ext(f.name)) {
    case 'png': return b[0] === 0x89 && text.slice(1, 4) === 'PNG';
    case 'jpg': return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
    case 'blend': return text.startsWith('BLENDER') || (b[0] === 0x28 && b[1] === 0xb5 && b[2] === 0x2f && b[3] === 0xfd) || (b[0] === 0x1f && b[1] === 0x8b);
    case 'vforge': return /^\s*\{\s*"format"\s*:\s*"vertex-forge"/.test(text);
    case 'glb': {
      const v = new DataView(b.buffer); if (f.size < 20 || !text.startsWith('glTF') || v.getUint32(4, true) !== 2 || v.getUint32(8, true) !== f.size || v.getUint32(16, true) !== 0x4e4f534a) return false;
      const n = v.getUint32(12, true); if (n > 4 * MB || 20 + n > f.size) return false;
      let j: any; try { j = JSON.parse(new TextDecoder().decode(await part(20, n))); } catch { return false; }
      // A model may only point at textures lying next to it, never at a website or another folder.
      return [...(Array.isArray(j.buffers) ? j.buffers : []), ...(Array.isArray(j.images) ? j.images : [])].every((x) => x?.uri === undefined || (typeof x.uri === 'string' && (/^data:/.test(x.uri) || /^[\w -][\w %.-]*\.(?:png|jpe?g)$/i.test(x.uri))));
    }
  }
  return false;
}

const shown = (s: Share & { by?: string; by_way?: string }, mine = false) => ({ id: s.id, kind: s.kind, name: s.name, about: s.about, guide: s.guide, ...JSON.parse(s.extra), files: (JSON.parse(s.files) as FileInfo[]).map(({ name, size, sha256, as }) => ({ name, size, sha256, as })), bytes: s.bytes, status: s.status, note: s.note, created: s.created, decided: s.decided, ...(mine ? { ref: s.ref } : {}), ...(s.by !== undefined ? { by: s.by, way: s.by_way } : {}) });

async function create(env: Env, user: User, req: Request) {
  const b: any = await req.json().catch(() => null), { kind, files, bytes } = announced(b), now = Date.now(), id = [...crypto.getRandomValues(new Uint8Array(12))].map((x) => x.toString(16).padStart(2, '0')).join('');
  const roles = kind === 'style' ? ['modeler', 'scripter'].filter((r) => Array.isArray(b.roles) && b.roles.includes(r)) : [];
  const row = [id, user.id, words(b.ref, 200, 'The item', true), kind, words(b.name, 80, 'The name', true), words(b.about, 2000, 'The description'), words(b.guide, 20_000, 'How it is made', kind === 'style'), JSON.stringify(kind === 'style' ? { roles: roles.length ? roles : ['modeler'], careful: b.careful === true } : { file: words(b.file, 80, 'The name of the model', true).replace(/[^\w .-]/g, '_') }), JSON.stringify(files), bytes, now];
  // Uploads that were never finished make room again.
  for (const old of (await env.DB.prepare(`SELECT * FROM shares WHERE status='uploading' AND (created<? OR (user_id=? AND ref=?)) LIMIT 20`).bind(now - DAY, user.id, row[2]).all<Share>()).results) { await clear(env.PENDING, old); await env.DB.prepare(`DELETE FROM shares WHERE id=? AND status='uploading'`).bind(old.id).run(); }
  // Counted and added in one step, so many at once cannot get past the limits.
  const r = await env.DB.prepare(`INSERT INTO shares(id, user_id, ref, kind, name, about, guide, extra, files, bytes, created) SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11
    WHERE (SELECT count(*) FROM shares WHERE user_id=?2 AND status IN ('uploading','pending')) < ?12 AND (SELECT count(*) FROM shares WHERE user_id=?2 AND created>?13) < ?14
      AND (SELECT coalesce(sum(bytes),0) FROM shares WHERE status IN ('uploading','pending','approved')) + ?10 <= ?15 AND NOT EXISTS (SELECT 1 FROM shares WHERE user_id=?2 AND ref=?3 AND status IN ('pending','approved'))`)
    .bind(...row, LIMITS.waiting, now - DAY, LIMITS.perDay, LIMITS.all).run();
  if (!r.meta.changes) {
    if (await env.DB.prepare(`SELECT 1 FROM shares WHERE user_id=? AND ref=? AND status IN ('pending','approved')`).bind(user.id, row[2]).first()) throw new Refused('You already shared this. Take it back first if you want to share a new version.');
    const n = await env.DB.prepare(`SELECT count(*) n FROM shares WHERE user_id=? AND status IN ('uploading','pending')`).bind(user.id).first<{ n: number }>();
    throw new Refused(n!.n >= LIMITS.waiting ? `You have ${LIMITS.waiting} things waiting for approval. Share more after an admin has looked at them.` : 'Sharing is full for today. Try again tomorrow.', 429);
  }
  return { id };
}
async function put(env: Env, user: User, s: Share, name: string, req: Request) {
  if (s.user_id !== user.id || s.status !== 'uploading') throw new Refused('Not found', 404);
  const f = (JSON.parse(s.files) as FileInfo[]).find((x) => x.name === name); if (!f) throw new Refused('Not found', 404);
  if (Number(req.headers.get('Content-Length')) !== f.size || !req.body) throw new Refused('The file has another size than announced');
  const key = `${s.id}/${name}`;
  try { await env.PENDING.put(key, req.body, { sha256: f.sha256, httpMetadata: { contentType: TYPES[ext(name)] ?? 'application/octet-stream' } }); } catch { throw new Refused('The file did not arrive in one piece. Try again.'); }
  if (!await looksRight(env, key, f)) { await env.PENDING.delete(key); throw new Refused(`${name} is not a file that can be shared`); }
  return {};
}
async function finish(env: Env, user: User, s: Share) {
  if (s.user_id !== user.id || s.status !== 'uploading') throw new Refused('Not found', 404);
  for (const f of JSON.parse(s.files) as FileInfo[]) if ((await env.PENDING.head(`${s.id}/${f.name}`))?.size !== f.size) throw new Refused('Not all files have arrived. Try again.');
  await env.DB.prepare(`UPDATE shares SET status='pending' WHERE id=? AND status='uploading'`).bind(s.id).run(); return {};
}
/** Taken back by its owner: gone from here, whatever it was. */
async function takeBack(env: Env, user: User, s: Share) {
  if (s.user_id !== user.id) throw new Refused('Not found', 404);
  if (s.status === 'denied' || s.status === 'removed') return {}; // the answer stays, so the same thing is not looked at again and again
  await env.DB.prepare('DELETE FROM shares WHERE id=? AND user_id=?').bind(s.id, user.id).run(); await clear(env.PENDING, s); await clear(env.MODELS, s); return {};
}
async function decide(env: Env, admin: User, s: Share, req: Request) {
  const b: any = await req.json().catch(() => null), note = words(b?.note ?? '', 500, 'The reason'), files = JSON.parse(s.files) as FileInfo[], set = (status: string, from: string) => env.DB.prepare('UPDATE shares SET status=?, note=?, decided=?, decided_by=? WHERE id=? AND status=?').bind(status, note, Date.now(), admin.id, s.id, from).run();
  if (b?.verdict === 'approve' && s.status === 'pending') {
    for (const f of files) { const o = await env.PENDING.get(`${s.id}/${f.name}`); if (!o) throw new Refused('A file of it is missing. Deny it, so it can be shared again.'); await env.MODELS.put(`${s.id}/${f.name}`, o.body, { sha256: f.sha256, httpMetadata: o.httpMetadata }); }
    if (!(await set('approved', 'pending')).meta.changes) { await clear(env.MODELS, s); throw new Refused('It was taken back or decided in the meantime', 409); } await clear(env.PENDING, s); return {};
  }
  if (b?.verdict === 'deny' && ['pending', 'approved'].includes(s.status)) {
    if (!note) throw new Refused('Say why, so the maker knows what to change'); if (!(await set(s.status === 'approved' ? 'removed' : 'denied', s.status)).meta.changes) throw new Refused('It was taken back or decided in the meantime', 409); await clear(env.PENDING, s); await clear(env.MODELS, s); return {};
  }
  throw new Refused('It was already decided', 409);
}

/** Everything under /shares. user is signed in; admin says whether they may decide. */
export async function shares(env: Env, req: Request, url: URL, user: User, admin: boolean): Promise<unknown> {
  const at = `${req.method} ${url.pathname}`;
  if (at === 'POST /shares') return create(env, user, req);
  if (at === 'GET /shares/mine') return { items: (await env.DB.prepare(`SELECT * FROM shares WHERE user_id=? AND status<>'uploading' ORDER BY created DESC LIMIT 200`).bind(user.id).all<Share>()).results.map((s) => shown(s, true)) };
  if (at === 'GET /shares/waiting' || at === 'GET /shares/approved') { if (!admin) throw new Refused('Only for admins', 403); return { items: (await env.DB.prepare(`SELECT s.*, u.name by, u.provider by_way FROM shares s JOIN users u ON u.id=s.user_id WHERE s.status=? ORDER BY ${at.endsWith('waiting') ? 's.created' : 's.decided DESC'} LIMIT 200`).bind(at.endsWith('waiting') ? 'pending' : 'approved').all<Share & { by: string; by_way: string }>()).results.map((s) => shown(s)) }; }
  const [, id, rest, name] = url.pathname.match(/^\/shares\/([^/]+)(?:\/(done|verdict|files)(?:\/([^/]+))?)?$/) ?? []; const s = id && ID.test(id) ? await get(env, id) : null; if (!s) throw new Refused('Not found', 404);
  if (req.method === 'PUT' && rest === 'files' && name) return put(env, user, s, name, req);
  if (req.method === 'POST' && rest === 'done' && !name) return finish(env, user, s);
  if (req.method === 'DELETE' && !rest) return takeBack(env, user, s);
  if (req.method === 'POST' && rest === 'verdict' && !name) { if (!admin) throw new Refused('Only for admins', 403); return decide(env, user, s, req); }
  if (req.method === 'GET' && rest === 'files' && name && NAME.test(name) && (admin || s.user_id === user.id)) {
    const o = await bucket(env, s).get(`${s.id}/${name}`); if (!o) throw new Refused('Not found', 404);
    return new Response(o.body, { headers: { 'Content-Type': TYPES[ext(name)] ?? 'application/octet-stream', 'Content-Length': String(o.size), 'Content-Disposition': 'attachment', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
  }
  throw new Refused('Not found', 404);
}
