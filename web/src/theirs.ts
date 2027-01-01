// A friend's game in the usual pages. While one is open, this takes the place of the app's answers for that game: it asks the friend's app and brings what comes
// back into the shape the pages know. Everything else (settings, usage, the own library) goes on as always. Nothing here can change the friend's game.
import type { FriendAssets, FriendReview, FriendTask, FriendWork } from '../../server/friendapp.ts';
import { realApi, type AgentEvent, type Example, type GameItem, type LiveTask, type Visit, type Review, type ReviewFile, type State } from './api.ts';

/** Far above the numbers of the owner's own games. */
const FIRST = 1e12;
export const lookId = (l: Visit) => FIRST + l.friend * 1e6 + l.game;
const last = (path: string) => path.slice(path.lastIndexOf('/') + 1), PICTURE = /\.(png|jpe?g|webp)$/i;

export function friendView(l: Visit, base: Example | null): Example {
  const id = lookId(l), own = `/games/${id}`, ask = <T,>(path: string, body?: unknown) => (base ? base.answer(path, body) : realApi(path, body)) as Promise<T>;
  const look = <T,>(what: string, q: Record<string, string | number> = {}) => ask<T>(`/friends/${l.friend}/look?${new URLSearchParams({ what, ...Object.fromEntries(Object.entries(q).map(([k, v]) => [k, String(v)])) })}`);
  const at = (path: string) => base ? base.file(path) ?? path : `/api/friends/${l.friend}/file?${new URLSearchParams({ path })}`, glbs = new Map<string, string>();
  /** The same thing asked for twice in a moment, by two parts of a page, travels once. */
  const kept = new Map<string, { at: number; p: Promise<any> }>(), once = <T,>(what: string, q: Record<string, string | number>): Promise<T> => { const k = `${what} ${JSON.stringify(q)}`, had = kept.get(k); if (had && Date.now() - had.at < 3000) return had.p; const p = look<T>(what, q); kept.set(k, { at: Date.now(), p }); p.catch(() => kept.delete(k)); if (kept.size > 60) kept.delete(kept.keys().next().value!); return p; };
  const versionOf = (x: { id: number; task: number; version: number; status: string; created: number }): Review => ({ id: x.id, task_id: x.task, version: x.version, sha: `${x.id}`, base: '', summary: '', how_to_check: '', checks: '[]', status: x.status as Review['status'], note: null, created: x.created, method: null, details: null, report: null, sent_back: 0, pictures: null, note_pics: null, large: null, checked: null, joined: null, sounds: null });

  async function state(): Promise<State> {
    const w = await look<FriendWork>('game', { game: l.game }), off = Date.now() - w.now; // their clock may be another one
    return {
      game: { id, name: w.name, path: '', session_id: null, provider: null, created: 0, roblox: null, imported: null }, leadOn: { provider: 'claude', model: '' }, leadBusy: w.busy, unread: 0, leadSince: null, leadText: '', leadLine: w.line ? { text: w.line, since: 0 } : null, maxAgents: 0, idle: [], allPaused: null, now: Date.now(), paused: [], studio: { using: [], waiting: [] }, together: [], questions: [], cleaned: null,
      noChat: !w.messages, messages: (w.messages ?? []).map((m) => ({ id: m.id, role: m.role as 'user', text: m.text, pictures: JSON.stringify(m.pictures.map(last)), page: null, created: m.created })), decisions: w.settled.map((text, i) => ({ id: i + 1, text })),
      tasks: w.tasks.map((t): LiveTask => ({ id: t.id, game_id: id, title: t.title, role: t.role ?? (/model/i.test(t.agent) ? 'modeler' : 'scripter'), brief: '', depends_on: '[]', status: t.status as LiveTask['status'], line: t.line, plays: null, session_id: null, base: null, inbox: '[]', notes: '[]', cost: 0, shot: t.shot && last(t.shot), error: t.error, created: 0, updated: 0, run_ms: t.worked, provider: null, styles: '[]', careful: 0, check_cost: 0, kind: null, urgent: 0, pictures: null, trailer: 0, film: null, agent: t.agent, busy: t.busy, since: t.since === null ? null : t.since + off })),
      reviews: (w.reviews ?? w.tasks.flatMap((t) => t.review ? [{ id: t.review, task: t.id, version: 1, status: 'pending', created: 0 }] : [])).map(versionOf),
    };
  }
  async function version(n: number): Promise<Review> {
    const r = await once<FriendReview>('review', { review: n });
    return { ...versionOf({ id: r.id, task: r.task, version: r.version, status: r.status, created: 0 }), summary: r.summary, details: r.details || null, how_to_check: r.check, checks: JSON.stringify(r.checks), report: r.report || null, sounds: r.sounds ? 'yes' : null, asked: r.asked, pictures: JSON.stringify(r.pictures.map((p) => ({ name: p.name, ...Object.fromEntries((['before', 'after', 'shot', 'video'] as const).flatMap((k) => p[k] ? [[k, last(p[k])]] : [])) }))) };
  }
  async function items(): Promise<GameItem[]> {
    const a = await once<FriendAssets>('assets', { game: l.game });
    return a.models.map((m) => { glbs.set(m.id.slice(6), m.glb); return { id: m.id, kind: 'model', name: m.name, about: m.about, guide: m.guide, pictures: m.pictures.map(at), roles: [], careful: false, saved: m.saved ?? null, tags: m.tags }; });
  }
  return {
    friend: l,
    async answer(path, body) {
      const [to, query = ''] = path.split('?'), part = /^\/(tasks|reviews)\/(\d+)\/([\w-]+)$/.exec(to), n = Number(part?.[2]);
      if (body === undefined) {
        if (to === own) return state(); if (to === `${own}/library`) return items(); if (to === `${own}/sounds`) return (await once<FriendAssets>('assets', { game: l.game })).sounds;
        if (part?.[1] === 'tasks' && part[3] === 'events') return (await once<FriendTask>('task', { task: n })).events.map((e): AgentEvent => ({ id: e.id, kind: e.kind, text: e.text, image: e.image && last(e.image), created: e.created }));
        if (part?.[1] === 'tasks' && part[3] === 'brief') return { brief: (await once<FriendTask>('task', { task: n })).brief };
        if (part?.[1] === 'reviews') switch (part[3]) {
          case 'version': return version(n);
          case 'files': return (await once<FriendReview>('review', { review: n })).files.map((f): ReviewFile => ({ status: f.status, path: f.path, diff: null, ask: f.code }));
          case 'diff': return look('diff', { review: n, path: new URLSearchParams(query).get('path') ?? '' });
          case 'sounds': return look('sounds', { review: n });
        }
      } else if (to === `${own}/library/save`) { kept.clear(); return ask(`/friends/${l.friend}/take`, { game: l.game, item: (body as { item: string }).item }).finally(() => kept.clear()); }
      if (to.startsWith(own) || /^\/(tasks|reviews|questions)\//.test(to)) throw new Error(`Only ${l.name} can do that.`); return ask(path, body);
    },
    file(path) {
      if (path.startsWith('/shots/') || path.startsWith('/sounds/')) return at(path); if (path.startsWith(`/pasted/${id}/`)) return at(`/pasted/${l.game}/${last(path)}`);
      const blob = /^\/api\/reviews\/(\d+)\/blob\?path=(.+)$/.exec(path); if (blob) return at(`/review/${blob[1]}/${decodeURIComponent(blob[2])}`);
      const glb = path.startsWith(`${own}/models/`) && glbs.get(decodeURIComponent(last(path)).replace(/\.glb$/, '')); if (glb) return at(glb); return base ? base.file(path) : path;
    },
    /** Pictures next to a model of theirs come from the same folder, and from nowhere else. */
    beside(url) {
      if (base || !url.startsWith('/api/friends/')) return undefined; const glb = new URLSearchParams(url.slice(url.indexOf('?') + 1)).get('path') ?? '', dir = glb.slice(0, glb.lastIndexOf('/') + 1);
      return (name) => PICTURE.test(name) ? at(dir + (glb.startsWith('/model/') ? encodeURIComponent(name) : name)) : null;
    },
  };
}
