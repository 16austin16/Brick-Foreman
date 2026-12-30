// Photos of real things from two free collections that say who took each one: Wikimedia Commons, and Openverse for Flickr. Neither needs a key.
import { imageSize } from './images.ts';

export interface Photo { id: string; title: string; width: number; height: number; by: string; license: string; page: string; /** Small, to choose from. */ small: string; /** Large, to keep. */ large: string }
export interface Found { photos: Photo[]; /** Collections that could not be asked, so that "nothing found" is never said by mistake. */ failed: string[]; /** Milliseconds until it makes sense to ask those again. */ again: number }
type Ask = typeof fetch;
const HEADERS = { 'User-Agent': 'reference-photo-fetcher/1.0 (low-volume; one request at a time)' }, MOST = 25_000_000;
/** The only places pictures are ever loaded from. */
const HOSTS = /^(upload|thumb)\.wikimedia\.org$|^live\.staticflickr\.com$|^api\.openverse\.org$/;
const plain = (s: unknown, n: number) => String(s ?? '').replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/[\s\u0000-\u001f]+/g, ' ').trim().slice(0, n);

export function photoSearch(ask: Ask = fetch, /** Milliseconds: between two questions to Commons, how long a second is, and how long one search may wait for a site. Somebody waits for the answer, so not long. */ { gap = 2000, second = 1000, patience = 12_000 } = {}) {
  let line: Promise<unknown> = Promise.resolve(), last = 0; const rest = new Map<string, number>();
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  /** One at a time and not too fast: Commons refuses for most of a minute otherwise. */
  const inTurn = <T>(f: () => Promise<T>) => { const p = line.then(async () => { await wait(Math.max(0, last + gap - Date.now())); try { return await f(); } finally { last = Date.now(); } }); line = p.catch(() => {}); return p; };
  /** Waits when a site asks for a short rest. A longer one is remembered, and until then the site is not asked at all. */
  async function patient(url: string, more: RequestInit, until: number) {
    const host = new URL(url).hostname;
    for (;;) {
      const pause = (rest.get(host) ?? 0) - Date.now(); if (pause > 0) { if (Date.now() + pause > until) throw new Error('it asks for a rest'); await wait(pause); continue; }
      const r = await ask(url, { headers: HEADERS, ...more, signal: AbortSignal.timeout(40_000) }); if (r.status !== 429 && r.status !== 503) return r;
      await r.body?.cancel().catch(() => {}); rest.set(host, Date.now() + (Math.min(120, Number(r.headers.get('retry-after')) || 20) + 1) * second);
    }
  }
  const json = async (url: string, until = Date.now() + patience) => { const r = await patient(url, {}, until); if (!r.ok) throw new Error(`it answered ${r.status}`); return await r.json() as any; };

  const commons = (words: string) => inTurn(async (): Promise<Photo[]> => {
    const until = Date.now() + patience;
    for (let n = 1; ; n++) {
      const j = await json(`https://commons.wikimedia.org/w/api.php?${new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', generator: 'search', gsrsearch: `${words} filetype:bitmap`, gsrnamespace: '6', gsrlimit: '20', prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiextmetadatafilter: 'LicenseShortName|Artist', iiurlwidth: '330' })}`, until);
      if (j.error) { const pause = Math.min(gap * 2 ** (n - 1), 20 * second); if (/busy|maxlag|ratelimited/.test(j.error.code) && Date.now() + pause < until) { await wait(pause); continue; } throw new Error(plain(j.error.info, 100)); } // it says so with a normal 200
      return ((j.query?.pages ?? []) as any[]).sort((a, b) => a.index - b.index).flatMap((p) => {
        const i = p.imageinfo?.[0]; if (!i || !/^image\/(jpeg|png)$/.test(i.mime)) return [];
        return [{ id: `c${p.pageid}`, title: plain(String(p.title).replace(/^File:|\.\w+$/g, ''), 120), width: i.width, height: i.height, by: plain(i.extmetadata?.Artist?.value, 60), license: plain(i.extmetadata?.LicenseShortName?.value, 40), page: i.descriptionurl,
          small: i.thumburl ?? i.url, large: i.width > 1920 && i.thumburl?.includes('/330px-') ? i.thumburl.replace('/330px-', '/1920px-') : i.url }];
      });
    }
  });
  const flickr = async (words: string): Promise<Photo[]> => {
    const j = await json(`https://api.openverse.org/v1/images/?${new URLSearchParams({ q: words, source: 'flickr', page_size: '20' })}`);
    return ((j.results ?? []) as any[]).filter((p) => /^https:\/\/live\.staticflickr\.com\/.+\.(jpg|png)$/.test(p.url)).map((p) => ({ id: `f${String(p.id).slice(0, 8)}`, title: plain(p.title, 120), width: p.width ?? 0, height: p.height ?? 0, by: plain(p.creator, 60),
      license: `CC ${String(p.license).toUpperCase()} ${p.license_version ?? ''}`.trim(), page: String(p.foreign_landing_url ?? ''), small: p.url.replace(/_b\.jpg$/, '_n.jpg'), large: p.url }));
  };
  return {
    async find(words: string): Promise<Found> {
      const [a, b] = await Promise.allSettled([commons(words), flickr(words)]), failed: string[] = [];
      if (a.status === 'rejected') failed.push(`Wikimedia Commons (${plain(a.reason?.message, 120)})`); if (b.status === 'rejected') failed.push(`Flickr (${plain(b.reason?.message, 120)})`);
      const x = a.status === 'fulfilled' ? a.value : [], y = b.status === 'fulfilled' ? b.value : [], photos: Photo[] = [];
      for (let i = 0; i < Math.max(x.length, y.length); i++) for (const p of [x[i], y[i]]) if (p && Math.max(p.width, p.height) >= 600 && !photos.some((o) => o.title === p.title && o.by === p.by)) photos.push(p); // both take turns, the best of each first
      return { photos, failed, again: failed.length ? Math.max(20 * second, ...[...rest.values()].map((t) => t - Date.now())) + second : 0 };
    },
    /** Loads a picture and makes sure that it is one. */
    async load(url: string, until = Date.now() + patience): Promise<{ data: Buffer; type: 'png' | 'jpg' }> {
      const u = new URL(url); if (u.protocol !== 'https:' || !HOSTS.test(u.hostname)) throw new Error('That is not a place photos come from.');
      const r = await patient(url, { redirect: 'error' }, until); if (!r.ok || !r.body) throw new Error(`The photo could not be loaded: ${u.hostname} answered ${r.status}.`);
      const parts: Uint8Array[] = []; let got = 0; for await (const c of r.body as any) { got += c.length; if (got > MOST) throw new Error('The photo is too large.'); parts.push(c); }
      const data = Buffer.concat(parts); if (!imageSize(data)) throw new Error('What came was not a photo.');
      return { data, type: data[0] === 0x89 ? 'png' : 'jpg' };
    },
  };
}
export type PhotoSearch = ReturnType<typeof photoSearch>;
