// Friends who linked their apps, so each can look at the other's games. The service knows who is linked with whom and passes on what their two apps
// send each other. That is locked between the two (server/tunnel.ts in the project): it cannot be read here, and nothing of it is kept.
// What a friend may see is decided by the app of the one who owns it.
import { DurableObject } from 'cloudflare:workers';
import type { Env, User } from './index.ts';
import { mayPhone } from './phone.ts';
import { Refused } from './shares.ts';

const MOST = 200 * 1024, PER_MINUTE = 6000, LINKS = 20, KEY = /^[\w-]{87}$/; // a P-256 point in base64url
interface Row { id: number; a: number; b: number; a_key: string; b_key: string | null }

/** Where the two apps of one link meet, one socket each. */
export class Pair extends DurableObject<Env> {
  private counts = new Map<WebSocket, { since: number; n: number }>();
  constructor(ctx: DurableObjectState, env: Env) { super(ctx, env); ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')); }
  async fetch(req: Request): Promise<Response> {
    const side = new URL(req.url).pathname.slice(1); if (side === 'end') { for (const w of this.ctx.getWebSockets()) this.end(w, 4005, 'Not linked any more'); return new Response(null, { status: 204 }); }
    const { 0: theirs, 1: mine } = new WebSocketPair(); for (const old of this.ctx.getWebSockets(side)) this.end(old, 4001, 'Connected from somewhere else');
    this.ctx.acceptWebSocket(mine, [side]); const other = this.at(side === 'a' ? 'b' : 'a');
    // Both start over together. The round tells them which greeting belongs to this meeting.
    if (other) { const say = JSON.stringify({ here: true, round: crypto.randomUUID() }); mine.send(say); try { other.send(say); } catch { /* just left */ } } else mine.send(JSON.stringify({ here: false }));
    return new Response(null, { status: 101, webSocket: theirs });
  }
  private at = (side: string) => this.ctx.getWebSockets(side).find((w) => w.readyState === WebSocket.OPEN);
  private other = (w: WebSocket) => this.at(this.ctx.getTags(w)[0] === 'a' ? 'b' : 'a');
  private end(w: WebSocket, code: number, why: string) { try { w.close(code, why); } catch { /* gone */ } }
  webSocketMessage(w: WebSocket, m: string | ArrayBuffer) {
    const now = Date.now(), c = this.counts.get(w) ?? { since: now, n: 0 }; if (now - c.since > 60_000) { c.since = now; c.n = 0; } c.n++; this.counts.set(w, c);
    if (typeof m === 'string') return; if (m.byteLength > MOST || c.n > PER_MINUTE) return this.end(w, 1009, 'Too much');
    try { this.other(w)?.send(m); } catch { /* just left */ }
  }
  webSocketClose(w: WebSocket) { this.left(w); }
  webSocketError(w: WebSocket) { this.left(w); }
  private left(w: WebSocket) { this.counts.delete(w); const side = this.ctx.getTags(w)[0]; this.end(w, 1000, ''); if (!this.at(side)) try { this.other(w)?.send(JSON.stringify({ here: false })); } catch { /* gone too */ } }
}

const pair = (env: Env, id: number) => env.PAIRS.get(env.PAIRS.idFromName(`link ${id}`));
const read = async (req: Request) => { const b: any = await req.json().catch(() => null); if (typeof b?.key !== 'string' || !KEY.test(b.key)) throw new Refused('The key of your app is missing'); return b; };

/** Everything under /friends. While it is tried out, both have to be among those who may use the phone page. */
export async function friends(env: Env, req: Request, url: URL, u: User): Promise<unknown> {
  if (!mayPhone(env, u)) throw new Refused('Linking with friends is still being tried out, and this account is not part of it yet.', 403);
  const at = `${req.method} ${url.pathname}`, now = Date.now();
  if (at === 'GET /friends') {
    const l = (await env.DB.prepare('SELECT l.*, o.id other, o.name, o.handle, o.provider, o.provider_id, o.banned FROM links l JOIN users o ON o.id=CASE WHEN l.a=?1 THEN l.b ELSE l.a END WHERE (l.a=?1 OR l.b=?1) ORDER BY l.id').bind(u.id).all<Row & User & { other: number }>()).results;
    return { friends: l.filter((x) => !x.banned).map((x) => ({ id: x.id, name: x.name, handle: x.handle, way: x.provider, side: x.a === u.id ? 'a' : 'b', state: x.b_key ? 'linked' : x.a === u.id ? 'asked' : 'asks', mine: x.a === u.id ? x.a_key : x.b_key, theirs: x.a === u.id ? x.b_key : x.a_key })) };
  }
  if (at === 'POST /friends') {
    const b = await read(req), them = Number.isInteger(b.person) ? await env.DB.prepare('SELECT * FROM users u WHERE u.id=? AND u.id<>? AND u.banned=0 AND NOT EXISTS (SELECT 1 FROM blocks WHERE user_id=u.id AND blocked=?)').bind(b.person, u.id, u.id).first<User>() : null;
    if (!them) throw new Refused('This person is not here any more', 404); if (!mayPhone(env, them)) throw new Refused(`Linking is still being tried out, and ${them.name} is not part of it yet.`);
    const had = await env.DB.prepare('SELECT * FROM links WHERE (a=?1 AND b=?2) OR (a=?2 AND b=?1)').bind(u.id, them.id).first<Row>();
    if (had) throw new Refused(had.b_key ? `You are linked with ${them.name} already.` : had.a === u.id ? `You asked ${them.name} already.` : `${them.name} asked you already. Say yes to that.`, 409);
    const r = await env.DB.prepare('INSERT OR IGNORE INTO links(a, b, a_key, created) SELECT ?1,?2,?3,?4 WHERE (SELECT count(*) FROM links WHERE a=?1 OR b=?1) < ?5 RETURNING id').bind(u.id, them.id, b.key, now, LINKS).first<{ id: number }>(); if (!r) throw new Refused(`You can be linked with at most ${LINKS} people.`, 429);
    return { id: r.id };
  }
  const [, n, line] = url.pathname.match(/^\/friends\/(\d{1,12})(\/line)?$/) ?? [], id = Number(n), l = n && await env.DB.prepare('SELECT l.*, o.banned, o.provider, o.provider_id FROM links l JOIN users o ON o.id=CASE WHEN l.a=?2 THEN l.b ELSE l.a END WHERE l.id=?1 AND (l.a=?2 OR l.b=?2)').bind(id, u.id).first<Row & User>(); if (!l) throw new Refused('Not found', 404);
  if (line) {
    if (req.method !== 'GET' || req.headers.get('Upgrade') !== 'websocket' || req.headers.has('Origin')) throw new Refused('Not found', 404); if (!l.b_key || l.banned || !mayPhone(env, l)) throw new Refused('You are not linked', 403);
    return pair(env, id).fetch(new Request(`https://pair/${l.a === u.id ? 'a' : 'b'}`, { headers: { Upgrade: 'websocket' } }));
  }
  if (req.method === 'POST') { const b = await read(req); if (!(await env.DB.prepare('UPDATE links SET b_key=?, accepted=? WHERE id=? AND b=? AND b_key IS NULL').bind(b.key, now, id, u.id).run()).meta.changes) throw new Refused('Nobody waits for this any more', 409); return {}; }
  if (req.method === 'DELETE') { await env.DB.prepare('DELETE FROM links WHERE id=?').bind(id).run(); await pair(env, id).fetch('https://pair/end'); return {}; }
  throw new Refused('Not found', 404);
}
