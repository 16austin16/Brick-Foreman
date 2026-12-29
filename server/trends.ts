import type { Db } from './db.ts';

export interface TrendGame {
  universeId: number; placeId: number; name: string; players: number; likes: number | null; genre: string; maturity: string;
  icon: string | null; before: number | null;
}
export interface Chart { id: string; name: string; about: string; games: TrendGame[] }
export interface Trends { fetched: number; comparedTo: number | null; charts: Chart[] }

// Roblox's public website endpoints. They are not an official developer API, so a change on Roblox's side can break this page.
const get = async (url: string): Promise<any> => {
  const r = await fetch(url, { signal: AbortSignal.timeout(20_000), headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error(`Roblox answered ${r.status}`);
  return r.json();
};
const chunks = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
const FRESH = 10 * 60_000, HOUR = 3_600_000;

export function trends(db: Db) {
  let cache: Trends | null = null, busy: Promise<Trends> | null = null;
  const details = new Map<number, { at: number; value: any }>();

  async function load(): Promise<Trends> {
    const raw = await get(`https://apis.roblox.com/explore-api/v1/get-sorts?sessionId=${crypto.randomUUID()}&device=computer&country=all`);
    const sorts = (raw.sorts ?? []).filter((s: any) => s.contentType === 'Games' && s.games?.length);
    if (!sorts.length) throw new Error('Roblox returned no charts');
    const ids = [...new Set<number>(sorts.flatMap((s: any) => s.games.map((g: any) => g.universeId)))];
    const icons = new Map<number, string>();
    await Promise.all(chunks(ids, 100).map(async (c) => {
      const r = await get(`https://thumbnails.roblox.com/v1/games/icons?universeIds=${c.join(',')}&size=150x150&format=Png`).catch(() => ({ data: [] }));
      for (const i of r.data) if (i.state === 'Completed') icons.set(i.targetId, i.imageUrl);
    }));
    const now = Date.now();
    // Compare with the snapshot closest to a day ago, once there is one at least 12 hours old.
    const snap = db.get<{ created: number; players: string }>('SELECT created, players FROM trend_snaps WHERE created < ? AND created > ? ORDER BY ABS(created - ?) LIMIT 1', now - 12 * HOUR, now - 72 * HOUR, now - 24 * HOUR);
    const old: Record<string, number> = snap ? JSON.parse(snap.players) : {};
    const players: Record<string, number> = {};
    const charts: Chart[] = sorts.map((s: any) => ({
      id: s.sortId, name: s.sortDisplayName, about: s.topicLayoutData?.infoText ?? '',
      games: s.games.filter((g: any) => !g.isSponsored).map((g: any): TrendGame => {
        players[g.universeId] = g.playerCount;
        const votes = (g.totalUpVotes ?? 0) + (g.totalDownVotes ?? 0);
        return { universeId: g.universeId, placeId: g.rootPlaceId, name: g.name, players: g.playerCount ?? 0, likes: votes ? g.totalUpVotes / votes : null,
          genre: g.genreL1 || 'Other', maturity: g.ageRecommendationDisplayName ?? '', icon: icons.get(g.universeId) ?? null, before: old[g.universeId] ?? null };
      }),
    }));
    const last = db.get<{ created: number }>('SELECT created FROM trend_snaps ORDER BY created DESC LIMIT 1');
    if (!last || now - last.created > HOUR) {
      db.run('INSERT INTO trend_snaps(created, players) VALUES(?,?)', now, JSON.stringify(players));
      db.run('DELETE FROM trend_snaps WHERE created < ?', now - 30 * 24 * HOUR);
    }
    return cache = { fetched: now, comparedTo: snap?.created ?? null, charts };
  }
  return {
    async charts(force = false): Promise<Trends> {
      if (cache && Date.now() - cache.fetched < (force ? 60_000 : FRESH)) return cache;
      busy ??= load().finally(() => { busy = null; });
      try { return await busy; } catch (e) { if (cache && !force) return cache; throw e; }
    },
    async game(id: number) {
      const hit = details.get(id);
      if (hit && Date.now() - hit.at < FRESH) return hit.value;
      const d = (await get(`https://games.roblox.com/v1/games?universeIds=${id}`)).data?.[0];
      if (!d) throw new Error('Roblox has no details for that game');
      const value = { universeId: id, name: d.name, description: d.description ?? '', creator: d.creator?.name, players: d.playing, visits: d.visits,
        favorites: d.favoritedCount, maxPlayers: d.maxPlayers, created: d.created, updated: d.updated, genre: [d.genre_l1, d.genre_l2].filter(Boolean).join(' / ') };
      details.set(id, { at: Date.now(), value });
      return value;
    },
  };
}
export type TrendsApi = ReturnType<typeof trends>;
