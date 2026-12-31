// Keeps an installed copy up to date from the releases on GitHub. Nothing here installs anything by itself: main.mjs does, when the app closes.
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';

export const REPO = 'https://github.com/16austin16/Brick-Foreman';
const FEED = 'https://api.github.com/repos/16austin16/Brick-Foreman/releases?per_page=20', FILE = /^Brick-Foreman-Setup-(\d+\.\d+\.\d+(?:-[a-z]+\.\d+)?)\.exe$/;
/** Below 0 when a is older than b. A beta is older than the version it leads to. */
export function compare(a, b) {
  const parts = (v) => { const [n, pre = ''] = v.replace(/^v/, '').split('-'); return [...n.split('.').map(Number), pre ? 0 : 1, pre.replace(/\.\d+$/, ''), Number(/\.(\d+)$/.exec(pre)?.[1] ?? 0)]; };
  const x = parts(a), y = parts(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1; return 0;
}
/** The newest release this copy should go to. Somebody on a finished version is not moved to a beta. */
export function newer(releases, version, start = `${REPO}/releases/download/`) {
  let best = null;
  for (const r of Array.isArray(releases) ? releases : []) for (const a of r.draft ? [] : r.assets ?? []) {
    const v = FILE.exec(a.name)?.[1], sha256 = /^sha256:([0-9a-f]{64})$/.exec(a.digest ?? '')?.[1];
    if (!v || !sha256 || !String(a.browser_download_url).startsWith(start) || compare(v, version) <= 0 || (v.includes('-') && !version.includes('-')) || (best && compare(v, best.version) <= 0)) continue;
    best = { version: v, sha256, url: a.browser_download_url, name: a.name };
  }
  return best;
}
/** What the releases after this version up to that one say about themselves, newest first. */
export function newsOf(releases, version, upTo) {
  return (Array.isArray(releases) ? releases : []).flatMap((r) => { const v = r.draft ? undefined : (r.assets ?? []).map((a) => FILE.exec(a.name)?.[1]).find(Boolean), text = typeof r.body === 'string' ? r.body.replace(/\r/g, '').trim().slice(0, 20_000) : ''; return v && text && compare(v, version) > 0 && compare(v, upTo) <= 0 && (!v.includes('-') || version.includes('-')) ? [{ version: v, text }] : []; }).sort((a, b) => compare(b.version, a.version));
}
/** For a copy built from the source code: the points in the change log that its own does not have, under their headings. */
export function changesSince(own, next) {
  const lines = (t) => t.replace(/\r/g, '').split('\n'), had = new Set(lines(own).filter((l) => l.startsWith('- '))), out = []; let head = '', section = 0;
  for (const l of lines(next)) {
    if (l.startsWith('## ')) { section++; head = ''; } else if (/^\*\*[^*]+\*\*$/.test(l)) head = l;
    if (!own && section > 1) break; // an older build kept no change log: then only what is not released yet
    if (section && l.startsWith('- ') && !had.has(l)) { if (head) { out.push(`${out.length ? '\n' : ''}${head}`); head = ''; } out.push(l); }
  }
  return out.join('\n').slice(0, 20_000);
}
const sum = (file) => new Promise((ok, no) => { const h = createHash('sha256'); createReadStream(file).on('data', (d) => h.update(d)).on('error', no).on('end', () => ok(h.digest('hex'))); });

/** state: idle (nothing looked for yet), looking, newest, loading, ready, failed. */
export function updater({ version, dir, changed, feed = FEED, start, ask = fetch }) {
  let now = { state: 'idle', version, next: '', percent: null, error: '', news: [] }, busy = null, ready = null;
  const set = (x) => { now = { ...now, ...x }; changed(now); };
  async function look() {
    if (!ready) set({ state: 'looking', error: '' });
    const res = await ask(feed, { headers: { 'User-Agent': 'brick-foreman', Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(res.status === 404 ? 'there are no releases to see' : `GitHub answered ${res.status}`);
    const list = await res.json(), got = newer(list, version, start), news = got ? newsOf(list, version, got.version) : [], file = got && join(dir, got.name);
    if (existsSync(dir)) for (const f of readdirSync(dir)) if (f !== got?.name) rmSync(join(dir, f), { force: true }); // older ones, and halves of a download
    if (!got) { ready = null; return set({ state: 'newest', next: '', news }); }
    if (ready?.version === got.version && existsSync(file)) return;
    if (existsSync(file) && await sum(file) === got.sha256) { ready = { ...got, file }; return set({ state: 'ready', next: got.version, percent: null, news }); }
    ready = null; set({ state: 'loading', next: got.version, percent: 0, news }); mkdirSync(dir, { recursive: true });
    const part = `${file}.part`, r = await ask(got.url); if (!r.ok || !r.body) throw new Error(`GitHub answered ${r.status}`);
    const size = Number(r.headers.get('content-length')) || 0, out = createWriteStream(part), h = createHash('sha256'); let done = 0, broken = null; out.on('error', (e) => { broken = e; });
    for await (const c of r.body) { if (broken) break; h.update(c); done += c.length; if (!out.write(c)) await once(out, 'drain').catch(() => {}); const percent = size ? Math.floor(done / size * 100) : null; if (percent !== now.percent) set({ percent }); }
    await new Promise((ok) => { if (broken) ok(); else { out.once('close', ok); out.end(); } }); if (broken) throw broken;
    if (h.digest('hex') !== got.sha256) { rmSync(part, { force: true }); throw new Error('the download was damaged'); }
    renameSync(part, file); ready = { ...got, file }; set({ state: 'ready', percent: null });
  }
  return {
    info: () => now,
    check: () => busy ??= look().catch((e) => { if (!ready) set({ state: 'failed', percent: null, error: e.name === 'TimeoutError' || e.message === 'fetch failed' ? 'GitHub could not be reached' : e.message }); }).finally(() => { busy = null; }),
    /** The checked installer, looked at once more right before it is used. */
    async installer() { if (!ready) return null; const { file, sha256 } = ready; if (await sum(file).catch(() => '') === sha256) return file; ready = null; rmSync(file, { force: true }); set({ state: 'failed', error: 'the download was damaged' }); return null; },
  };
}
