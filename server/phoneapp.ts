// Everything a linked phone may see and do. What is not in this list does not exist for it: no settings, no accounts or keys, nothing about the published game,
// no files of the PC apart from the pictures and videos agents made or the owner sent, and no cards that change the live game.
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import type { Db, Game, Question, Review, Task } from './db.ts';
import type { Engine } from './engine.ts';
import { UserError } from './engine.ts';
import type { NumbersPage } from './roblox.ts';
import type { PlanLimit, UsageRow } from './usage.ts';
import type { Numbers } from './numbers.ts';

const MESSAGES = 40, EVENTS = 80, OLD_TASKS = 15, BIGGEST = 60e6, LONG = 12_000;
/** Cards whose answer stays on this PC. Every other card with an action is answered there. */
const FROM_PHONE = ['maxAgents', 'addModel', 'addShared', 'notes', 'read', 'label'];
export const onlyOnPc = (q: Pick<Question, 'action'>) => !!q.action && Object.keys(JSON.parse(q.action)).some((k) => !FROM_PHONE.includes(k));

export interface PhoneCard { id: number; from: string; question: string; options: { label: string; detail?: string }[]; /** Notes that would be changed. */ notes?: { path: string; find: string; replace: string }[]; pc: boolean }
export interface PhoneMessage { id: number; role: string; text: string; pictures: string[]; created: number }
export interface PhoneTask { id: number; title: string; agent: string; status: string; busy: boolean; since: number | null; worked: number; line: string; error: string | null; shot: string | null; review: number | null }
export interface PhoneGame { id: number; name: string; now: number; writing: string; busy: boolean; line: string | null; unread: number; paused: number | null; messages: PhoneMessage[]; cards: PhoneCard[]; tasks: PhoneTask[] }
export interface PhonePicture { name: string; before?: string; after?: string; shot?: string; video?: string }
export interface PhoneReview { id: number; task: number; title: string; agent: string; version: number; open: boolean; status: string; summary: string; details: string; check: string; checks: string[]; report: string; asked: string; pictures: PhonePicture[]; files: { status: string; path: string }[] }

/** One plan. Without a list it is being asked for, or error says why there is none. */
export interface PhonePlan { name: string; list: PlanLimit[] | null; error: string }
export interface PhoneUsage { plans: PhonePlan[]; /** Dollars on the API key this month. left: null without an amount. */ credit: { left: number | null; may: number; spent: number; since: number; again: number; empty: boolean } | null; /** All of Claude runs on a key. */ paid: boolean; total: { cost: number; tokens: number; runs: number; unpriced: number }; agents: { name: string; model: string; cost: number; tokens: number; runs: number }[]; games: { name: string; cost: number; tokens: number }[] }
/** wait: Roblox is still answering, so ask again. */
export type PhoneNumbers = { wait: true } | { wait: false; needs: NumbersPage['needs']; numbers: (Omit<Numbers, 'fix'> & { fix: { id: string; title: string; why: string }[] }) | null };

const cut = (s: string | null | undefined, n = LONG) => { const t = s ?? ''; return t.length > n ? `${t.slice(0, n)}\n\n(The rest is on your PC.)` : t; };
const int = (v: unknown) => { if (!Number.isInteger(v) || (v as number) < 1) throw new UserError('Unknown number'); return v as number; };
const words = (v: unknown, need = true) => { if (typeof v !== 'string' || v.length > 20_000) throw new UserError('That text is too long'); if (need && !v.trim()) throw new UserError('Write something first'); return v.trim(); };

export function phoneApp(d: { db: Db; engine: Engine; dataDir: string; /** How full each plan is. */ plans?: () => Promise<{ paid: boolean; list: PhonePlan[] }>; numbers?: (game: number) => Promise<NumbersPage>; /** What a model is called. */ model?: (id: string) => string; /** How long a phone waits for one answer about the numbers. */ patience?: number }) {
  const { db, engine } = d, state = (id: number) => engine.state(id);
  const ready = (t: { status: string; busy: boolean }) => t.status === 'review' && !t.busy;
  const message = (m: any): PhoneMessage => ({ id: m.id, role: m.role, text: cut(m.text), pictures: JSON.parse(m.pictures || '[]').map((p: string) => `/pasted/${m.game_id}/${p}`), created: m.created });
  const reviewOf = (id: number) => { const r = db.get<Review>('SELECT * FROM reviews WHERE id=?', id), t = r && db.get<Task>('SELECT * FROM tasks WHERE id=?', r.task_id); if (!r || !t) throw new UserError('That version is not there any more'); return { r, t }; };
  const card = (id: number) => { const q = db.get<Question>('SELECT * FROM questions WHERE id=?', id); if (!q) throw new UserError('That question is not there any more'); return q; };
  const PIC = /\.(png|jpe?g)$/i, shot = (x: unknown) => typeof x === 'string' && x ? `/shots/${x}` : undefined;

  const can: Record<string, (b: any) => unknown> = {
    games: () => db.all<Game>('SELECT * FROM games ORDER BY id DESC').map((g) => ({ id: g.id, name: g.name, asks: db.get<{ n: number }>('SELECT COUNT(*) n FROM questions WHERE game_id=? AND answer IS NULL', g.id)!.n, ready: db.get<{ n: number }>(`SELECT COUNT(*) n FROM tasks WHERE game_id=? AND status='review'`, g.id)!.n })),
    game(b): PhoneGame {
      const s = state(int(b.game)), over = new Set(['approved', 'undone', 'denied', 'unneeded']), old = s.tasks.filter((t) => over.has(t.status)).sort((a, z) => z.updated - a.updated).slice(0, OLD_TASKS), latest = new Map(s.reviews.map((r) => [r.task_id, r.id]));
      return { id: s.game.id, name: s.game.name, now: s.now, writing: cut(s.leadText), busy: s.leadBusy, line: s.leadLine?.text ?? null, unread: s.unread, paused: s.paused.length ? Math.max(...s.paused.map((p) => p.until)) : null, messages: (s.messages as any[]).filter((m) => m.id > (Number.isInteger(b.after) ? b.after : 0)).slice(-MESSAGES).map(message),
        cards: (s.questions as Question[]).filter((q) => q.answer === null).map((q) => { const act = q.action ? JSON.parse(q.action) : {}, pc = onlyOnPc(q); return { id: q.id, from: q.task_id === null ? 'The orchestrator' : s.tasks.find((t) => t.id === q.task_id)?.agent ?? 'An agent', question: cut(q.question), options: pc ? [] : JSON.parse(q.options), ...(act.notes ? { notes: act.notes } : {}), pc }; }),
        tasks: [...s.tasks.filter((t) => !over.has(t.status)), ...old].map((t) => ({ id: t.id, title: t.title, agent: t.agent, status: t.status, busy: t.busy, since: t.since, worked: t.run_ms, line: cut(t.line, 300), error: t.error && cut(t.error, 600), shot: shot(t.shot) ?? null, review: ready(t) ? latest.get(t.id) ?? null : null })) };
    },
    older: (b) => db.all<any>('SELECT * FROM (SELECT * FROM messages WHERE game_id=? AND id<? ORDER BY id DESC LIMIT ?) ORDER BY id', int(b.game), int(b.before), MESSAGES).map(message),
    task(b) { const t = db.get<Task>('SELECT * FROM tasks WHERE id=?', int(b.task)); if (!t) throw new UserError('That task is not there any more'); return { brief: cut(t.brief), events: db.all<any>('SELECT * FROM (SELECT * FROM events WHERE task_id=? ORDER BY id DESC LIMIT ?) ORDER BY id', t.id, EVENTS).map((e) => ({ id: e.id, kind: e.kind, text: cut(e.text, 1500), image: shot(e.image) ?? null, created: e.created })) }; },
    async review(b): Promise<PhoneReview> {
      const { r, t } = reviewOf(int(b.review)), s = state(t.game_id).tasks.find((x) => x.id === t.id)!, files = await engine.reviewFiles(r.id), before = db.get<Review>(`SELECT * FROM reviews WHERE task_id=? AND id<? AND status='changes' ORDER BY id DESC LIMIT 1`, t.id, r.id);
      const made = (JSON.parse(r.pictures || '[]') as any[]).map((p) => ({ name: String(p.name), before: shot(p.before), after: shot(p.after), shot: shot(p.shot), video: shot(p.video) })), own = files.filter((f) => f.status !== 'D' && PIC.test(f.path) && !/textures\//i.test(f.path)).slice(0, 12).map((f) => ({ name: f.path.split('/').at(-1)!, shot: `/review/${r.id}/${f.path}` }));
      return { id: r.id, task: t.id, title: t.title, agent: s.agent, version: r.version, open: r.status === 'pending' && ready(s), status: r.status, summary: cut(r.summary), details: cut(r.details), check: cut(r.how_to_check), checks: JSON.parse(r.checks || '[]'), report: cut(r.report), asked: before?.note ? cut(before.note) : '', pictures: [...made, ...own], files: files.slice(0, 200).map((f) => ({ status: f.status, path: f.path })) };
    },
    file(b) {
      const path = words(b.path), at = path.match(/^\/(?:shots|pasted\/(\d+))\/([\w-][\w.-]*)$/), of = path.match(/^\/review\/(\d+)\/(.+)$/);
      if (of) { if (!PIC.test(of[2])) throw new UserError('Only pictures can be opened here'); const { r } = reviewOf(Number(of[1])), p = engine.reviewBlob(r.id, of[2]); p.stderr.resume(); return limited(p.stdout); }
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
      const game = int(b.game); if (!db.get('SELECT id FROM games WHERE id=?', game)) throw new UserError('That game is not there any more'); if (!d.numbers) throw new UserError('This is only possible on your PC.'); let late: NodeJS.Timeout | undefined;
      const v = await Promise.race([d.numbers(game), new Promise<null>((ok) => { late = setTimeout(() => ok(null), d.patience ?? 15_000); })]).finally(() => clearTimeout(late)); if (!v) return { wait: true };
      return { wait: false, needs: v.needs, numbers: v.numbers && { ...v.numbers, fix: v.numbers.fix.map(({ id, title, why }) => ({ id, title, why })) } };
    },
    chat: (b) => { engine.chat(int(b.game), words(b.text)); },
    hush: (b) => { engine.stopLead(int(b.game)); },
    answer: (b) => { const q = card(int(b.card)); if (onlyOnPc(q)) throw new UserError('This one can only be answered on your PC.'); engine.answer(q.id, words(b.text)); },
    close: (b) => { const q = card(int(b.card)); if (onlyOnPc(q)) throw new UserError('This one can only be answered on your PC.'); engine.dismiss(q.id); },
    write: (b) => { engine.message(int(b.task), words(b.text)); },
    stop: (b) => { engine.stop(int(b.task)); },
    resume: (b) => { engine.resume(int(b.task)); },
    async decide(b) { const { r } = reviewOf(int(b.review)); if (!['approve', 'deny', 'change'].includes(b.action)) throw new UserError('Unknown decision'); await engine.decide(r.id, b.action, words(b.note ?? '', b.action === 'change')); },
  };
  return async (what: string, body: any) => { if (!Object.hasOwn(can, what)) throw new UserError('This is only possible on your PC.'); return await can[what](body && typeof body === 'object' ? body : {}) as any; };
}
async function* limited(s: AsyncIterable<Uint8Array>) { let n = 0; for await (const x of s) { n += x.length; if (n > BIGGEST) throw new UserError('This is too big for the phone. Look at it on your PC.'); yield x; } }
