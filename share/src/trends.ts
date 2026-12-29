// How many people play the games in Roblox's public charts, noted every hour, so the app can draw graphs without being open all day.
// Nothing here is about people: only game numbers and player counts. Anyone may read it.
import { Refused } from './shares.ts';

const HOUR = 3_600_000, DAYS = 35, LONG = 2 * 365;
export interface TrendsEnv { DB: D1Database; /** Stand-in for Roblox, for tests on this PC only. */ ROBLOX?: string }

/** Runs twice an hour; the second time only does something when the first one failed. */
export async function collect(env: TrendsEnv, now: number) {
  const hour = Math.floor(now / HOUR); if (await env.DB.prepare('SELECT hour FROM snaps WHERE hour=?').bind(hour).first()) return;
  const r = await fetch(`${env.ROBLOX ?? 'https://apis.roblox.com'}/explore-api/v1/get-sorts?sessionId=${crypto.randomUUID()}&device=computer&country=all`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`Roblox answered ${r.status}`);
  const players: Record<string, number> = {};
  for (const s of (await r.json<any>()).sorts ?? []) if (s.contentType === 'Games') for (const g of s.games ?? []) if (Number.isSafeInteger(g.universeId) && Number.isSafeInteger(g.playerCount) && g.playerCount >= 0) players[g.universeId] = g.playerCount;
  if (!Object.keys(players).length) throw new Error('Roblox returned no charts');
  await env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO snaps(hour, players) VALUES(?,?)').bind(hour, JSON.stringify(players)),
    // Every hour for five weeks, then one a day for two years.
    env.DB.prepare('DELETE FROM snaps WHERE (hour < ? AND hour % 24 <> 18) OR hour < ?').bind(hour - DAYS * 24, hour - LONG * 24),
  ]);
}

const whole = (v: string | null, or: number, min: number, max: number) => { const n = v === null ? or : Number(v); if (!Number.isInteger(n) || n < min || n > max) throw new Refused('That cannot be shown', 400); return n; };
export async function trends(env: TrendsEnv, url: URL) {
  const now = Math.floor(Date.now() / HOUR);
  if (url.pathname === '/trends/day') { // the one nearest to a day ago
    const s = await env.DB.prepare('SELECT hour, players FROM snaps WHERE hour BETWEEN ? AND ? ORDER BY ABS(hour - ?) LIMIT 1').bind(now - 72, now - 12, now - 24).first<{ hour: number; players: string }>();
    return s ? { hour: s.hour, players: JSON.parse(s.players) } : { hour: null, players: {} };
  }
  if (url.pathname !== '/trends/history') throw new Refused('Not found', 404);
  const ids = [...new Set((url.searchParams.get('ids') ?? '').split(','))], back = whole(url.searchParams.get('hours'), 168, 1, LONG * 24), step = whole(url.searchParams.get('step'), 1, 1, 24 * 30);
  if (ids.length > 100 || !ids.every((x) => /^\d{1,16}$/.test(x)) || back / step > 200) throw new Refused('That cannot be shown', 400);
  const [first, rows] = await env.DB.batch<any>([
    env.DB.prepare('SELECT MIN(hour) hour FROM snaps'),
    // The newest one of every step; games by number, null while a game was not in the charts.
    env.DB.prepare(`SELECT s.hour, (SELECT json_group_array(json_extract(s.players, '$."' || i.value || '"')) FROM json_each(?1) i) players FROM snaps s WHERE s.hour IN (SELECT MAX(hour) FROM snaps WHERE hour > ?2 GROUP BY hour / CAST(?3 AS INTEGER)) ORDER BY s.hour`).bind(JSON.stringify(ids), now - back, step),
  ]);
  const list = rows.results.map((x) => ({ hour: x.hour as number, players: JSON.parse(x.players) as (number | null)[] }));
  return { since: first.results[0]?.hour ?? null, hours: list.map((x) => x.hour), players: Object.fromEntries(ids.map((id, i) => [id, list.map((x) => x.players[i])])) };
}
