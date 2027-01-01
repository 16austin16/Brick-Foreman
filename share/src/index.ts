// The sharing service of Brick Foreman, a Cloudflare Worker. It signs people in with GitHub or Discord; see shares.ts for what they share.
//
// The app opens /signin/<provider> in the browser and listens on 127.0.0.1. After the provider says who it is, the browser
// takes a one-time code back to the app, which trades it, together with a secret only the app has, for a pass.
// From the providers only the account number and name are kept: no e-mail address, and none of their tokens.

import { browse, openFile, people, Refused, shares } from './shares.ts';
import { collect, trends } from './trends.ts';
import { mayPhone, room } from './phone.ts';
import { friends } from './links.ts';
export { Room } from './phone.ts';
export { Pair } from './links.ts';

export interface Env {
  DB: D1Database; PENDING: R2Bucket; MODELS: R2Bucket; ROOMS: DurableObjectNamespace; PAIRS: DurableObjectNamespace; ASSETS: Fetcher; ADMINS?: string; /** More accounts that may use the phone page, written like ADMINS. */ PHONES?: string;
  GITHUB_CLIENT_ID?: string; GITHUB_CLIENT_SECRET?: string; DISCORD_CLIENT_ID?: string; DISCORD_CLIENT_SECRET?: string;
  /** Stand-ins for the real sites, for tests on this PC only. */
  GITHUB_SITE?: string; GITHUB_API?: string; DISCORD_SITE?: string; ROBLOX?: string;
}
export interface User { id: number; provider: string; provider_id: string; name: string; /** What others type to find them; null until a Discord account from before this signs in again. */ handle: string | null; banned: number }
interface Trip { provider: string; state: string; verifier: string; /** 0: it is the phone page that signs in. */ port: number; challenge: string; back: string }

const MINUTE = 60_000, DAY = 86_400_000, PASS_DAYS = 90, PHONE_DAYS = 30, COOKIE = '__Host-trip', PHONE = '/brickforeman', PHONE_COOKIE = '__Secure-phone';
const RANDOM = /^[\w-]{43}$/; // 32 random bytes, or a SHA-256, in base64url

const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const random = () => b64(crypto.getRandomValues(new Uint8Array(32)));
const sha = async (s: string) => b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));

const SAFE = { 'Strict-Transport-Security': 'max-age=31536000', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: SAFE });
const page = (title: string, text: string, status = 200) => new Response(`<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title><style>body{font:17px/1.5 system-ui,sans-serif;background:#17191c;color:#eceef0;display:grid;place-content:center;min-height:100vh;margin:0;padding:24px;box-sizing:border-box}main{max-width:44ch}h1{font-size:24px}</style><main><h1>${title}</h1><p>${text}</p></main></html>`,
  { status, headers: { ...SAFE, 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'" } });

const provider = (env: Env, name: string) => {
  if (name === 'github') return { title: 'GitHub', id: env.GITHUB_CLIENT_ID, secret: env.GITHUB_CLIENT_SECRET, scope: '', extra: {},
    authorize: `${env.GITHUB_SITE ?? 'https://github.com'}/login/oauth/authorize`, token: `${env.GITHUB_SITE ?? 'https://github.com'}/login/oauth/access_token`, me: `${env.GITHUB_API ?? 'https://api.github.com'}/user`,
    who: (u: any) => ({ id: u.id, name: u.login, handle: u.login }) };
  if (name === 'discord') return { title: 'Discord', id: env.DISCORD_CLIENT_ID, secret: env.DISCORD_CLIENT_SECRET, scope: 'identify', extra: { response_type: 'code' },
    authorize: `${env.DISCORD_SITE ?? 'https://discord.com'}/oauth2/authorize`, token: `${env.DISCORD_SITE ?? 'https://discord.com'}/api/oauth2/token`, me: `${env.DISCORD_SITE ?? 'https://discord.com'}/api/users/@me`,
    who: (u: any) => ({ id: u.id, name: u.global_name || u.username, handle: u.username }) };
  return null;
};

const redirect = (to: string, cookie: string) => new Response(null, { status: 302, headers: { ...SAFE, Location: to, 'Set-Cookie': cookie } });
const setCookie = (value: string, seconds: number) => `${COOKIE}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Lax`;

const phoneCookie = (value: string, seconds: number) => `${PHONE_COOKIE}=${value}; Path=${PHONE}; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Strict`;
const cookie = (req: Request, name: string) => (req.headers.get('Cookie') ?? '').split(/;\s*/).find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1);

async function begin(env: Env, name: string, url: URL): Promise<Response> {
  const p = provider(env, name); if (!p?.id || !p.secret) return page('Not available', 'This way of signing in is not set up.', 404);
  const phone = url.searchParams.has('phone'), port = phone ? 0 : Number(url.searchParams.get('port')), challenge = phone ? '' : url.searchParams.get('challenge') ?? '', back = phone ? '' : url.searchParams.get('state') ?? '';
  if (!phone && (!Number.isInteger(port) || port < 1024 || port > 65535 || !RANDOM.test(challenge) || !RANDOM.test(back))) return page('Start in the app', 'Open Brick Foreman and choose Sign in there.', 400);
  const trip: Trip = { provider: name, state: random(), verifier: random(), port, challenge, back };
  const to = new URL(p.authorize);
  for (const [k, v] of Object.entries({ client_id: p.id, redirect_uri: `${url.origin}/signin/${name}/callback`, state: trip.state, scope: p.scope, code_challenge: await sha(trip.verifier), code_challenge_method: 'S256', ...p.extra })) if (v) to.searchParams.set(k, String(v));
  return redirect(to.href, setCookie(b64(new TextEncoder().encode(JSON.stringify(trip))), 600));
}

/** Asks GitHub or Discord. They turn a service like this away for a moment now and then, because it shares its address with many others, so it asks up to three times. */
async function ask(what: string, url: string, init: RequestInit): Promise<any> {
  for (let n = 1; ; n++) {
    let why = 'no answer', wait = n * 700;
    try { const r = await fetch(url, { ...init, signal: AbortSignal.timeout(8000) }), v = await r.json().catch(() => null); if (r.status !== 429 && r.status < 500 && v) return v; why = String(r.status); wait = Math.min(3000, Math.max(wait, 1000 * (Number(r.headers.get('Retry-After')) || 0))); } catch { /* the same as no answer */ }
    if (n === 3) throw new Error(`${what}: ${why}, three times`); await new Promise((ok) => setTimeout(ok, wait));
  }
}

async function callback(env: Env, name: string, url: URL, req: Request): Promise<Response> {
  const p = provider(env, name); if (!p?.id || !p.secret) return page('Not available', 'This way of signing in is not set up.', 404);
  let trip: Trip | null = null;
  try { trip = JSON.parse(atob(cookie(req, COOKIE)!.replaceAll('-', '+').replaceAll('_', '/'))); } catch { /* none */ }
  // The browser that comes back has to be the one that started.
  if (!trip || trip.provider !== name || trip.state !== url.searchParams.get('state')) return page('That took too long', 'Go back to Brick Foreman and sign in again.', 400);
  const home = (q: Record<string, string>) => trip!.port === 0 ? redirect(`${url.origin}${PHONE}/${q.error ? `#${q.error}` : ''}`, setCookie('', 0)) : redirect(`http://127.0.0.1:${Number(trip!.port)}/signed-in?${new URLSearchParams({ ...q, state: trip!.back })}`, setCookie('', 0));
  const code = url.searchParams.get('code'); if (!code) return home({ error: 'cancelled' });
  let who: { id: unknown; name: unknown; handle: unknown };
  try {
    const t = await ask('token', p.token, { method: 'POST', headers: { Accept: 'application/json', 'User-Agent': 'brick-foreman-share' },
      body: new URLSearchParams({ client_id: p.id, client_secret: p.secret, code, grant_type: 'authorization_code', redirect_uri: `${url.origin}/signin/${name}/callback`, code_verifier: trip.verifier }) });
    if (typeof t.access_token !== 'string') throw new Error(`no token: ${t.error ?? 'unknown'}`);
    who = p.who(await ask('who', p.me, { headers: { Authorization: `Bearer ${t.access_token}`, Accept: 'application/json', 'User-Agent': 'brick-foreman-share' } })); if (!/^\d{1,25}$/.test(String(who.id)) || typeof who.name !== 'string' || typeof who.handle !== 'string') throw new Error('who: unexpected answer');
  } catch (e: any) { console.error(`${name}: ${e.message}`); return home({ error: 'provider' }); }
  const now = Date.now(), handle = String(who.handle).slice(0, 60);
  // A name that somebody gave up can belong to another person now, who then gets it alone.
  await env.DB.prepare('UPDATE users SET handle=NULL WHERE provider=? AND handle=? COLLATE NOCASE AND provider_id<>?').bind(name, handle, String(who.id)).run();
  const user = await env.DB.prepare('INSERT INTO users(provider, provider_id, name, handle, created) VALUES(?,?,?,?,?) ON CONFLICT(provider, provider_id) DO UPDATE SET name=excluded.name, handle=excluded.handle RETURNING *')
    .bind(name, String(who.id), String(who.name).slice(0, 60), handle, now).first<User>();
  if (user!.banned) return home({ error: 'banned' });
  if (trip.port === 0) {
    if (!mayPhone(env, user!)) return home({ error: 'notyet' });
    const key = random(); await env.DB.batch([env.DB.prepare('DELETE FROM phones WHERE expires<?').bind(now), env.DB.prepare('INSERT INTO phones(hash, user_id, created, expires) VALUES(?,?,?,?)').bind(await sha(key), user!.id, now, now + PHONE_DAYS * DAY)]);
    const r = home({}); r.headers.append('Set-Cookie', phoneCookie(key, PHONE_DAYS * 86_400)); return r;
  }
  const once = random();
  await env.DB.batch([env.DB.prepare('DELETE FROM codes WHERE expires<?').bind(now), env.DB.prepare('DELETE FROM sessions WHERE expires<?').bind(now),
    env.DB.prepare('INSERT INTO codes(hash, user_id, challenge, expires) VALUES(?,?,?,?)').bind(await sha(once), user!.id, trip.challenge, now + 2 * MINUTE)]);
  return home({ code: once });
}

const shown = (env: Env, u: User) => { const account = `${u.provider}:${u.provider_id}`; return { name: u.name, handle: u.handle, provider: u.provider, account, admin: (env.ADMINS ?? '').split(/[\s,]+/).includes(account), ...(mayPhone(env, u) ? { phone: true } : {}) }; };

/** One-time code plus the app's secret in, a pass out. A code works once, also when the secret is wrong. */
async function trade(env: Env, req: Request): Promise<Response> {
  const b: any = await req.json().catch(() => null);
  if (typeof b?.code !== 'string' || typeof b?.verifier !== 'string' || !RANDOM.test(b.code) || !RANDOM.test(b.verifier)) return json({ error: 'Bad request' }, 400);
  const c = await env.DB.prepare('DELETE FROM codes WHERE hash=? RETURNING *').bind(await sha(b.code)).first<{ user_id: number; challenge: string; expires: number }>();
  if (!c || c.expires < Date.now() || c.challenge !== await sha(b.verifier)) return json({ error: 'This sign-in is no longer valid' }, 400);
  const user = await env.DB.prepare('SELECT * FROM users WHERE id=? AND banned=0').bind(c.user_id).first<User>(); if (!user) return json({ error: 'This account cannot sign in' }, 403);
  const token = random(), now = Date.now();
  await env.DB.prepare('INSERT INTO sessions(hash, user_id, created, expires) VALUES(?,?,?,?)').bind(await sha(token), user.id, now, now + PASS_DAYS * DAY).run();
  return json({ token, user: shown(env, user) });
}

const pass = (req: Request) => { const t = req.headers.get('Authorization')?.match(/^Bearer (.+)$/)?.[1]; return t && RANDOM.test(t) ? sha(t) : null; };
/** Who is asking, or null. A pass that is used stays good; one that is not used for 90 days ends. */
export async function signedIn(env: Env, req: Request): Promise<User | null> {
  const hash = await pass(req); if (!hash) return null;
  const now = Date.now(), u = await env.DB.prepare('SELECT u.*, s.expires FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.hash=? AND s.expires>? AND u.banned=0').bind(hash, now).first<User & { expires: number }>();
  if (u && u.expires < now + (PASS_DAYS - 1) * DAY) await env.DB.prepare('UPDATE sessions SET expires=? WHERE hash=?').bind(now + PASS_DAYS * DAY, hash).run();
  return u;
}

/** The phone page and what it asks for. Its cookie is good for nothing else here. */
async function phonePage(env: Env, req: Request, url: URL): Promise<Response> {
  const at = `${req.method} ${url.pathname.slice(PHONE.length)}`;
  if (at === 'GET ') return new Response(null, { status: 301, headers: { ...SAFE, Location: `${PHONE}/` } });
  if (url.pathname.startsWith(`${PHONE}/api/`)) {
    // Only this page itself: a browser always says where a WebSocket or a POST comes from.
    const from = req.headers.get('Origin'); if (from ? from !== url.origin : at !== 'GET /api/me') return json({ error: 'Not allowed' }, 403);
    const key = cookie(req, PHONE_COOKIE), hash = key && RANDOM.test(key) ? await sha(key) : null, now = Date.now();
    const u = hash && await env.DB.prepare('SELECT u.*, p.expires FROM phones p JOIN users u ON u.id=p.user_id WHERE p.hash=? AND p.expires>? AND u.banned=0').bind(hash, now).first<User & { expires: number }>();
    if (at === 'POST /api/signout') { if (hash) await env.DB.prepare('DELETE FROM phones WHERE hash=?').bind(hash).run(); const r = json({}); r.headers.append('Set-Cookie', phoneCookie('', 0)); return r; }
    if (!u || !mayPhone(env, u)) return json({ error: 'Not signed in' }, 401);
    if (at === 'GET /api/me') { const r = json({ name: u.name, provider: u.provider }); if (u.expires < now + (PHONE_DAYS - 1) * DAY) { await env.DB.prepare('UPDATE phones SET expires=? WHERE hash=?').bind(now + PHONE_DAYS * DAY, hash).run(); r.headers.append('Set-Cookie', phoneCookie(key!, PHONE_DAYS * 86_400)); } return r; }
    if (at === 'GET /api/line' && req.headers.get('Upgrade') === 'websocket') return room(env, u, req, 'phone');
    return json({ error: 'Not found' }, 404);
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return json({ error: 'Not found' }, 404);
  const file = await env.ASSETS.fetch(new Request(url, { method: req.method, headers: req.headers })), r = new Response(file.body, file), kept = /\/assets\//.test(url.pathname) && file.ok;
  for (const [k, v] of Object.entries({ ...SAFE, 'Cache-Control': kept ? 'public, max-age=31536000, immutable' : 'no-cache', 'X-Frame-Options': 'DENY', 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Resource-Policy': 'same-origin', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Content-Security-Policy': `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob:; media-src blob:; connect-src 'self' ${url.origin.replace(/^http/, 'ws')}; manifest-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'; worker-src 'self'; trusted-types worker; require-trusted-types-for 'script'` })) r.headers.set(k, v);
  return r;
}

export default {
  async fetch(req, env): Promise<Response> {
    const url = new URL(req.url), at = `${req.method} ${url.pathname}`, way = url.pathname.match(/^\/signin\/(github|discord)(\/callback)?$/);
    // Never unencrypted, except on this PC while testing.
    if (url.protocol === 'http:' && !['127.0.0.1', 'localhost'].includes(url.hostname)) return req.method === 'GET' && !req.headers.has('Authorization') ? new Response(null, { status: 301, headers: { Location: `https://${url.host}${url.pathname}${url.search}` } }) : json({ error: 'Use https' }, 400);
    try {
      if (req.method === 'GET' && way) return await (way[2] ? callback(env, way[1], url, req) : begin(env, way[1], url));
      if (url.pathname === PHONE || url.pathname.startsWith(`${PHONE}/`)) return await phonePage(env, req, url);
      if (at === 'GET /pc' && req.headers.get('Upgrade') === 'websocket') { const u = req.headers.has('Origin') ? null : await signedIn(env, req); return u && mayPhone(env, u) ? await room(env, u, req, 'pc') : json({ error: 'Not signed in' }, 401); }
      if (at === 'GET /') return page('Brick Foreman', 'This is where the app shares models. There is nothing to see here yet.');
      if (at === 'GET /ways') return json({ ways: ['github', 'discord'].filter((n) => { const p = provider(env, n)!; return p.id && p.secret; }) });
      if (at === 'POST /token') return await trade(env, req);
      if (at === 'GET /me') { const u = await signedIn(env, req); return u ? json(shown(env, u)) : json({ error: 'Not signed in' }, 401); }
      if (req.method === 'GET' && url.pathname.startsWith('/trends/')) return json(await trends(env, url));
      if (at === 'GET /public') return json(await browse(env, url));
      if (/^\/(shares|people|blocks)(\/|$)/.test(url.pathname)) {
        const free = req.method === 'GET' && await openFile(env, url); if (free) return free; // what is approved is there for everybody
        const u = await signedIn(env, req); if (!u) return json({ error: 'Sign in first' }, 401);
        const v = url.pathname.startsWith('/shares') ? await shares(env, req, url, u, shown(env, u).admin) : await people(env, req, url, u); return v instanceof Response ? v : json(v);
      }
      if (/^\/friends(\/|$)/.test(url.pathname)) { const u = await signedIn(env, req); if (!u) return json({ error: 'Sign in first' }, 401); const v = await friends(env, req, url, u); return v instanceof Response ? v : json(v); }
      if (at === 'POST /signout') { const hash = await pass(req); if (hash) await env.DB.prepare('DELETE FROM sessions WHERE hash=?').bind(hash).run(); return json({}); }
      return json({ error: 'Not found' }, 404);
    } catch (e: any) { if (e instanceof Refused) return json({ error: e.message }, e.status); console.error(e.stack ?? e); return json({ error: 'Something went wrong' }, 500); }
  },
  async scheduled(c, env) { await collect(env, c.scheduledTime); },
} satisfies ExportedHandler<Env>;
