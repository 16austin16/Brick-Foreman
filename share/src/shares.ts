// Uploading, and an admin's yes or no. An upload is seen by its owner and the admins only, until one of them approves it for everyone.
// Something shared with friends is seen by them and its owner only; an admin may look once one of them reports it.
// Every file is announced with its size and fingerprint first and has to match, so what an admin looked at is what gets out.
import type { Env, User } from './index.ts';

interface FileInfo { name: string; size: number; sha256: string; /** What a texture is called next to the .glb. */ as?: string }
interface Share { id: string; user_id: number; ref: string; kind: 'model' | 'style'; name: string; about: string; guide: string; extra: string; files: string; bytes: number; status: string; note: string; created: number; decided: number | null; direct: number }
interface Person { id: number; name: string; handle: string | null; way: string }
export class Refused extends Error { status: number; constructor(message: string, status = 400) { super(message); this.status = status; } }

const MB = 1024 * 1024, DAY = 86_400_000;
export const LIMITS = { glb: 20 * MB, source: 60 * MB, picture: 6 * MB, texture: 10 * MB, share: 90 * MB, waiting: 5, perDay: 20, /** For friends: people for one thing, people in a day, and MB of one maker at the same time. */ people: 20, sends: 60, direct: 500 * MB, /** Stays under the 10 GB that Cloudflare gives for free. */ all: 9 * 1024 * MB };
/** How much a person may share. Admins look at uploads anyway, so for them only the size of a file and the space there is count. */
const allowed = (admin: boolean) => admin ? { waiting: 1e6, perDay: 1e6, people: 1e6, sends: 1e6, direct: LIMITS.all } : LIMITS;
const NAME = /^(?:model\.glb|source\.(?:vforge|blend)|picture-[1-8]\.(?:png|jpg)|texture-(?:[1-9]|1\d|20)\.(?:png|jpg))$/, ID = /^[a-f0-9]{24}$/;
const TYPES: Record<string, string> = { glb: 'model/gltf-binary', png: 'image/png', jpg: 'image/jpeg' };
const ext = (n: string) => n.split('.').pop()!, sort = (n: string) => n === 'model.glb' ? 'glb' : n.split(/[.-]/)[0] as 'source' | 'picture' | 'texture';
const words = (v: unknown, max: number, what: string, need = false) => { if (typeof v !== 'string') throw new Refused(`${what} is missing`); const t = v.trim(); if (need && !t) throw new Refused(`${what} is missing`); if (t.length > max) throw new Refused(`${what} is too long (at most ${max} characters)`); return t; };
/** Words to find a model by. */
const tags = (v: unknown) => [...new Set((Array.isArray(v) ? v.slice(0, 50) : []).filter((x) => typeof x === 'string').map((x: string) => x.slice(0, 100).toLowerCase().replace(/[^\p{L}\p{N} -]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 30).trim()).filter(Boolean))].slice(0, 12);
const bucket = (env: Env, s: Share) => s.status === 'approved' ? env.MODELS : env.PENDING;
const some = (n: number) => Array.from({ length: n }, () => '?').join(',');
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

const shown = (s: Share & { by?: string; by_way?: string }, mine = false) => ({ id: s.id, kind: s.kind, name: s.name, about: s.about, guide: s.guide, ...JSON.parse(s.extra), files: (JSON.parse(s.files) as FileInfo[]).map(({ name, size, sha256, as }) => ({ name, size, sha256, as })), bytes: s.bytes, status: s.status, note: s.note, created: s.created, decided: s.decided, ...(mine ? { ref: s.ref, direct: !!s.direct } : {}), ...(s.by !== undefined ? { by: s.by, way: s.by_way } : {}) });

async function create(env: Env, user: User, req: Request, admin: boolean) {
  const most = allowed(admin), b: any = await req.json().catch(() => null), { kind, files, bytes } = announced(b), direct = b.direct === true ? 1 : 0, now = Date.now(), id = [...crypto.getRandomValues(new Uint8Array(12))].map((x) => x.toString(16).padStart(2, '0')).join('');
  const roles = kind === 'style' ? ['modeler', 'scripter'].filter((r) => Array.isArray(b.roles) && b.roles.includes(r)) : [];
  const row = [id, user.id, words(b.ref, 200, 'The item', true), kind, words(b.name, 80, 'The name', true), words(b.about, 2000, 'The description'), words(b.guide, 20_000, 'How it is made', kind === 'style'), JSON.stringify(kind === 'style' ? { roles: roles.length ? roles : ['modeler'], careful: b.careful === true } : { file: words(b.file, 80, 'The name of the model', true).replace(/[^\w .-]/g, '_'), tags: tags(b.tags) }), JSON.stringify(files), bytes, now, direct];
  // Uploads that were never finished make room again.
  for (const old of (await env.DB.prepare(`SELECT * FROM shares WHERE status='uploading' AND (created<? OR (user_id=? AND ref=?)) LIMIT 20`).bind(now - DAY, user.id, row[2]).all<Share>()).results) { await clear(env.PENDING, old); await env.DB.prepare(`DELETE FROM shares WHERE id=? AND status='uploading'`).bind(old.id).run(); }
  // Counted and added in one step, so many at once cannot get past the limits.
  const r = await env.DB.prepare(`INSERT INTO shares(id, user_id, ref, kind, name, about, guide, extra, files, bytes, created, direct) SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12
    WHERE (SELECT count(*) FROM shares WHERE user_id=?2 AND status IN ('uploading','pending')) < ?13 AND (SELECT count(*) FROM shares WHERE user_id=?2 AND created>?14) < ?15
      AND (SELECT coalesce(sum(bytes),0) FROM shares WHERE status IN ('uploading','pending','approved','direct')) + ?10 <= ?16 AND (?12=0 OR (SELECT coalesce(sum(bytes),0) FROM shares WHERE user_id=?2 AND direct=1 AND status IN ('uploading','direct')) + ?10 <= ?17)
      AND NOT EXISTS (SELECT 1 FROM shares WHERE user_id=?2 AND ref=?3 AND direct=?12 AND status IN ('pending','approved','direct'))`)
    .bind(...row, most.waiting, now - DAY, most.perDay, LIMITS.all, most.direct).run();
  if (!r.meta.changes) {
    if (await env.DB.prepare(`SELECT 1 FROM shares WHERE user_id=? AND ref=? AND direct=? AND status IN ('pending','approved','direct')`).bind(user.id, row[2], direct).first()) throw new Refused('You already shared this. Take it back first if you want to share a new version.');
    const all = await env.DB.prepare(`SELECT coalesce(sum(bytes),0) n FROM shares WHERE status IN ('uploading','pending','approved','direct')`).first<{ n: number }>(); if (all!.n + bytes > LIMITS.all) throw new Refused('There is no space left for shared things. Something has to be taken back or taken down first.', 429);
    const own = await env.DB.prepare(`SELECT coalesce(sum(bytes),0) n FROM shares WHERE user_id=? AND direct=1 AND status IN ('uploading','direct')`).bind(user.id).first<{ n: number }>(); if (direct && own!.n + bytes > most.direct) throw new Refused(`You can have ${most.direct / MB} MB shared with friends at the same time. Stop sharing something first.`, 429);
    const n = await env.DB.prepare(`SELECT count(*) n FROM shares WHERE user_id=? AND status IN ('uploading','pending')`).bind(user.id).first<{ n: number }>();
    throw new Refused(n!.n >= most.waiting ? `You have ${most.waiting} things waiting for approval. Share more after an admin has looked at them.` : `You can share ${most.perDay} things in a day. Try again tomorrow.`, 429);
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
async function finish(env: Env, user: User, s: Share, req: Request, admin: boolean) {
  if (s.user_id !== user.id || s.status !== 'uploading') throw new Refused('Not found', 404);
  for (const f of JSON.parse(s.files) as FileInfo[]) if ((await env.PENDING.head(`${s.id}/${f.name}`))?.size !== f.size) throw new Refused('Not all files have arrived. Try again.');
  if (s.direct) { const b: any = await req.json().catch(() => null); await send(env, user, s, b?.person, admin); }
  await env.DB.prepare(`UPDATE shares SET status=? WHERE id=? AND status='uploading'`).bind(s.direct ? 'direct' : 'pending', s.id).run(); return {};
}
/** Gives one person something. Whoever blocked the maker looks the same as somebody who is not here. */
async function send(env: Env, user: User, s: Share, person: unknown, admin: boolean) {
  const most = allowed(admin);
  if (!Number.isInteger(person) || !await env.DB.prepare('SELECT 1 FROM users u WHERE u.id=? AND u.id<>? AND u.banned=0 AND NOT EXISTS (SELECT 1 FROM blocks WHERE user_id=u.id AND blocked=?)').bind(person, user.id, user.id).first()) throw new Refused('This person is not here any more', 404);
  if (await env.DB.prepare('SELECT 1 FROM sent WHERE share_id=? AND user_id=?').bind(s.id, person).first()) return;
  const now = Date.now(), r = await env.DB.prepare('INSERT OR IGNORE INTO sent(share_id, user_id, created) SELECT ?1,?2,?3 WHERE (SELECT count(*) FROM sent WHERE share_id=?1) < ?4 AND (SELECT count(*) FROM sent x JOIN shares s ON s.id=x.share_id WHERE s.user_id=?5 AND x.created>?6) < ?7')
    .bind(s.id, person, now, most.people, user.id, now - DAY, most.sends).run(); if (!r.meta.changes) throw new Refused(`One thing can be shared with ${most.people} people, and you can share with friends ${most.sends} times in a day.`, 429);
}
const wipe = async (env: Env, s: Share) => { await env.DB.batch(['sent', 'reports'].map((t) => env.DB.prepare(`DELETE FROM ${t} WHERE share_id=?`).bind(s.id))); await clear(env.PENDING, s); await clear(env.MODELS, s); };
const given = (env: Env, user: User, s: Share) => env.DB.prepare('SELECT 1 FROM sent WHERE share_id=? AND user_id=?').bind(s.id, user.id).first(), reported = (env: Env, s: Share) => env.DB.prepare('SELECT 1 FROM reports WHERE share_id=?').bind(s.id).first();
/** Taken back by its owner: gone from here, whatever it was. */
async function takeBack(env: Env, user: User, s: Share) {
  if (s.user_id !== user.id) throw new Refused('Not found', 404);
  if (s.status === 'denied' || s.status === 'removed') return {}; // the answer stays, so the same thing is not looked at again and again
  await env.DB.prepare('DELETE FROM shares WHERE id=? AND user_id=?').bind(s.id, user.id).run(); await wipe(env, s); return {};
}
async function decide(env: Env, admin: User, s: Share, req: Request) {
  const b: any = await req.json().catch(() => null), note = words(b?.note ?? '', 500, 'The reason'), files = JSON.parse(s.files) as FileInfo[], set = (status: string, from: string) => env.DB.prepare('UPDATE shares SET status=?, note=?, decided=?, decided_by=? WHERE id=? AND status=?').bind(status, note, Date.now(), admin.id, s.id, from).run();
  if (b?.verdict === 'approve' && s.status === 'pending') {
    for (const f of files) { const o = await env.PENDING.get(`${s.id}/${f.name}`); if (!o) throw new Refused('A file of it is missing. Deny it, so it can be shared again.'); await env.MODELS.put(`${s.id}/${f.name}`, o.body, { sha256: f.sha256, httpMetadata: o.httpMetadata }); }
    if (!(await set('approved', 'pending')).meta.changes) { await clear(env.MODELS, s); throw new Refused('It was taken back or decided in the meantime', 409); } await clear(env.PENDING, s); return {};
  }
  if (b?.verdict === 'keep' && ['approved', 'direct'].includes(s.status)) { await env.DB.prepare('DELETE FROM reports WHERE share_id=?').bind(s.id).run(); return {}; }
  if (b?.verdict === 'deny' && (['pending', 'approved'].includes(s.status) || (s.status === 'direct' && await reported(env, s)))) {
    if (!note) throw new Refused('Say why, so the maker knows what to change'); if (!(await set(s.status === 'pending' ? 'denied' : 'removed', s.status)).meta.changes) throw new Refused('It was taken back or decided in the meantime', 409); await wipe(env, s); return {};
  }
  throw new Refused('It was already decided', 409);
}

const file = async (env: Env, s: Share, name: string) => {
  const o = await bucket(env, s).get(`${s.id}/${name}`); if (!o) throw new Refused('Not found', 404);
  return new Response(o.body, { headers: { 'Content-Type': TYPES[ext(name)] ?? 'application/octet-stream', 'Content-Length': String(o.size), 'Content-Disposition': 'attachment', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
};
/** A file of something approved, for anybody. Null: not one of those. */
export async function openFile(env: Env, url: URL): Promise<Response | null> {
  const [, id, name] = url.pathname.match(/^\/shares\/([^/]+)\/files\/([^/]+)$/) ?? []; if (!id || !ID.test(id) || !NAME.test(name)) return null;
  const s = await get(env, id); return s?.status === 'approved' ? file(env, s, name) : null;
}
const PAGE = 48;
/** What everybody may see, newest first. No account needed. */
export async function browse(env: Env, url: URL) {
  const find = (url.searchParams.get('find') ?? '').trim().slice(0, 60), kind = url.searchParams.get('kind') ?? '', before = url.searchParams.get('before') ?? '', [, at, id] = before.match(/^(\d{1,15})-([a-f0-9]{24})$/) ?? []; if (before && !id) throw new Refused('That cannot be shown');
  const looked = find.split(/\s+/).filter(Boolean).slice(0, 8); // every word has to be there, in any order. SQLite's lower() only knows A to Z, so each is looked for both ways
  const rows = (await env.DB.prepare(`SELECT s.*, u.name by, u.provider by_way FROM shares s JOIN users u ON u.id=s.user_id WHERE s.status='approved' AND u.banned=0 AND (?1='' OR s.kind=?1) AND (?2=0 OR s.decided<?2 OR (s.decided=?2 AND s.id<?3))${looked.map((_, i) => { const text = `lower(s.name || ' ' || s.about || ' ' || u.name || ' ' || coalesce(json_extract(s.extra, '$.tags'), ''))`; return ` AND (instr(${text}, ?${i * 2 + 5})>0 OR instr(${text}, lower(?${i * 2 + 6}))>0)`; }).join('')} ORDER BY s.decided DESC, s.id DESC LIMIT ?4`)
    .bind(kind, Number(at) || 0, id ?? '', PAGE + 1, ...looked.flatMap((w) => [w.toLowerCase(), w])).all<Share & { by: string; by_way: string }>()).results, page = rows.slice(0, PAGE), last = page.at(-1); return { items: page.map((s) => ({ ...shown(s), note: '' })), next: rows.length > PAGE && last ? `${last.decided}-${last.id}` : null };
}
/** Finding somebody by the exact name they sign in with, and who may not send anything. */
export async function people(env: Env, req: Request, url: URL, user: User): Promise<unknown> {
  const at = `${req.method} ${url.pathname}`;
  if (at === 'GET /people') {
    const name = words(url.searchParams.get('name') ?? '', 60, 'The username', true).replace(/^@/, '');
    return { people: (await env.DB.prepare('SELECT u.id, u.name, u.handle, u.provider way FROM users u WHERE u.handle=? COLLATE NOCASE AND u.id<>? AND u.banned=0 AND NOT EXISTS (SELECT 1 FROM blocks WHERE user_id=u.id AND blocked=?) LIMIT 5').bind(name, user.id, user.id).all<Person>()).results };
  }
  if (at === 'GET /blocks') return { people: (await env.DB.prepare('SELECT u.id, u.name, u.handle, u.provider way FROM blocks b JOIN users u ON u.id=b.blocked WHERE b.user_id=? ORDER BY b.created DESC LIMIT 200').bind(user.id).all<Person>()).results };
  const [, id] = at.match(/^DELETE \/blocks\/(\d{1,12})$/) ?? []; if (id) { await env.DB.prepare('DELETE FROM blocks WHERE user_id=? AND blocked=?').bind(user.id, Number(id)).run(); return {}; }
  throw new Refused('Not found', 404);
}
const SEEN = `SELECT s.*, u.name by, u.provider by_way FROM shares s JOIN users u ON u.id=s.user_id`;

/** Everything under /shares. user is signed in; admin says whether they may decide. */
export async function shares(env: Env, req: Request, url: URL, user: User, admin: boolean): Promise<unknown> {
  const at = `${req.method} ${url.pathname}`;
  if (at === 'POST /shares') return create(env, user, req, admin);
  if (at === 'GET /shares/mine') {
    const list = (await env.DB.prepare(`SELECT * FROM shares WHERE user_id=? AND status<>'uploading' ORDER BY created DESC LIMIT 1000`).bind(user.id).all<Share>()).results, to = (await env.DB.prepare(`SELECT x.share_id, u.id, u.name, u.handle, u.provider way FROM sent x JOIN shares s ON s.id=x.share_id JOIN users u ON u.id=x.user_id WHERE s.user_id=? ORDER BY x.created`).bind(user.id).all<Person & { share_id: string }>()).results;
    return { items: list.map((s) => ({ ...shown(s, true), ...(s.direct ? { to: to.filter((x) => x.share_id === s.id).map(({ share_id: _, ...p }) => p) } : {}) })) };
  }
  if (at === 'GET /shares/with-me') return { items: (await env.DB.prepare(`${SEEN} JOIN sent x ON x.share_id=s.id WHERE x.user_id=? AND s.status='direct' AND u.banned=0 ORDER BY x.created DESC LIMIT 200`).bind(user.id).all<Share & { by: string; by_way: string }>()).results.map((s) => ({ ...shown(s), note: '' })) };
  if (at === 'GET /shares/reported') { if (!admin) throw new Refused('Only for admins', 403); const list = (await env.DB.prepare(`${SEEN} WHERE s.status IN ('approved','direct') AND EXISTS (SELECT 1 FROM reports WHERE share_id=s.id) LIMIT 100`).all<Share & { by: string; by_way: string }>()).results, why = list.length ? (await env.DB.prepare(`SELECT r.share_id, r.note, u.name by FROM reports r JOIN users u ON u.id=r.user_id WHERE r.share_id IN (${some(list.length)}) ORDER BY r.created`).bind(...list.map((s) => s.id)).all<{ share_id: string; note: string; by: string }>()).results : []; return { items: list.map((s) => ({ ...shown(s), reports: why.filter((x) => x.share_id === s.id).map(({ note, by }) => ({ note, by })) })) }; }
  if (at === 'GET /shares/waiting' || at === 'GET /shares/approved') { if (!admin) throw new Refused('Only for admins', 403); return { items: (await env.DB.prepare(`SELECT s.*, u.name by, u.provider by_way FROM shares s JOIN users u ON u.id=s.user_id WHERE s.status=? ORDER BY ${at.endsWith('waiting') ? 's.created' : 's.decided DESC'} LIMIT 1000`).bind(at.endsWith('waiting') ? 'pending' : 'approved').all<Share & { by: string; by_way: string }>()).results.map((s) => shown(s)) }; }
  const [, id, rest, name] = url.pathname.match(/^\/shares\/([^/]+)(?:\/(done|verdict|files|people|with-me|block|report)(?:\/([^/]+))?)?$/) ?? []; const s = id && ID.test(id) ? await get(env, id) : null; if (!s) throw new Refused('Not found', 404);
  if (req.method === 'PUT' && rest === 'files' && name) return put(env, user, s, name, req);
  if (req.method === 'POST' && rest === 'done' && !name) return finish(env, user, s, req, admin);
  if (req.method === 'DELETE' && !rest) return takeBack(env, user, s);
  if (req.method === 'POST' && rest === 'verdict' && !name) { if (!admin) throw new Refused('Only for admins', 403); return decide(env, user, s, req); }
  if (rest === 'people' && s.user_id === user.id && s.status === 'direct') {
    if (req.method === 'POST' && !name) { const b: any = await req.json().catch(() => null); await send(env, user, s, b?.person, admin); return {}; }
    if (req.method === 'DELETE' && name && /^\d{1,12}$/.test(name)) { await env.DB.prepare('DELETE FROM sent WHERE share_id=? AND user_id=?').bind(s.id, Number(name)).run(); if (!await env.DB.prepare('SELECT 1 FROM sent WHERE share_id=?').bind(s.id).first()) await takeBack(env, user, s); return {}; }
  }
  if (req.method === 'POST' && rest === 'report' && !name && s.user_id !== user.id && (s.status === 'approved' || (s.status === 'direct' && await given(env, user, s)))) { const b: any = await req.json().catch(() => null), note = words(b?.note ?? '', 500, 'What is wrong', true); await env.DB.prepare('INSERT INTO reports(share_id, user_id, note, created) VALUES(?,?,?,?) ON CONFLICT DO UPDATE SET note=excluded.note').bind(s.id, user.id, note, Date.now()).run(); return {}; }
  // Out of the list of the one who got it. The last one to let go frees its space.
  const drop = async (from: string, ...v: unknown[]) => { const gone = (await env.DB.prepare(`SELECT s.* FROM shares s JOIN sent x ON x.share_id=s.id WHERE x.user_id=? AND ${from}`).bind(user.id, ...v).all<Share>()).results; await env.DB.prepare(`DELETE FROM sent WHERE user_id=? AND share_id IN (SELECT s.id FROM shares s WHERE ${from})`).bind(user.id, ...v).run(); for (const x of gone) if (!await env.DB.prepare('SELECT 1 FROM sent WHERE share_id=?').bind(x.id).first() && !await reported(env, x)) { await env.DB.prepare(`DELETE FROM shares WHERE id=? AND status='direct'`).bind(x.id).run(); await wipe(env, x); } return {}; };
  if (req.method === 'DELETE' && rest === 'with-me' && !name && await given(env, user, s)) return drop('s.id=?', s.id);
  if (req.method === 'POST' && rest === 'block' && !name && await given(env, user, s)) { await env.DB.prepare('INSERT OR IGNORE INTO blocks(user_id, blocked, created) VALUES(?,?,?)').bind(user.id, s.user_id, Date.now()).run(); return drop('s.user_id=? AND s.direct=1', s.user_id); }
  if (req.method === 'GET' && rest === 'files' && name && NAME.test(name) && (s.user_id === user.id || (s.direct ? s.status === 'direct' && (await given(env, user, s) || (admin && await reported(env, s))) : admin))) return file(env, s, name);
  throw new Refused('Not found', 404);
}
