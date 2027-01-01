// The way from the owner's phone to the app on their PC. The PC keeps one connection open to here, the phone's page opens another,
// and a room, one for each account, passes on what they send. All of it is locked between the two (server/tunnel.ts in the project):
// the room cannot read it, keeps nothing and writes nothing down. Who may use a phone is decided by the PC. The sign-in here only keeps strangers from the door.
import { DurableObject } from 'cloudflare:workers';
import type { Env, User } from './index.ts';

const MOST = 200 * 1024, PHONES = 4, PER_MINUTE = 1200;
type Who = { pc: true } | { phone: number };

/** All sockets of one account. */
export class Room extends DurableObject<Env> {
  private counts = new Map<WebSocket, { since: number; n: number }>();
  constructor(ctx: DurableObjectState, env: Env) { super(ctx, env); ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')); }
  async fetch(req: Request): Promise<Response> {
    const pc = new URL(req.url).pathname.endsWith('/pc'), { 0: theirs, 1: mine } = new WebSocketPair();
    if (pc) for (const old of this.ctx.getWebSockets('pc')) this.end(old, 4001, 'Another PC took over');
    else if (this.phones().length >= PHONES) return new Response('Too many phones are connected', { status: 429 });
    const id = crypto.getRandomValues(new Uint32Array(1))[0]; this.ctx.acceptWebSocket(mine, [pc ? 'pc' : 'phone']); mine.serializeAttachment(pc ? { pc: true } : { phone: id });
    if (pc) for (const p of this.phones()) this.end(p, 4002, 'The PC connected again'); // their line ended with the old connection
    else { this.pc()?.send(JSON.stringify({ joined: id })); mine.send(JSON.stringify({ pc: !!this.pc() })); }
    return new Response(null, { status: 101, webSocket: theirs });
  }
  private open = (tag: string) => this.ctx.getWebSockets(tag).filter((w) => w.readyState === WebSocket.OPEN);
  private pc = () => this.open('pc')[0];
  private phones = () => this.open('phone');
  private find = (id: number) => this.phones().find((w) => (w.deserializeAttachment() as any)?.phone === id);
  private end(w: WebSocket, code: number, why: string) { try { w.close(code, why); } catch { /* gone */ } }
  webSocketMessage(w: WebSocket, m: string | ArrayBuffer) {
    const who = w.deserializeAttachment() as Who, now = Date.now(), c = this.counts.get(w) ?? { since: now, n: 0 }; if (now - c.since > 60_000) { c.since = now; c.n = 0; } c.n++; this.counts.set(w, c);
    if ((typeof m === 'string' ? m.length : m.byteLength) > MOST || (!('pc' in who) && c.n > PER_MINUTE)) return this.end(w, 1009, 'Too much');
    if ('pc' in who) {
      if (typeof m === 'string') { let id: unknown; try { id = JSON.parse(m).close; } catch { return; } const p = typeof id === 'number' && this.find(id); if (p) this.end(p, 4003, 'The PC ended this'); return; }
      if (m.byteLength < 5) return; const p = this.find(new DataView(m).getUint32(0)); try { p?.send(m.slice(4)); } catch { /* just left */ } return;
    }
    if (typeof m === 'string') return; const out = new Uint8Array(4 + m.byteLength); new DataView(out.buffer).setUint32(0, who.phone); out.set(new Uint8Array(m), 4); try { this.pc()?.send(out); } catch { /* just left */ }
  }
  webSocketClose(w: WebSocket) { this.left(w); }
  webSocketError(w: WebSocket) { this.left(w); }
  private left(w: WebSocket) {
    this.counts.delete(w); const who = w.deserializeAttachment() as Who; this.end(w, 1000, '');
    if ('phone' in who) { try { this.pc()?.send(JSON.stringify({ left: who.phone })); } catch { /* gone too */ } return; }
    if (!this.pc()) for (const p of this.phones()) this.end(p, 4004, 'The PC left');
  }
}

/** While it is tried out: only the admins of this service, and the accounts in PHONES. */
export const mayPhone = (env: Env, u: User) => `${env.ADMINS ?? ''} ${env.PHONES ?? ''}`.split(/[\s,]+/).includes(`${u.provider}:${u.provider_id}`);
export const room = (env: Env, u: User, req: Request, as: 'pc' | 'phone') => env.ROOMS.get(env.ROOMS.idFromName(`user ${u.id}`)).fetch(new Request(`https://room/${as}`, { headers: { Upgrade: req.headers.get('Upgrade') ?? '' } }));
