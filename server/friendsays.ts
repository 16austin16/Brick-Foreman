// The answers of a friend's app, brought into the shape they should have. The other app may be changed or broken: whatever it says, the page and the orchestrator
// only get texts, numbers and lists of the expected kind and length, and addresses of files only in the form the app itself makes.
import type { FriendAssets, FriendGame, FriendReview, FriendTask, FriendWork } from './friendapp.ts';
import type { HeardSound } from './sounds.ts';

const STATUS = new Set(['queued', 'running', 'checking', 'waiting', 'review', 'approved', 'undone', 'denied', 'unneeded', 'stopped', 'failed']), ROLES = new Set(['user', 'assistant', 'app']), VERSION = new Set(['pending', 'approved', 'undone', 'denied', 'changes', 'replaced']);
const obj = (v: unknown): any => v && typeof v === 'object' && !Array.isArray(v) ? v : {}, str = (v: unknown, most = 25_000) => typeof v === 'string' ? v.slice(0, most) : '', line = (v: unknown, most = 200) => str(v, most * 4).replace(/[\s\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').trim().slice(0, most);
const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? v : 0, whole = (v: unknown) => Number.isSafeInteger(v) && (v as number) > 0 ? v as number : 0, when = (v: unknown) => Math.min(8e15, Math.max(0, num(v))), yes = (v: unknown) => v === true;
const all = <T>(v: unknown, most: number, f: (x: any) => T | null): T[] => (Array.isArray(v) ? v.slice(0, most) : []).flatMap((x) => { const r = f(x); return r === null ? [] : [r]; });
const file = (v: unknown, kind = /^\/(?:shots|pasted|review|sounds|models|model)\/./) => typeof v === 'string' && v.length < 600 && kind.test(v) && !/[\u0000-\u001f\\?#]/.test(v) ? v : null, files = (v: unknown, most = 12) => all(v, most, (x) => file(x)), some = (v: unknown) => file(v) ?? undefined;
const bars = (v: unknown) => all(v, 400, (x) => typeof x === 'number' && x >= 0 && x <= 1 ? x : 0), sound = (v: unknown) => typeof v === 'string' && /^[\da-f]{16}$/.test(v) ? v : null;

export const says = {
  games: (v: unknown): FriendGame[] => all(v, 200, (x) => whole(x?.id) ? { id: x.id, name: line(x.name, 80) || 'A game', working: num(x.working), ready: num(x.ready), place: whole(x.place) || null } : null),
  game(v: unknown): FriendWork {
    const g = obj(v);
    return { id: whole(g.id), name: line(g.name, 80) || 'A game', now: when(g.now), line: g.line === null ? null : line(g.line, 300), busy: yes(g.busy), settled: all(g.settled, 500, (x) => str(x, 4000) || null),
      tasks: all(g.tasks, 400, (t) => whole(t?.id) ? { id: t.id, title: line(t.title), agent: line(t.agent, 60), status: STATUS.has(t.status) ? t.status : 'queued', busy: yes(t.busy), since: typeof t.since === 'number' ? when(t.since) : null, worked: when(t.worked), line: str(t.line, 400), error: typeof t.error === 'string' ? str(t.error, 800) : null, shot: file(t.shot), review: whole(t.review) || null, ...(t.role === 'scripter' || t.role === 'modeler' ? { role: t.role } : {}) } : null),
      ...(Array.isArray(g.reviews) ? { reviews: all(g.reviews, 800, (r) => whole(r?.id) && whole(r.task) ? { id: r.id, task: r.task, version: num(r.version), status: VERSION.has(r.status) ? r.status : 'replaced', created: when(r.created) } : null) } : {}),
      messages: Array.isArray(g.messages) ? all(g.messages, 300, (m) => whole(m?.id) ? { id: m.id, role: ROLES.has(m.role) ? m.role : 'app', text: str(m.text), pictures: files(m.pictures), created: when(m.created) } : null) : null };
  },
  task(v: unknown): FriendTask { const t = obj(v); return { brief: str(t.brief), review: whole(t.review) || null, events: all(t.events, 1000, (e) => whole(e?.id) ? { id: e.id, kind: /^[a-z]{1,20}$/.test(e.kind) ? e.kind : 'text', text: str(e.text, 2000), image: file(e.image), pictures: files(e.pictures), created: when(e.created) } : null) }; },
  review(v: unknown): FriendReview {
    const r = obj(v);
    return { id: whole(r.id), task: whole(r.task), title: line(r.title), agent: line(r.agent, 60), version: num(r.version), status: line(r.status, 20), summary: str(r.summary), details: str(r.details), check: str(r.check), checks: all(r.checks, 100, (x) => str(x, 500) || null), report: str(r.report), asked: str(r.asked), sounds: yes(r.sounds),
      pictures: all(r.pictures, 60, (p) => p && typeof p === 'object' ? { name: line(p.name), before: some(p.before), after: some(p.after), shot: some(p.shot), video: some(p.video) } : null),
      files: all(r.files, 300, (f) => typeof f?.path === 'string' ? { status: line(f.status, 4), path: line(f.path, 400), code: yes(f.code) } : null), models: all(r.models, 30, (m) => file(m?.path, /^\/review\/\d+\/.+\.glb$/i) ? { path: m.path, name: line(m.name, 80), size: num(m.size), big: yes(m.big) } : null) };
  },
  diff(v: unknown) { const d = obj(v); return { text: str(d.text, 600_000), more: yes(d.more) }; },
  sounds: (v: unknown): HeardSound[] => all(v, 60, (s) => s && typeof s === 'object' ? { name: line(s.name, 80), about: line(s.about, 400), loop: yes(s.loop), picked: Number.isInteger(s.picked) ? s.picked : null, takes: all(s.takes, 12, (t) => sound(t?.key) ? { about: line(t.about, 200), key: t.key, seconds: num(t.seconds), bars: bars(t.bars), says: line(t.says, 400) } : null) } : null),
  assets(v: unknown): FriendAssets {
    const a = obj(v);
    return { problem: line(a.problem, 300), sounds: all(a.sounds, 500, (s) => sound(s?.key) ? { name: line(s.name, 80), about: line(s.about, 400), says: line(s.says, 400), loop: yes(s.loop), seconds: num(s.seconds), bars: bars(s.bars), key: s.key } : null),
      models: all(a.models, 2000, (m) => typeof m?.id === 'string' && /^model-[^\u0000-\u001f/\\]{1,90}$/.test(m.id) && file(m.glb, /^\/model\/\d+\/[^/]+\/model\.glb$/) ? { id: m.id, name: line(m.name, 100) || m.id.slice(6), about: str(m.about, 4000), guide: str(m.guide), tags: all(m.tags, 20, (t) => line(t, 40) || null), pictures: files(m.pictures, 8), glb: m.glb, size: num(m.size), bytes: num(m.bytes), editable: yes(m.editable), file: line(m.file, 90), key: str(m.key, 200) } : null) };
  },
};
export type Saying = keyof typeof says;
