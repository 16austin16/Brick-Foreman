// The optional account for sharing models. Signing in happens in the owner's own browser on the sharing service's page;
// what comes back is a pass for that service, which the desktop app keeps locked by Windows. See share/src/index.ts.
import { createHash, randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export type Way = 'github' | 'discord';
export interface ShareUser { name: string; /** What friends type to share with this person. Missing: signed in before that was kept. */ handle?: string | null; provider: Way; account: string; admin: boolean; /** May use the phone page while that is tried out. */ phone?: boolean }
export interface ShareInfo { /** There is a sharing service to sign in to. */ ready: boolean; /** One is set, whether it answers now or not. */ online: boolean; ways: Way[]; state: 'out' | 'waiting' | 'in'; user: ShareUser | null; error: string }
const b64 = (b: Buffer) => b.toString('base64url'), WHY: Record<string, string> = { cancelled: 'The sign-in was cancelled.', banned: 'This account may not share.', provider: 'The sign-in page gave an answer that could not be used. Try again.' };
const page = (title: string, text: string) => `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><title>${title}</title><style>body{font:17px/1.5 system-ui,sans-serif;background:#17191c;color:#eceef0;display:grid;place-content:center;min-height:100vh;margin:0}h1{font-size:24px}</style><main><h1>${title}</h1><p>${text}</p></main></html>`;

export function shareAccount(d: { url: string; /** Keeps the pass for next time; null removes it. */ keep: (saved: string | null) => void; changed: () => void; patience?: number }) {
  const url = d.url.replace(/\/+$/, ''); if (url && !/^https:\/\/|^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(url)) throw new Error('shareUrl in config.json has to start with https://');
  let token = '', user: ShareUser | null = null, ways: Way[] = [], error = '', waiting: { server: Server; late: NodeJS.Timeout } | null = null;
  const ask = (path: string, o: RequestInit = {}, pass = token, patience = 15_000) => fetch(url + path, { ...o, headers: { 'Content-Type': o.body instanceof Uint8Array ? 'application/octet-stream' : 'application/json', ...(pass ? { Authorization: `Bearer ${pass}` } : {}) }, redirect: 'error', signal: AbortSignal.timeout(patience) });
  const stop = () => { if (!waiting) return; clearTimeout(waiting.late); waiting.server.close(); waiting = null; };
  const end = (why: string) => { stop(); error = why; d.changed(); };
  const drop = () => { token = ''; user = null; d.keep(null); };
  const put = (t: string, u: ShareUser) => { token = t; user = u; d.keep(JSON.stringify({ token, user })); };
  /** Is the pass still good? Without internet it stays as it was. */
  async function check() {
    if (!url) return;
    try { ways = (await (await ask('/ways', {}, '')).json()).ways ?? []; d.changed(); } catch { /* no internet, or not online yet */ }
    if (!token) return; const mine = token, r = await ask('/me').catch(() => null); if (!r || token !== mine) return;
    if (r.status === 401) { drop(); error = 'You were signed out. Sign in again to share.'; } else if (r.ok) put(mine, await r.json()); d.changed();
  }
  return {
    /** The way to the owner's phone goes over the same service. */
    url, line: (at = '/pc') => new WebSocket(`${url.replace(/^http/, 'ws')}${at}`, { headers: { Authorization: `Bearer ${token}` } } as any),
    info: (): ShareInfo => ({ online: !!url, ready: !!url && (ways.length > 0 || !!user), ways, state: waiting ? 'waiting' : user ? 'in' : 'out', user, error }),
    check,
    async restore(saved: string) { try { const s = JSON.parse(saved); if (typeof s.token === 'string' && s.user) { token = s.token; user = s.user; } } catch { /* none */ } await check(); },
    /** The page to open in the browser. The answer comes back to a door on this PC that is only open meanwhile. */
    async start(way: Way): Promise<string> {
      if (!url) throw new Error('Sharing is not online yet'); stop(); error = '';
      const verifier = b64(randomBytes(32)), state = b64(randomBytes(32)); let used = false;
      const server = createServer((q, r) => {
        const at = new URL(q.url ?? '/', 'http://127.0.0.1'), say = (code: number, title: string, text: string) => { r.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'", Connection: 'close' }); r.end(page(title, text)); };
        if (q.method !== 'GET' || at.pathname !== '/signed-in' || q.headers.host !== `127.0.0.1:${(server.address() as AddressInfo)?.port}` || at.searchParams.get('state') !== state || used) return say(404, 'Nothing here', 'Go back to Brick Foreman.');
        used = true; const code = at.searchParams.get('code'), mine = () => waiting?.server === server;
        if (!code) { const why = WHY[at.searchParams.get('error') ?? ''] ?? WHY.provider; say(200, 'Not signed in', `${why} You can close this page.`); if (mine()) end(why); return; }
        ask('/token', { method: 'POST', body: JSON.stringify({ code, verifier }) }, '').then(async (a) => { const b: any = await a.json(); if (!a.ok || typeof b.token !== 'string') throw new Error(b.error); return b; }).then(
          (b) => { if (!mine()) return say(200, 'Not signed in', 'The sign-in was stopped in the app. You can close this page.'); put(b.token, b.user); say(200, 'You are signed in', 'You can close this page and go back to Brick Foreman.'); end(''); },
          () => { say(200, 'Not signed in', 'Go back to Brick Foreman and try again.'); if (mine()) end('The sign-in could not be finished. Try again.'); });
      });
      await new Promise<void>((ok, no) => { server.once('error', no); server.listen(0, '127.0.0.1', ok); });
      stop(); waiting = { server, late: setTimeout(() => end('The sign-in was not finished in time.'), d.patience ?? 10 * 60_000) }; waiting.late.unref(); d.changed();
      return `${url}/signin/${way}?${new URLSearchParams({ port: String((server.address() as AddressInfo).port), challenge: b64(createHash('sha256').update(verifier).digest()), state })}`;
    },
    cancel() { if (waiting) end(''); },
    async signOut() { const old = token; stop(); error = ''; drop(); d.changed(); if (old) await ask('/signout', { method: 'POST' }, old).catch(() => {}); },
    /** For uploads: a request with the pass. */
    ask, stop,
  };
}
