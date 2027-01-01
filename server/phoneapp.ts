// Everything a linked phone may see and do. What is not in this list does not exist for it: no settings, no accounts or keys, no publishing (what it sees of the published game is only to look at),
// no files of the PC apart from the pictures and videos agents made, the owner sent or the library shows, no answers to players, and no cards that change the live game.
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import type { Db, Game, Question, Review, Task } from './db.ts';
import type { Engine } from './engine.ts';
import { UserError } from './engine.ts';
import type { HeardSound } from './sounds.ts';
import { imageSize } from './images.ts';
import type { FeedbackPage } from './feedback.ts';
import type { TrendsApi } from './trends.ts';
import type { NumbersPage, RobloxPage, Store } from './roblox.ts';
import type { Releases } from './releases.ts';
import type { PlanLimit, UsageRow } from './usage.ts';
import type { Numbers } from './numbers.ts';

const MESSAGES = 40, EVENTS = 80, MODEL = 40e6, CODE = 120_000, OLD_TASKS = 15, BIGGEST = 60e6, LONG = 12_000;
/** Cards whose answer stays on this PC. Every other card with an action is answered there. */
const FROM_PHONE = ['maxAgents', 'addModel', 'addShared', 'addFriend', 'notes', 'read', 'label'];
export const onlyOnPc = (q: Pick<Question, 'action'>) => !!q.action && Object.keys(JSON.parse(q.action)).some((k) => !FROM_PHONE.includes(k));

export interface PhoneCard { id: number; from: string; question: string; options: { label: string; detail?: string }[]; /** Notes that would be changed. */ notes?: { path: string; find: string; replace: string }[]; pc: boolean }
export interface PhoneMessage { id: number; role: string; text: string; pictures: string[]; created: number }
export interface PhoneTask { id: number; title: string; agent: string; status: string; busy: boolean; since: number | null; worked: number; line: string; error: string | null; shot: string | null; review: number | null }
export interface PhoneGame { id: number; name: string; now: number; writing: string; busy: boolean; line: string | null; unread: number; paused: number | null; messages: PhoneMessage[]; cards: PhoneCard[]; tasks: PhoneTask[] }
export interface PhonePicture { name: string; before?: string; after?: string; shot?: string; video?: string }
export interface PhoneReview { id: number; task: number; title: string; agent: string; version: number; open: boolean; status: string; summary: string; details: string; check: string; checks: string[]; report: string; asked: string; pictures: PhonePicture[]; files: { status: string; path: string; /** What changed in it can be read. */ code: boolean }[]; /** To turn in 3D. */ models: { path: string; name: string; size: number; /** Too big for a phone. */ big: boolean }[]; /** There are sounds to listen to. */ sounds: boolean }

/** One plan. Without a list it is being asked for, or error says why there is none. */
export interface PhonePlan { name: string; list: PlanLimit[] | null; error: string }
export interface PhoneUsage { plans: PhonePlan[]; /** Dollars on the API key this month. left: null without an amount. */ credit: { left: number | null; may: number; spent: number; since: number; again: number; empty: boolean } | null; /** All of Claude runs on a key. */ paid: boolean; total: { cost: number; tokens: number; runs: number; unpriced: number }; agents: { name: string; model: string; cost: number; tokens: number; runs: number }[]; games: { name: string; cost: number; tokens: number }[] }
/** wait: Roblox is still answering, so ask again. */
export type PhoneNumbers = { wait: true } | { wait: false; needs: NumbersPage['needs']; numbers: (Omit<Numbers, 'fix'> & { fix: { id: string; title: string; why: string }[] }) | null };
/** The game's page on Roblox, without anything about the key. */
export type PhoneRoblox = { wait: true } | { wait: false; link: string | null; title: string; about: string; by: string; icon: string | null; iconWait: boolean; /** shown: null while Roblox checks it. */ images: { id: string; shown: string | null }[]; visibility: 'public' | 'private' | null; stats: { players: number; visits: number; favorites: number } | null; busy: string; problem: string; unsent: boolean;
  /** When it was last published from the app. */ pushed: { at: number; version: number } | null; /** Last saved in its place on Roblox, when it is built there. */ saved: { at: number; version: number; live: boolean } | null; plan: { at: number; publish: boolean; restart: string; every: number } | null; last: Releases['last']; /** Approved and not on Roblox yet. */ todo: { animations: string[]; sounds: string[] } };
export interface PhoneSale { name: string; about: string; price: number | null; onSale: boolean; varies: boolean; icon: string | null }
export type PhoneStore = { wait: true } | { wait: false; passes: PhoneSale[]; products: PhoneSale[]; /** The key may not see developer products. */ needs: boolean; problems: string[] };

/** About the app itself, in every game. */
export interface PhoneApp { /** A newer version waits. Without a name it was built on this PC. */ ready: { name: string } | null; updating: { /** Who still finishes a step. */ names: string[]; other: string; closing: boolean } | null; /** The owner paused everybody. */ paused: { finishing: number } | null; working: number }
/** What players wrote, only to read. connected: false until the owner said on the PC where the game keeps it. */
export type PhoneFeedback = { wait: true } | { wait: false; connected: boolean; problem: string; open: number; more: boolean; messages: { from: string; kind: string; text: string; at: number | null; open: boolean; /** An answer that the player gets when they are in the game again. */ waiting: string | null; replies: { text: string; mine: boolean }[] }[] }
export interface PhoneItem { id: string; name: string; about: string; /** How it was made, or the guide of a style. */ guide: string; tags: string[]; from: string; pictures: string[] }
export interface PhoneLibrary { models: PhoneItem[]; styles: PhoneItem[] }
export interface PhoneTrend { id: number; place: number; name: string; genre: string; players: number; likes: number | null; before: number | null; icon: string | null }
export type PhoneTrends = { wait: true } | { wait: false; fetched: number; comparedTo: number | null; charts: { id: string; name: string; about: string }[]; chart: string; games: PhoneTrend[] }
export type PhoneTrendGame = { wait: true } | { wait: false; description: string; creator: string; visits: number; favorites: number; maxPlayers: number; updated: string; hours: number[]; players: (number | null)[] }

const cut = (s: string | null | undefined, n = LONG) => { const t = s ?? ''; return t.length > n ? `${t.slice(0, n)}\n\n(The rest is on your PC.)` : t; };
const int = (v: unknown) => { if (!Number.isInteger(v) || (v as number) < 1) throw new UserError('Unknown number'); return v as number; };
const words = (v: unknown, need = true) => { if (typeof v !== 'string' || v.length > 20_000) throw new UserError('That text is too long'); if (need && !v.trim()) throw new UserError('Write something first'); return v.trim(); };

export function phoneApp(d: { db: Db; engine: Engine; dataDir: string; /** How full each plan is. */ plans?: () => Promise<{ paid: boolean; list: PhonePlan[] }>; numbers?: (game: number) => Promise<NumbersPage>; /** The game's page on Roblox. picture only fetches what that page shows. */ roblox?: { page: (game: number) => Promise<RobloxPage>; store: (game: number) => Promise<Store>; picture: (game: number, url: string) => Promise<Buffer>; plan: (game: number) => Releases }; app?: { info: () => PhoneApp; update: () => Promise<void>; cancel: () => void; /** Does not wait for the agents. */ hurry: () => void }; feedback?: (game: number) => Promise<FeedbackPage>; charts?: Pick<TrendsApi, 'charts' | 'game' | 'history'>; libraryDir?: string; /** What a model is called. */ model?: (id: string) => string; /** How long a phone waits for one answer from Roblox. */ patience?: number }) {
  const { db, engine } = d, state = (id: number) => engine.state(id);
  const ready = (t: { status: string; busy: boolean }) => t.status === 'review' && !t.busy;
  const message = (m: any): PhoneMessage => ({ id: m.id, role: m.role, text: cut(m.text), pictures: JSON.parse(m.pictures || '[]').map((p: string) => `/pasted/${m.game_id}/${p}`), created: m.created });
  const reviewOf = (id: number) => { const r = db.get<Review>('SELECT * FROM reviews WHERE id=?', id), t = r && db.get<Task>('SELECT * FROM tasks WHERE id=?', r.task_id); if (!r || !t) throw new UserError('That version is not there any more'); return { r, t }; };
  const card = (id: number) => { const q = db.get<Question>('SELECT * FROM questions WHERE id=?', id); if (!q) throw new UserError('That question is not there any more'); return q; };
  const PIC = /\.(png|jpe?g)$/i, shot = (x: unknown) => typeof x === 'string' && x ? `/shots/${x}` : undefined;

  const there = (v: unknown) => { const id = int(v); if (!db.get('SELECT id FROM games WHERE id=?', id)) throw new UserError('That game is not there any more'); return id; }, mine = <T,>(x: T | undefined): T => { if (!x) throw new UserError('This is only possible on your PC.'); return x; };
  /** Roblox can take a while. The phone then hears null, and asks again for the same answer. */
  const asked = new Map<string, Promise<any>>();
  async function inTime<T>(key: string, get: () => Promise<T>): Promise<T | null> {
    let p = asked.get(key) as Promise<T> | undefined; if (!p) { p = get().finally(() => asked.delete(key)); asked.set(key, p); p.catch(() => {}); } let late: NodeJS.Timeout | undefined;
    return Promise.race([p, new Promise<null>((ok) => { late = setTimeout(() => ok(null), d.patience ?? 15_000); })]).finally(() => clearTimeout(late));
  }
  /** Pictures of the Roblox page get a name here, so a phone can only ask for one the page showed, and never names an address itself. */
  const shownThere = new Map<string, { game: number; url: string }>();
  const named = (game: number, url: string | null) => { if (!url) return null; const name = `${createHash('sha256').update(`${game} ${url}`).digest('hex').slice(0, 24)}.png`; shownThere.delete(name); shownThere.set(name, { game, url }); if (shownThere.size > 2000) shownThere.delete(shownThere.keys().next().value!); return `/onroblox/${name}`; };

  /** A picture comes in pieces, one after the other. Only a few at a time, and one that stopped halfway is forgotten. */
  const coming = new Map<string, { game: number; parts: Buffer[]; size: number; at: number }>();
  const pictures = (v: unknown): string[] => { const l = v ?? []; if (!Array.isArray(l) || l.length > 8 || !l.every((x) => typeof x === 'string' && x.length < 80)) throw new UserError('Send up to 8 pictures at a time'); return l; };
  const text = (b: any, pics: string[]) => words(b.text ?? '', !pics.length);
  const saved = (kind: 'models' | 'styles', id: string) => { try { return kind === 'models' ? engine.models.get(id) : engine.styles.get(id); } catch { throw new UserError('That is not in the library any more'); } };
  const sent = (t: Task, e: any) => e.kind !== 'owner' ? null : /\n\n(?:A picture|\d pictures) with it: ([\w., -]+)$/.exec(e.text);

  const can: Record<string, (b: any) => unknown> = {
    games: () => db.all<Game>('SELECT * FROM games ORDER BY id DESC').map((g) => ({ id: g.id, name: g.name, asks: db.get<{ n: number }>('SELECT COUNT(*) n FROM questions WHERE game_id=? AND answer IS NULL', g.id)!.n, ready: db.get<{ n: number }>(`SELECT COUNT(*) n FROM tasks WHERE game_id=? AND status='review'`, g.id)!.n })),
    game(b): PhoneGame {
      const s = state(int(b.game)), over = new Set(['approved', 'undone', 'denied', 'unneeded']), old = s.tasks.filter((t) => over.has(t.status)).sort((a, z) => z.updated - a.updated).slice(0, OLD_TASKS), latest = new Map(s.reviews.map((r) => [r.task_id, r.id]));
      return { id: s.game.id, name: s.game.name, now: s.now, writing: cut(s.leadText), busy: s.leadBusy, line: s.leadLine?.text ?? null, unread: s.unread, paused: s.paused.length ? Math.max(...s.paused.map((p) => p.until)) : null, messages: (s.messages as any[]).filter((m) => m.id > (Number.isInteger(b.after) ? b.after : 0)).slice(-MESSAGES).map(message),
        cards: (s.questions as Question[]).filter((q) => q.answer === null).map((q) => { const act = q.action ? JSON.parse(q.action) : {}, pc = onlyOnPc(q); return { id: q.id, from: q.task_id === null ? 'The orchestrator' : s.tasks.find((t) => t.id === q.task_id)?.agent ?? 'An agent', question: cut(q.question), options: pc ? [] : JSON.parse(q.options), ...(act.notes ? { notes: act.notes } : {}), pc }; }),
        tasks: [...s.tasks.filter((t) => !over.has(t.status)), ...old].map((t) => ({ id: t.id, title: t.title, agent: t.agent, status: t.status, busy: t.busy, since: t.since, worked: t.run_ms, line: cut(t.line, 300), error: t.error && cut(t.error, 600), shot: shot(t.shot) ?? null, review: ready(t) ? latest.get(t.id) ?? null : null })) };
    },
    older: (b) => db.all<any>('SELECT * FROM (SELECT * FROM messages WHERE game_id=? AND id<? ORDER BY id DESC LIMIT ?) ORDER BY id', int(b.game), int(b.before), MESSAGES).map(message),
    task(b) { const t = db.get<Task>('SELECT * FROM tasks WHERE id=?', int(b.task)); if (!t) throw new UserError('That task is not there any more'); return { brief: cut(t.brief), events: db.all<any>('SELECT * FROM (SELECT * FROM events WHERE task_id=? ORDER BY id DESC LIMIT ?) ORDER BY id', t.id, EVENTS).map((e) => { const p = sent(t, e); return { id: e.id, kind: e.kind, text: cut(p ? e.text.slice(0, p.index) : e.text, 1500), image: shot(e.image) ?? null, pictures: p ? p[1].split(', ').map((x) => `/pasted/${t.game_id}/${x}`) : [], created: e.created }; }) }; },
    async review(b): Promise<PhoneReview> {
      const { r, t } = reviewOf(int(b.review)), s = state(t.game_id).tasks.find((x) => x.id === t.id)!, files = await engine.reviewFiles(r.id), before = db.get<Review>(`SELECT * FROM reviews WHERE task_id=? AND id<? AND status='changes' ORDER BY id DESC LIMIT 1`, t.id, r.id);
      const made = (JSON.parse(r.pictures || '[]') as any[]).map((p) => ({ name: String(p.name), before: shot(p.before), after: shot(p.after), shot: shot(p.shot), video: shot(p.video) })), own = files.filter((f) => f.status !== 'D' && PIC.test(f.path) && !/textures\//i.test(f.path)).slice(0, 12).map((f) => ({ name: f.path.split('/').at(-1)!, shot: `/review/${r.id}/${f.path}` }));
      const models = (await Promise.all(files.filter((f) => f.status !== 'D' && /\.glb$/i.test(f.path)).slice(0, 24).map(async (f) => ({ path: `/review/${r.id}/${f.path}`, name: f.path.split('/').at(-1)!.replace(/\.glb$/i, ''), size: await engine.reviewSize(r.id, f.path).catch(() => 0) })))).filter((m) => m.size).map((m) => ({ ...m, big: m.size > MODEL }));
      return { id: r.id, task: t.id, title: t.title, agent: s.agent, version: r.version, open: r.status === 'pending' && ready(s), status: r.status, summary: cut(r.summary), details: cut(r.details), check: cut(r.how_to_check), checks: JSON.parse(r.checks || '[]'), report: cut(r.report), asked: before?.note ? cut(before.note) : '', pictures: [...made, ...own], files: files.slice(0, 200).map((f) => ({ status: f.status, path: f.path, code: !!f.diff })), models, sounds: !!r.sounds };
    },
    /** What changed in one file of a version. */
    async code(b): Promise<{ text: string; more: boolean }> { const { r } = reviewOf(int(b.review)), path = words(b.path), f = (await engine.reviewFiles(r.id)).find((x) => x.path === path); if (!f?.diff) throw new UserError('This file can only be looked at on your PC.'); const more = f.diff.length > CODE; return { text: more ? f.diff.slice(0, f.diff.lastIndexOf('\n', CODE)) : f.diff, more }; },
    sounds: (b): Promise<HeardSound[]> => engine.reviewSounds(reviewOf(int(b.review)).r.id),
    async file(b) {
      const path = words(b.path), wav = path.match(/^\/sounds\/([\da-f]{16}\.wav)$/), full3d = /\.glb$/i, lib = path.match(/^\/library\/(models|styles)\/([a-z0-9-]+)\/([\w][\w.-]*)$/), shop = path.match(/^\/onroblox\/([\da-f]{24}\.png)$/); if (shop) { const x = shownThere.get(shop[1]); if (!x) throw new UserError('This picture is not there any more'); return limited([await mine(d.roblox).picture(x.game, x.url).catch(() => { throw new UserError('This picture did not load'); })]); }
      if (lib) { const dir = mine(d.libraryDir), x = saved(lib[1] as 'models', lib[2]), full = join(dir, lib[1], lib[2], 'pictures', lib[3]); if (!PIC.test(lib[3]) || !x.pictures.includes(lib[3]) || !existsSync(full)) throw new UserError('This picture is not there any more'); return limited(createReadStream(full, { highWaterMark: 128 * 1024 })); }
      const at = path.match(/^\/(?:shots|pasted\/(\d+))\/([\w-][\w.-]*)$/), of = path.match(/^\/review\/(\d+)\/(.+)$/);
      if (wav) { const full = join(d.dataDir, 'sounds', wav[1]); if (!existsSync(full)) throw new UserError('This sound is not there any more'); return limited(createReadStream(full, { highWaterMark: 128 * 1024 })); }
      if (of) { if (!PIC.test(of[2]) && !full3d.test(of[2])) throw new UserError('Only pictures and models can be opened here'); const { r } = reviewOf(Number(of[1])); if (full3d.test(of[2]) && await engine.reviewSize(r.id, of[2]).catch(() => 0) > MODEL) throw new UserError('This model is too big for the phone. Look at it on your PC.'); const p = engine.reviewBlob(r.id, of[2]); p.on('error', () => p.stdout.destroy(new UserError('This picture is not there any more'))); p.stderr.resume(); return limited(p.stdout); }
      if (!at || !['.png', '.jpg', '.jpeg', '.mp4', '.webp'].includes(extname(at[2]).toLowerCase())) throw new UserError('Only pictures and videos can be opened here');
      const full = join(at[1] ? engine.pictureDir(Number(at[1])) : join(d.dataDir, 'shots'), at[2]); if (!existsSync(full) || !statSync(full).isFile()) throw new UserError('This picture is not there any more'); if (statSync(full).size > BIGGEST) throw new UserError('This is too big for the phone. Look at it on your PC.'); return limited(createReadStream(full, { highWaterMark: 128 * 1024 }));
    },
    /** Only to look at: what is left, and what used the most. */
    async usage(b): Promise<PhoneUsage> {
      const days = [1, 7, 30].includes(b.days) ? b.days : 7, u = engine.usage(days === 1 ? new Date().setHours(0, 0, 0, 0) : Date.now() - days * 864e5, null), c = engine.credit(), p = await d.plans?.() ?? { paid: false, list: [] }, tokens = (r: { input: number; output: number }) => r.input + r.output;
      const row = (r: UsageRow) => ({ name: r.name, cost: r.cost, tokens: tokens(r) });
      return { plans: p.list, paid: p.paid, credit: c.how ? { left: c.left, may: Math.max(0, c.month - c.keep), spent: c.spent, since: c.since, again: c.again, empty: c.empty } : null, total: { cost: u.total.cost, tokens: tokens(u.total), runs: u.total.runs, unpriced: u.total.unpriced }, agents: u.agents.slice(0, 8).map((r) => ({ ...row(r), runs: r.runs, model: r.model ? d.model?.(r.model) ?? r.model : '' })), games: u.games.slice(0, 8).map(row) };
    },
    /** How the published game does. Roblox can take a minute, so the phone hears that it goes on and asks again. */
    async numbers(b): Promise<PhoneNumbers> {
      const game = there(b.game), get = mine(d.numbers), v = await inTime(`numbers ${game}`, () => get(game)); if (!v) return { wait: true };
      return { wait: false, needs: v.needs, numbers: v.numbers && { ...v.numbers, fix: v.numbers.fix.map(({ id, title, why }) => ({ id, title, why })) } };
    },
    /** The game's page on Roblox, only to look at: changing it and publishing stay on the PC. */
    async roblox(b): Promise<PhoneRoblox> {
      const game = there(b.game), r = mine(d.roblox), p = await inTime(`page ${game}`, () => r.page(game)); if (!p) return { wait: true }; const { plan, last } = r.plan(game), off = (l: { name: string; state: string }[]) => l.filter((x) => x.state !== 'on').map((x) => x.name).slice(0, 100);
      return { wait: false, link: p.linked && `https://www.roblox.com/games/${Number(p.linked.place)}`, title: p.title, about: cut(p.about), by: p.info?.by || p.group?.name || '', icon: named(game, p.icon), iconWait: p.iconWait, images: p.images.map((x) => ({ id: x.id, shown: named(game, x.url) })), visibility: p.visibility, stats: p.info && { players: p.info.players, visits: p.info.visits, favorites: p.info.favorites }, busy: p.busy, problem: cut(p.problem, 1500), unsent: p.unsent,
        pushed: p.pushed && { at: p.pushed.at, version: p.pushed.version }, saved: p.online?.saved ? { at: p.online.saved.at, version: p.online.saved.version, live: p.online.saved.live } : null, plan: plan && { at: plan.at, publish: plan.publish, restart: plan.restart, every: plan.every }, last, todo: { animations: off(p.animations), sounds: off(p.sounds) } };
    },
    async store(b): Promise<PhoneStore> {
      const game = there(b.game), r = mine(d.roblox), s = await inTime(`store ${game}`, () => r.store(game).catch((e) => { throw new UserError(e.message); })); if (!s) return { wait: true }; const row = (l: Store['passes']): PhoneSale[] => l.slice(0, 200).map((x) => ({ name: x.name, about: cut(x.about, 1000), price: x.price, onSale: x.onSale, varies: x.varies, icon: named(game, x.icon) }));
      return { wait: false, passes: row(s.passes), products: row(s.products), needs: s.needs, problems: s.problems };
    },
    app: (): PhoneApp => mine(d.app).info(),
    updateNow: async () => { await mine(d.app).update(); return d.app!.info(); },
    updateStop: () => { mine(d.app).cancel(); return d.app!.info(); },
    updateHurry: () => { mine(d.app).hurry(); return d.app!.info(); },
    pauseAll: (b) => { if (b.on === true) engine.easeOff(undefined, true); else if (b.on === false) engine.goOn(true); else throw new UserError('Unknown choice'); return d.app?.info() ?? null; },
    /** What players wrote. Answering and closing stay on the PC. */
    async feedback(b): Promise<PhoneFeedback> {
      const game = there(b.game), get = mine(d.feedback), f = await inTime(`feedback ${game}`, () => get(game)); if (!f) return { wait: true }; const open = f.messages.filter((m) => m.open && !m.waiting), rest = f.messages.filter((m) => !m.open || m.waiting);
      return { wait: false, connected: !!f.at, problem: cut(f.problem, 600), open: open.length, more: f.more || open.length > 100 || rest.length > 50, messages: [...open.slice(0, 100), ...rest.slice(0, 50)].map((m) => ({ from: m.name, kind: cut(m.kind, 60), text: cut(m.text, 2000), at: m.at, open: m.open && !m.waiting, waiting: m.waiting && cut(m.waiting.text, 2000), replies: m.replies.slice(0, 20).map((r) => ({ text: cut(r.text, 2000), mine: r.mine })) })) };
    },
    /** What is kept for every game. Using, changing and sharing it stay on the PC. */
    library(): PhoneLibrary {
      mine(d.libraryDir); const row = (kind: 'models' | 'styles') => (x: { id: string; name: string; about: string; how?: string; guide?: string; tags?: string[]; game?: string; by?: string; pictures: string[] }): PhoneItem => ({ id: x.id, name: x.name, about: cut(x.about, 600), guide: cut(x.how ?? x.guide, 4000), tags: x.tags ?? [], from: x.by ? `By ${x.by}` : x.game ? `From ${x.game}` : '', pictures: x.pictures.filter((p) => PIC.test(p)).slice(0, 12).map((p) => `/library/${kind}/${x.id}/${p}`) });
      return { models: engine.models.list().slice(0, 300).map(row('models')), styles: engine.styles.list().slice(0, 300).map(row('styles')) };
    },
    /** One of Roblox's charts at a time. */
    async trends(b): Promise<PhoneTrends> {
      const c = mine(d.charts), t = await inTime('trends', () => c.charts()); if (!t) return { wait: true }; const one = t.charts.find((x) => x.id === b.chart) ?? t.charts.find((x) => x.id === 'top-trending') ?? t.charts[0]; if (!one) throw new UserError('Roblox returned no charts');
      return { wait: false, fetched: t.fetched, comparedTo: t.comparedTo, charts: t.charts.map((x) => ({ id: x.id, name: x.name, about: x.about })), chart: one.id, games: one.games.slice(0, 100).map((g) => ({ id: g.universeId, place: g.placeId, name: g.name, genre: g.genre, players: g.players, likes: g.likes, before: g.before, icon: named(0, g.icon) })) };
    },
    async trend(b): Promise<PhoneTrendGame> {
      const c = mine(d.charts), id = int(b.id), v = await inTime(`trend ${id}`, () => Promise.all([c.game(id), c.history([id], 168, 4)])); if (!v) return { wait: true }; const [g, h] = v;
      return { wait: false, description: cut(g.description, 3000), creator: String(g.creator ?? ''), visits: g.visits ?? 0, favorites: g.favorites ?? 0, maxPlayers: g.maxPlayers ?? 0, updated: String(g.updated ?? ''), hours: h.hours, players: h.players[id] ?? [] };
    },
    /** A picture for the orchestrator or an agent, made small by the phone. The last piece answers with its name. */
    picture(b): { key: string; name: string | null } {
      const game = there(b.game), now = Date.now(); for (const [k, x] of coming) if (now - x.at > 60_000) coming.delete(k);
      if (typeof b.data !== 'string' || !b.data || b.data.length > 130_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b.data)) throw new UserError('That picture did not arrive whole. Try again.');
      let key = b.key; if (key === undefined) { if (coming.size >= 4) throw new UserError('Too many pictures at once. Try again in a moment.'); key = randomUUID(); coming.set(key, { game, parts: [], size: 0, at: now }); }
      const x = typeof key === 'string' ? coming.get(key) : undefined; if (!x || x.game !== game || b.at !== x.parts.length) { if (x) coming.delete(key); throw new UserError('That picture did not arrive whole. Try again.'); }
      const part = Buffer.from(b.data, 'base64'); x.parts.push(part); x.size += part.length; x.at = now; if (x.size > 12e6) { coming.delete(key); throw new UserError('That picture is too big'); } if (b.last !== true) return { key, name: null };
      coming.delete(key); const all = Buffer.concat(x.parts); if (!imageSize(all)) throw new UserError('Only PNG and JPG pictures can be added'); return { key, name: engine.addPicture(game, all).name };
    },
    chat: (b) => { const p = pictures(b.pictures); engine.chat(int(b.game), text(b, p), p); },
    hush: (b) => { engine.stopLead(int(b.game)); },
    answer: (b) => { const q = card(int(b.card)); if (onlyOnPc(q)) throw new UserError('This one can only be answered on your PC.'); engine.answer(q.id, words(b.text)); },
    close: (b) => { const q = card(int(b.card)); if (onlyOnPc(q)) throw new UserError('This one can only be answered on your PC.'); engine.dismiss(q.id); },
    write: (b) => { const p = pictures(b.pictures); engine.message(int(b.task), text(b, p), 'owner', p); },
    stop: (b) => { engine.stop(int(b.task)); },
    resume: (b) => { engine.resume(int(b.task)); },
    async decide(b) { const { r } = reviewOf(int(b.review)); if (!['approve', 'deny', 'change'].includes(b.action)) throw new UserError('Unknown decision'); const p = b.action === 'change' ? pictures(b.pictures) : []; const picks = Object.fromEntries(Object.entries(b.action === 'approve' && b.sounds && typeof b.sounds === 'object' ? b.sounds : {}).slice(0, 100).filter(([, v]) => Number.isInteger(v))) as Record<string, number>; await engine.decide(r.id, b.action, words(b.note ?? '', b.action === 'change' && !p.length), p, 'owner', picks); },
  };
  return async (what: string, body: any) => { if (!Object.hasOwn(can, what)) throw new UserError('This is only possible on your PC.'); return await can[what](body && typeof body === 'object' ? body : {}) as any; };
}
async function* limited(s: AsyncIterable<Uint8Array> | Iterable<Uint8Array>) { let n = 0; for await (const x of s) { n += x.length; if (n > BIGGEST) throw new UserError('This is too big for the phone. Look at it on your PC.'); yield x; } }
