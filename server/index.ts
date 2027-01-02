import { execFile } from 'node:child_process';
import { shareAccount } from './share.ts';
import { uploads } from './uploads.ts';
import { once } from 'node:events';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { programSignIn } from './auth.ts';
import { claudeAccount, findClaude } from './claude.ts';
import { localAi } from './local.ts';
import { codexSaid, codexSessions } from './codexsessions.ts';
import { codexEnv, codexLimits, codexModels, codexPainter, codexProgram, codexRunner, installCodex } from './codex.ts';
import { geminiEnv, geminiLimits, geminiModels, geminiProgram, geminiRunner, installGemini, oldGemini } from './gemini.ts';
import { loadConfig, ROOT } from './config.ts';
import { openDb, removedGames } from './db.ts';
import { openOnline, openPrepared, studioDesk } from './desk.ts';
import { keptSizes } from './memory.ts';
import { Engine, UserError } from './engine.ts';
import type { Joined, Joining } from './film.ts';
import { gameImages, type Drawing } from './images.ts';
import { photoSearch } from './photos.ts';
import { lastSaid } from './sessions.ts';
import { keepWork } from './mapchange.ts';
import { importing } from './importing.ts';
import { git } from './git.ts';
import { gameModels } from './models.ts';
import { onlinePlace, roblox } from './roblox.ts';
import { findRojo, rojoVersion } from './rojo.ts';
import { claudeLimits, claudeModels, claudeRunner } from './runner.ts';
import { CLAUDE_MODELS, MAX_AGENTS, PROVIDER_NAMES, PROVIDERS, type Model, type Provider } from './settings.ts';
import { studio } from './studio.ts';
import { trends } from './trends.ts';
import type { PlanLimit } from './usage.ts';
import { tokens } from './tokens.ts';
import { reminders } from './reminders.ts';
import { hearsRestarts } from './restartnote.ts';
import { gameNotes } from './notes.ts';
import { adminControls } from './admin.ts';
import { gameFeedback } from './feedback.ts';
import { phones, type Waiting } from './phone.ts';
import { phoneApp, type PhoneApp } from './phoneapp.ts';
import { friendLines } from './friends.ts';
import { friendTalk } from './friendtalk.ts';
import { friendApp } from './friendapp.ts';
import { friendCopies } from './friendcopy.ts';
import { releases } from './releases.ts';
import { powerOff } from './poweroff.ts';
import { updating } from './updating.ts';
import { forgeNews } from './forgenews.ts';
import { backups, bringBack, restoring } from './backup.ts';
import { preload } from './preload.ts';
import { openBlender } from './blender.ts';
import { programs } from './programs.ts';
import { vertexForge } from './vforge.ts';

const cfg = loadConfig();
if (restoring(cfg)) await bringBack(cfg, (r) => process.send?.({ restoring: r })); // before anything of the data is open
// Set by the desktop app: only its window knows the key. Removed at once so no agent inherits it.
const KEY = process.env.GAME_MAKER_KEY; delete process.env.GAME_MAKER_KEY;
const db = openDb(join(cfg.dataDir, 'maker.db')); keepWork(join(cfg.dataDir, 'worked'));
const charts = trends(db, cfg.shareUrl);
// Everyone's page shows who has Studio, whatever game it is for.
const desk = studioDesk({ sizes: keptSizes(db), limit: () => engine.settings.get().maxAgents, windows: () => engine.settings.get().maxStudios, changed: () => { for (const x of db.all<{ id: number }>('SELECT id FROM games')) send('change', { gameId: x.id }); } });
// Drawings are made by the desktop app's own window, so without it agents do not get that tool.
const drawings = new Map<number, (m: { data?: string; error?: string }) => void>(); let drawn = 0;
const draw = process.send && ((job: Drawing) => new Promise<Buffer>((ok, no) => { const id = ++drawn, late = setTimeout(() => { drawings.delete(id); no(new Error('The drawing took too long. Try again.')); }, 60_000); drawings.set(id, (m) => { clearTimeout(late); drawings.delete(id); if (m.data) ok(Buffer.from(m.data, 'base64')); else no(new Error(m.error ?? 'It could not be drawn')); }); process.send!({ draw: id, job }); }));
// The same window joins filmed shots into a trailer. That takes minutes, and longer when other agents' Studios keep the graphics card busy.
const cuts = new Map<number, (m: { made?: Joined; error?: string }) => void>(); let cutNo = 0;
const trailer = process.send && ((job: Joining) => new Promise<Joined>((ok, no) => { const id = ++cutNo, late = setTimeout(() => { cuts.delete(id); no(new Error('Joining the shots took too long. Try again.')); }, 20 * 60_000); cuts.set(id, (m) => { clearTimeout(late); cuts.delete(id); if (m.made) ok(m.made); else no(new Error(m.error ?? 'The shots could not be joined')); }); process.send!({ trailer: id, job }); }));
// A plan only: an API key costs money for every run, so nothing moves to one by itself.
const standby = (p: Provider) => p !== 'claude' ? accounts[p].info().state === 'in' : accounts.claude.info().state === 'in' && !accounts.claude.info().payPerUse;
const tokenUse = tokens({ db, changed: () => send('tokens', {}) });
const remind = reminders({ db, say: (id, text) => engine.tell(id, text), show: (title, body) => process.send?.({ note: { title, body } }), changed: () => send('reminders', {}) });
const controls = adminControls({ db, folder: (id) => engine.game(id).path, publish: (id, topic, message) => onRoblox.broadcast(id, topic, message), player: (name) => onRoblox.player(name), changed: () => send('admin', {}) });
const local = localAi({ dataDir: cfg.dataDir, get: () => engine.settings.get().local, claude: () => accounts.claude.program().exe ?? findClaude(), changed: () => send('local', {}) });
const forge = vertexForge(cfg.vertexForge.port, () => made3d.mcpServer());
const forgeUpdates = forgeNews({ db, port: cfg.vertexForge.port, server: () => made3d.mcpServer(), used: () => engine.settings.get().modeling === 'vertex-forge', ask: (p) => forge.update(p), open: () => made3d.openForge(), busy: () => engine.inForge().map((t) => t.title), changed: () => send('programs', {}), tell: (u) => engine.forgeUpdate(u) });
const engine = new Engine({ local, linked: { dir: join(cfg.dataDir, 'friends'), any: () => friends.info().friends.some((f) => f.state === 'linked'), list: () => { void friends.look().catch(() => {}); return Promise.all(friends.info().friends.filter((f) => f.state === 'linked').map(async (f) => { let problem = f.problem, games: Awaited<ReturnType<typeof copies.games>> = []; if (f.here) try { games = await copies.games(f.id); } catch (e: any) { problem = e.message; } return { friend: f.id, name: f.name, here: f.here && !problem, problem, games }; })); }, look: async (friend, game) => { const [work, assets] = await Promise.all([copies.look(friend, 'game', { game }), copies.assets(friend, game)]); return { work, assets }; }, code: (friend, game) => copies.code(friend, game), take: (friend, game, item) => copies.take(friend, game, item) }, key: () => accounts.claude.keyUse(), forge: forgeUpdates, friends: cfg.shareUrl ? { list: async () => { const l = await shared.list(); if (!l.signedIn) throw new Error('The owner is not signed in for sharing. They can do that under Settings > Accounts.'); return l.withMe; }, keep: async (id) => { const at = await shared.keep(id); send('shares', {}); return at; } } : undefined, remind, controls, standby, paint: codexPainter(() => codexProgram(cfg.dataDir), () => codexEnv(cfg.dataDir)), cfg, db, desk, draw, trailer, photos: photoSearch(), plan: async (p) => (await planLimits(p))?.list ?? null, store: (id, fresh) => onRoblox.store(id, fresh), page: { read: (id) => onRoblox.page(id), picture: (id, url) => onRoblox.picture(id, url), planned: (id) => planned.get(id) }, online: (id, patience) => onRoblox.copy(id, patience), sell: (id, x) => onRoblox.sell(id, x), numbers: (id) => onRoblox.numbers(id), saved: (id, what) => onRoblox.read(id, what), feedback: { at: (id) => feedback.at(id), look: (id) => feedback.look(id) }, entry: (id, what) => onRoblox.entry(id, what, true), save: (id, what, was, value) => onRoblox.write(id, what, was, value), sellIcon: (id, name) => onRoblox.addMade(id, name, true), runner: claudeRunner((withKey) => accounts.claude.program(withKey)), codex: codexRunner(() => codexProgram(cfg.dataDir), () => codexEnv(cfg.dataDir)), gemini: geminiRunner(() => geminiProgram(cfg.dataDir), geminiEnv, cfg.dataDir), trends: charts, vf: forge, vfServer: () => made3d.mcpServer(), get tests() { return studioSync.tests; }, blender: (keep) => { const exe = made3d.blender(); if (!exe) throw new Error('Blender was not found. Get it or choose its folder in Settings, then press Resume.'); return openBlender(exe, join(cfg.dataDir, 'tools'), keep); }, get rojo() { return made3d.rojo(); },
  models: () => ({ claude: accounts.claude.info().state === 'in' ? claudeList : [], codex: accounts.codex.info().state === 'in' ? codexList : [], gemini: accounts.gemini.info().state === 'in' ? geminiList : [] }) });

const notes = gameNotes({ db, folder: (id) => engine.game(id).path, entry: (id, what, change) => onRoblox.entry(id, what, change), write: (id, what, was, value) => onRoblox.write(id, what, was, value), me: () => onRoblox.me(), tell: (id, text) => engine.chat(id, text) });
const feedback = gameFeedback({ db, folder: (id) => engine.game(id).path, keys: (id, box, most) => onRoblox.keys(id, box, most), entry: (id, what, change) => onRoblox.entry(id, what, change), write: (id, what, was, value) => onRoblox.write(id, what, was, value), names: (ids) => onRoblox.names(ids), me: () => onRoblox.me() });

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary', '.mp4': 'video/mp4', '.wav': 'audio/wav' };
const json = (res: ServerResponse, code: number, v: unknown) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(v)); };
async function body(req: IncomingMessage): Promise<any> {
  if (!/^application\/json/.test(req.headers['content-type'] ?? '')) throw new UserError('Expected JSON');
  let s = ''; for await (const c of req) { s += c; if (s.length > 1e6) throw new UserError('Too long'); }
  return JSON.parse(s || '{}');
}
const text = (v: unknown) => { if (typeof v !== 'string' || !v.trim()) throw new UserError('Write something first'); return v.trim(); };
function file(res: ServerResponse, root: string, name: string, cache = 'no-cache', range?: string) {
  const full = resolve(root, name);
  if (!full.startsWith(root + sep) || !existsSync(full)) return json(res, 404, { error: 'Not found' });
  const head = { 'Content-Type': TYPES[extname(full)] ?? 'application/octet-stream', 'Cache-Control': cache }, m = /^bytes=(\d+)-(\d*)$/.exec(range ?? ''); // a video player asks for the part it jumps to
  if (m) {
    const size = statSync(full).size, start = Number(m[1]), end = Math.min(m[2] ? Number(m[2]) : size - 1, size - 1); if (start > end) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
    res.writeHead(206, { ...head, 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 }); return void createReadStream(full, { start, end }).on('error', () => res.destroy()).pipe(res);
  }
  res.writeHead(200, { ...head, ...(extname(full) === '.mp4' ? { 'Accept-Ranges': 'bytes' } : {}) });
  createReadStream(full).on('error', () => res.destroy()).pipe(res);
}

const listeners = new Set<ServerResponse>();
const send = (kind: string, v: unknown) => { for (const r of listeners) r.write(`event: ${kind}\ndata: ${JSON.stringify(v)}\n\n`); };
for (const kind of ['change', 'event', 'delta', 'settings', 'library', 'usage', 'credit', 'local']) engine.on(kind, (v) => send(kind, v));
const made3d = programs({ dataDir: cfg.dataDir, mcpServer: cfg.vertexForge.mcpServer, chosen: () => engine.getSettings().folders, changed: () => send('programs', {}), rojo: { own: findRojo, version: rojoVersion } });
if (!made3d.rojo()) void made3d.install('rojo'); // nothing can be built without it
const studioSync = studio({ cfg, db, get rojo() { return made3d.rojo(); }, port: Number(process.env.GAME_MAKER_STUDIO_PORT) || undefined, addModels: () => engine.settings.get().addModels, holds: (id) => ahead.holds(id), bring: async (id, ids) => { const { files, left } = await engine.fromStudio(id, (x) => studioSync.take(x, ids)), n = files.length; return [n ? `${n} ${n === 1 ? 'script is' : 'scripts are'} in the app now.` : '', ...left.map((l) => `${l.name.split('.').pop()}: ${l.why}`)].filter(Boolean).join(' ') || 'The app has all of it already.'; }, onChange: () => send('studio', {}) });
const ahead = preload({ desk, rojo: () => made3d.rojo(), dataDir: cfg.dataDir, on: () => engine.settings.get().addModels, games: () => db.all<{ id: number; name: string }>('SELECT id, name FROM games ORDER BY id DESC'), missing: (id) => studioSync.missing(id), connected: (id) => studioSync.open(id), changed: () => send('studio', {}) });
/** When Studio was last told to open a game's online place, so a second click does not open it twice. */
const opening = new Map<number, number>();
const onRoblox = roblox({ db, dataDir: cfg.dataDir, build: (id) => engine.testPlace(id), untouched: (g) => studioSync.untouched(g), animations: { list: (id) => engine.animationList(id), file: (id, name) => engine.animationFile(id, name), sent: (id, name, asset, key) => engine.animationSent(id, name, asset, key) }, sounds: { list: (id) => engine.soundList(id), file: (id, name) => engine.soundFile(id, name), sent: (id, name, asset, key) => engine.soundSent(id, name, asset, key) }, trailers: (id) => engine.trailers(id), changed: () => send('roblox', {}) });
/** An older Claude Code runs the newest models but does not list them. */
const withCurrent = (l: Model[]) => [...CLAUDE_MODELS.map((m) => l.find((x) => x.id === m.id) ?? m), ...l.filter((x) => !CLAUDE_MODELS.some((m) => m.id === x.id))];
let codexList: Model[] = [], geminiList: Model[] = [], claudeList = CLAUDE_MODELS;
const accounts = {
  claude: claudeAccount({ db, dataDir: cfg.dataDir, changed: (state) => {
    send('auth', {}); if (state !== 'in') return;
    engine.signedIn('claude'); engine.wake(); // a key that was added may pay for what waits
    claudeModels(() => accounts.claude.program()).then((l) => { if (l.length) { claudeList = withCurrent(l); send('settings', {}); } }, (e) => console.error(`Claude models: ${e.message}`));
  } }),
  codex: programSignIn({
    exe: () => codexProgram(cfg.dataDir), env: () => codexEnv(cfg.dataDir), status: ['login', 'status'], login: ['login'], isIn: (failed) => !failed, install: (progress) => installCodex(cfg.dataDir, progress),
  }, (state) => {
    send('auth', {}); if (state !== 'in') return;
    engine.signedIn('codex');
    codexModels(codexProgram(cfg.dataDir)!, codexEnv(cfg.dataDir)).then((l) => { codexList = l; send('settings', {}); }, (e) => console.error(`Codex models: ${e.message}`));
  }),
  gemini: programSignIn({
    exe: () => geminiProgram(cfg.dataDir), env: geminiEnv, status: ['login', '--status'], login: ['login'], isIn: (failed) => !failed, install: (progress) => installGemini(cfg.dataDir, progress),
  }, (state) => {
    send('auth', {}); if (state !== 'in') return;
    engine.signedIn('gemini');
    geminiModels(geminiProgram(cfg.dataDir)!, geminiEnv(), cfg.dataDir).then((l) => { geminiList = l; send('settings', {}); }, (e) => console.error(`Gemini models: ${e.message}`));
  }),
};
engine.on('signed-out', (p: Provider) => p === 'claude' ? accounts.claude.refused() : accounts[p].check());
/** The Roblox key arrives after the start, and a planned update needs it. */
let keyThere = () => {}; const robloxKey = process.send ? new Promise<void>((ok) => { keyThere = ok; }) : Promise.resolve();
// The desktop app keeps the API key, locked by Windows, and hands it over here. It never travels through the page's own requests.
process.on('message', async (m: any) => {
  if (m?.drawn) return drawings.get(m.drawn)?.(m); if (m?.joined) return cuts.get(m.joined)?.(m);
  if (m?.front) return fronts.get(m.front)?.(m.on === true);
  if (m?.update) return update.start();
  if (m?.newer !== undefined) { newer = m.newer && { next: String(m.newer.next), local: m.newer.local === true }; return tellApp(); }
  if (m?.which === 'phone') return void (typeof m.savedKey === 'string' && await phone.restore(m.savedKey));
  if (m?.which === 'friends') return void (typeof m.savedKey === 'string' && await friends.restore(m.savedKey));
  if (m?.which === 'share') return void (typeof m.savedKey === 'string' && await sharing.restore(m.savedKey));
  const to = m?.which === 'roblox' ? onRoblox : accounts.claude;
  if (typeof m?.savedKey === 'string') try { await to.restore(m.savedKey); } finally { if (m.which === 'roblox') keyThere(); }
  else if (typeof m?.newKey === 'string') process.send?.({ keyAnswer: m.id, error: await to.use(m.newKey).catch((e) => String(e.message)) });
  else if (m?.forgetKey) await to.forget();
});
const sharing = shareAccount({ url: cfg.shareUrl, keep: (saved) => { process.send?.({ keep: 'share', saved }); }, changed: () => { send('auth', {}); send('shares', {}); phone.check(); friends.check(); } });
/** Whether the owner has the app in front of them right now. Without an answer: no. */
const fronts = new Map<number, (on: boolean) => void>(), atPc = () => new Promise<boolean>((ok) => { if (!process.send) return ok(false); const id = Date.now(), done = (on: boolean) => { fronts.delete(id); ok(on); }; fronts.set(id, done); setTimeout(() => done(false), 1000).unref(); process.send({ front: id }); });
/** What waits for the owner. A job that was sent back counts as new when it comes again, and not when the app only puts its version on top of newer work. */
const waitsNow = (): Waiting[] => [...db.all<any>('SELECT q.id, q.question text, g.id game, g.name FROM questions q JOIN games g ON g.id=q.game_id WHERE q.answer IS NULL').map((q) => ({ key: `question ${q.id}`, game: q.game, name: q.name, kind: 'question' as const, text: q.text, go: 'waiting' })),
  ...db.all<any>(`SELECT t.id, t.title text, g.id game, g.name, (SELECT MAX(id) FROM reviews WHERE task_id=t.id) review, (SELECT COUNT(*) FROM reviews WHERE task_id=t.id AND status='changes') back FROM tasks t JOIN games g ON g.id=t.game_id WHERE t.status='review'`).map((t) => ({ key: `review ${t.id} ${t.back}`, game: t.game, name: t.name, kind: 'review' as const, text: t.text, go: `review/${t.review}` }))];
/** The owner's phone. It hears what changed, about once a second. */
const phone = phones({ db, url: () => `${sharing.url}/brickforeman`, may: () => !!sharing.info().user?.phone, open: () => sharing.line(), ask: phoneApp({ db, engine, dataDir: cfg.dataDir, plans: plansForPhone, numbers: (id) => onRoblox.numbers(id), roblox: { page: (id) => onRoblox.page(id), store: (id) => onRoblox.store(id), picture: (id, url) => onRoblox.picture(id, url), plan: (id) => planned.get(id) },
  app: { info: () => appNow(), update: () => updateNow(), cancel: () => update.cancel(), hurry: () => update.hurry() }, feedback: (id) => feedback.look(id), charts, libraryDir: cfg.libraryDir, model: (id) => [...claudeList, ...codexList, ...geminiList].find((m) => m.id === id)?.name ?? id }), keep: (saved) => { process.send?.({ keep: 'phone', saved }); }, changed: () => send('phone', {}), note: (title, body) => process.send?.({ note: { title, body } }), waiting: waitsNow, atPc });
/** Friends who linked their apps. They only look, and only at the games the owner ticked for them. */
const friends = friendLines({ db, may: () => !!sharing.info().user?.phone, ask: sharing.ask, open: (id) => sharing.line(`/friends/${id}/line`), answer: friendApp({ db, engine, dataDir: cfg.dataDir, libraryDir: cfg.libraryDir, hear: (who, b) => talk.hear(who, b) }), keep: (saved) => { process.send?.({ keep: 'friends', saved }); }, changed: () => { send('friends', {}); talk.flush(); }, note: (title, body) => process.send?.({ note: { title, body } }), gone: (id) => copies.forget(id) });
const talk = friendTalk({ db, friends: () => friends, changed: () => send('friends', { talk: true }), note: (title, body) => process.send?.({ note: { title, body } }) });
const copies = friendCopies({ last: { read: () => { try { return JSON.parse(db.get<{ value: string }>(`SELECT value FROM settings WHERE key='friend-games'`)?.value ?? '{}'); } catch { return {}; } }, write: (v) => { db.run(`INSERT INTO settings(key, value) VALUES('friend-games', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, JSON.stringify(v)); } }, friends, models: engine.models, dir: join(cfg.dataDir, 'friends'), changed: () => send('friends', { copying: copies.copying() }) });
phone.look();
let looks: NodeJS.Timeout | null = null; for (const kind of ['change', 'event']) engine.on(kind, () => { looks ??= setTimeout(() => { looks = null; if (!closing) phone.look(); }, 2000).unref(); });
const toPhone = new Map<string, NodeJS.Timeout>(), tellPhone = (game: number, what: 'changed' | 'writing', after: number) => { const k = `${what} ${game}`; if (!phone.any() || toPhone.has(k)) return; toPhone.set(k, setTimeout(() => { toPhone.delete(k); phone.tell(what === 'changed' ? { changed: game } : { writing: game, text: engine.leadSays(game).slice(-6000) }); }, after)); };
for (const kind of ['change', 'event']) engine.on(kind, (v: { gameId?: number }) => { if (v.gameId) tellPhone(v.gameId, 'changed', 1200); }); engine.on('delta', (v: { gameId: number }) => tellPhone(v.gameId, 'writing', 700));
const shared = uploads({ ask: sharing.ask, user: () => sharing.info().user, models: engine.models, styles: engine.styles, dir: join(cfg.dataDir, 'shared'), changed: () => send('shares', {}) });
const wrapAsync = <T>(fn: () => T | Promise<T>): Promise<T> => (async () => fn())().catch((e) => { throw e instanceof UserError ? e : new UserError(e.message); });
const planned = releases({ db, hinders: (id, publish, here) => onRoblox.hinders(id, publish, here), busy: (id) => onRoblox.sending(id), publish: (id, here) => onRoblox.publish(id, here), restart: (id, o) => onRoblox.restart(id, o), say: (id, text) => engine.tell(id, text), changed: () => send('roblox', {}),
  fresh: (id, here) => onRoblox.fresh(id, here, async () => Number(await git(engine.game(id).path, 'log', '-1', '--format=%ct')) * 1000) });
/** The desktop app closes itself first, so that nothing is cut off. */
const backup = backups({ ...cfg, games: () => db.all('SELECT id, path FROM games'), changed: () => send('backups', {}), again: () => { if (process.send) process.send({ restart: true }); else setTimeout(close, 500); } });
const power = powerOff({ can: process.platform === 'win32' && !!process.send, resting: () => engine.resting() && !backup.busy() && !shared.busy() && !imports.busy() && !onRoblox.busy() && !planned.busy() && !ahead.busy() && !((planned.next() ?? Infinity) < Date.now() + 12 * 3_600_000), off: () => process.send!({ powerOff: true }), changed: () => send('poweroff', {}),
  ...(process.env.GAME_MAKER_OFF ? { quiet: 500, countdown: 2500, every: 250 } : {}) }); // for tests, where the PC stays on
/** What the desktop app says about a newer version that is ready. */
let newer: { next: string; local: boolean } | null = null, appSaid = '', appSoon: NodeJS.Timeout | null = null;
const appNow = (): PhoneApp => { const u = update.info(); return { ready: newer && { name: newer.local ? '' : newer.next }, updating: u.on ? { names: u.names.slice(0, 20), other: u.other, closing: u.closing } : null, paused: engine.allPaused(), working: engine.working() }; };
/** The phone hears about the app itself, once for each change. */
function tellApp() { if (appSoon) return; appSoon = setTimeout(() => { appSoon = null; if (closing || !phone.any()) { appSaid = ''; return; } const v = JSON.stringify(appNow()); if (v !== appSaid) { appSaid = v; phone.tell({ app: JSON.parse(v) }); } }, 400); appSoon.unref(); }
engine.on('change', tellApp);
/** The same as Update now in the app's own window. It answers once everybody was asked to pause. */
async function updateNow() {
  if (update.info().on) return; if (!newer || !process.send) throw new UserError('There is no newer version waiting.'); process.send({ installUpdate: true });
  for (let i = 0; i < 100 && !update.info().on; i++) await new Promise((r) => setTimeout(r, 200)); if (!update.info().on) throw new UserError('The update did not start. Look at Brick Foreman on your PC.');
}
/** The desktop app asks for this before it installs an update, and closes when it hears that nobody works any more. */
const update = updating({ engine, other: () => imports.busy() ? 'the import of a game' : onRoblox.busy() || planned.busy() ? 'something on its way to Roblox' : shared.busy() ? 'something you are sharing' : copies.copying() ? 'a model from a friend' : backup.busy() ? 'a backup' : '', close: () => process.send?.({ updateNow: true }), changed: () => { send('updating', {}); if (update.info().closing) phone.tell({ app: appNow() }); else tellApp(); } }); // the connection ends a moment after the last one
const imports = importing({ db, dataDir: cfg.dataDir, get rojo() { return made3d.rojo(); }, root: ROOT, changed: () => send('import', {}), added: (id) => engine.imported(id), said: async (id) => { const c = lastSaid(id); return c.length ? c : await codexSaid(id) ?? []; }, hide: tmpdir(),
  sessions: async () => { const [a, b] = await Promise.allSettled([import('@anthropic-ai/claude-agent-sdk').then((x) => x.listSessions()), codexSessions()]); if (a.status === 'rejected' && b.status === 'rejected') throw a.reason; return [...(a.status === 'fulfilled' ? a.value : []), ...(b.status === 'fulfilled' ? b.value : [])]; } });
const limits: Partial<Record<Provider, { at: number; answer: Promise<PlanLimit[] | null> }>> = {};
/** Asked at most once a minute, however often the page looks. An empty list: this account has no plan limits. */
function planLimits(who: Provider) {
  if (accounts[who].info().state !== 'in' || (who === 'claude' && accounts.claude.info().payPerUse)) return null;
  const old = limits[who], l = old && Date.now() - old.at < 60_000 ? old : limits[who] = { at: Date.now(), answer: (who === 'claude' ? claudeLimits(() => accounts.claude.program()) : who === 'codex' ? codexLimits(codexProgram(cfg.dataDir)!, codexEnv(cfg.dataDir)) : geminiLimits(geminiProgram(cfg.dataDir)!, geminiEnv())).then((list: PlanLimit[] | null) => list?.length ? engine.ownPart(who, list) : list) }; // measured once for each answer, at the moment it came
  if (l !== old) l.answer.catch(() => { if (limits[who] === l) delete limits[who]; });
  return l.answer.then((list) => ({ at: l.at, list: list ?? [] }), () => { throw new UserError(`${PROVIDER_NAMES[who]} did not say how much of your plan is left. Try again in a moment.`); });
}
/** The same for the phone. It does not wait long: a plan that has not answered yet comes with the next question. */
async function plansForPhone() { return { paid: accounts.claude.info().state === 'in' && !!accounts.claude.info().payPerUse, list: (await Promise.all(PROVIDERS.map(async (who) => {
  const name = who === 'claude' ? 'Claude' : PROVIDER_NAMES[who], p = planLimits(who); if (!p) return null; let late: NodeJS.Timeout | undefined;
  return Promise.race([p.then((v) => v.list.length ? { name, list: v.list.map(({ group, ...x }) => group ? { ...x, name: `${x.name}, ${group}` } : x), error: '' } : null, (e) => ({ name, list: null, error: String(e.message) })), new Promise<{ name: string; list: null; error: string }>((ok) => { late = setTimeout(() => ok({ name, list: null, error: '' }), 10_000); })]).finally(() => clearTimeout(late));
}))).filter((x) => !!x) }; }
const provider = (v: unknown): Provider => { if (!PROVIDERS.some((p) => p === v)) throw new UserError('Unknown account'); return v as Provider; };
const wrap = <T>(fn: () => T): T => { try { return fn(); } catch (e: any) { throw e instanceof UserError ? e : new UserError(e.message); } };

type Handler = (req: IncomingMessage, res: ServerResponse, id: number, url: URL) => unknown;
const routes: [string, RegExp, Handler][] = [
  ['GET', /^\/api\/stream$/, (_q, res) => { res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' }); res.write(': hi\n\n'); listeners.add(res); res.on('close', () => listeners.delete(res)); }],
  ['GET', /^\/api\/auth$/, () => ({ claude: accounts.claude.info(), codex: accounts.codex.info(), gemini: accounts.gemini.info(), share: sharing.info() })],
  // The desktop app opens the page in the owner's browser; without it, the page here does.
  ['POST', /^\/api\/share\/sign-in$/, async (q) => { const way = (await body(q)).way; if (way !== 'github' && way !== 'discord') throw new UserError('Unknown account'); const url = await sharing.start(way).catch((e) => { throw new UserError(e.message); }); if (process.send) { process.send({ browse: url }); return {}; } return { url }; }],
  ['GET', /^\/api\/shares$/, () => wrapAsync(() => shared.list())],
  ['GET', /^\/api\/shares\/parcel$/, (_q, _r, _i, url) => wrapAsync(() => shared.parcel(url.searchParams.get('item') ?? ''))],
  ['POST', /^\/api\/shares$/, async (q) => { const b = await body(q); const p = b.person; if (p !== undefined && (!Number.isInteger(p?.id) || typeof p.name !== 'string')) throw new UserError('Choose a person first'); const { done } = await wrapAsync(() => shared.share(text(b.item), p && { id: p.id, name: p.name.slice(0, 60) }, b.wait === true)); if (b.wait === true) { const bad = await done; if (bad) throw new UserError(bad); } return {}; }],
  ['GET', /^\/api\/public$/, (_q, _r, _i, url) => wrapAsync(() => shared.everyone(url.searchParams.get('find') ?? '', url.searchParams.get('kind') ?? '', url.searchParams.get('before') ?? ''))],
  ['GET', /^\/api\/shares\/people$/, (_q, _r, _i, url) => wrapAsync(() => shared.people(url.searchParams.get('name') ?? ''))],
  ['POST', /^\/api\/shares\/(stop|let-go|unblock|report|keep)$/, async (q, _r, _i, url) => {
    const b = await body(q), what = url.pathname.split('/').pop(); const who = () => { if (!Number.isInteger(b.person)) throw new UserError('Unknown person'); return b.person as number; };
    if (what === 'keep') { const saved = await wrapAsync(() => shared.keep(text(b.id))); send('library', {}); send('shares', {}); return { saved }; }
    await wrapAsync(() => what === 'stop' ? shared.stop(text(b.id), who()) : what === 'let-go' ? shared.letGo(text(b.id), b.block === true) : what === 'unblock' ? shared.unblock(who()) : shared.report(text(b.id), String(b.note ?? ''))); return {};
  }],
  ['POST', /^\/api\/shares\/clear$/, async (q) => { await body(q); shared.clear(); return {}; }],
  ['POST', /^\/api\/shares\/take-back$/, async (q) => { const b = await body(q); await wrapAsync(() => shared.takeBack(text(b.id))); return {}; }],
  ['POST', /^\/api\/shares\/decide$/, async (q) => { const b = await body(q); if (!['approve', 'deny', 'keep'].includes(b.verdict)) throw new UserError('Unknown answer'); await wrapAsync(() => shared.decide(text(b.id), b.verdict, String(b.note ?? ''))); return {}; }],
  ['POST', /^\/api\/shares\/source$/, async (q) => { const b = await body(q), show = await wrapAsync(() => shared.source(text(b.id))); if (!process.send) throw new UserError(`It is at ${show}`); process.send({ show }); return {}; }],
  ['POST', /^\/api\/share\/(cancel|sign-out)$/, async (q, _r, _i, url) => { await body(q); if (url.pathname.endsWith('cancel')) sharing.cancel(); else await sharing.signOut(); return {}; }],
  ['POST', /^\/api\/auth\/sign-in$/, async (q) => { const p = provider((await body(q)).provider); if (p === 'claude') accounts.claude.open(); else accounts[p].start(); return {}; }],
  ['POST', /^\/api\/auth\/claude$/, async (q) => { const { mode, beside } = await body(q); if (mode !== 'plan' && mode !== 'key') throw new UserError('Unknown choice'); if (beside === true) { accounts.claude.keepPlan(); return accounts.claude.info(); } await accounts.claude.set(mode); return accounts.claude.info(); }],
  ['GET', /^\/api\/settings$/, () => ({ ...engine.getSettings(), max: MAX_AGENTS, windows: db.all<{ id: number; name: string }>('SELECT id, name FROM games ORDER BY created').map((x) => ({ name: x.name, ...desk.size(x.id) })).filter((x) => x.known), models: { claude: claudeList, codex: [{ id: '', name: 'Recommended by Codex', about: '', efforts: ['low', 'medium', 'high'] }, ...codexList], gemini: [{ id: '', name: 'Recommended by Google', about: '', efforts: ['low', 'medium', 'high'] }, ...geminiList] } })],
  ['POST', /^\/api\/settings$/, async (q) => { const b = await body(q); return engine.setSettings({ ...(b.local && typeof b.local === 'object' ? { local: { ...engine.getSettings().local, ...b.local } } : {}), ...(b.credit && typeof b.credit === 'object' ? { credit: { ...engine.getSettings().credit, ...b.credit } } : {}), ...(b.maxAgents !== undefined ? { maxAgents: b.maxAgents } : {}), ...(b.maxStudios !== undefined ? { maxStudios: b.maxStudios } : {}), ...(b.stopAt && typeof b.stopAt === 'object' ? { stopAt: Object.fromEntries(PROVIDERS.filter((p) => b.stopAt[p] !== undefined).map((p) => [p, b.stopAt[p]])) as any } : {}), ...(b.share && typeof b.share === 'object' ? { share: b.share } : {}), ...(b.review !== undefined ? { review: b.review === true } : {}), ...(b.studio !== undefined ? { studio: b.studio === true } : {}), ...(b.store !== undefined ? { store: b.store === true } : {}), ...(b.addModels !== undefined ? { addModels: b.addModels === true } : {}), ...(b.brief !== undefined ? { brief: b.brief === true } : {}), ...(b.switchOver !== undefined ? { switchOver: b.switchOver === true } : {}), ...(b.paint !== undefined ? { paint: b.paint === true } : {}), ...(b.paintKeep !== undefined ? { paintKeep: b.paintKeep } : {}), ...(b.tourSeen !== undefined ? { tourSeen: b.tourSeen === true } : {}), ...(b.modeling !== undefined ? { modeling: b.modeling } : {}), ...(b.ai ? { ai: b.ai } : {}) }); }],
  ['GET', /^\/api\/local$/, (_q, _r, _i, url) => ({ ...local.info(url.searchParams.has('again')), ...engine.localNow() })],
  ['POST', /^\/api\/local\/test$/, async (q) => { await body(q); if (!local.can()) throw new UserError(local.info(true).problem || 'Turn it on first'); return wrapAsync(() => local.test()); }],
  ['POST', /^\/api\/agents$/, async (q) => { const b = await body(q); return engine.saveKind({ id: b.id, name: b.name, role: b.role, about: b.about, count: b.count, provider: provider(b.provider), model: b.model, effort: b.effort, stay: b.stay === true, pc: b.pc === true, blind: b.blind === true }); }],
  ['POST', /^\/api\/agents\/remove$/, async (q) => { const b = await body(q); engine.removeKind(text(b.id)); return {}; }],
  ['GET', /^\/api\/usage$/, (_q, _r, _i, url) => engine.usage(Number(url.searchParams.get('since')) || 0, Number(url.searchParams.get('game')) || null)],
  ['GET', /^\/api\/usage\/tokens$/, (_q, _r, _i, url) => tokenUse.use(Number(url.searchParams.get('since')) || 0, Number(url.searchParams.get('game')) || null)],
  ['GET', /^\/api\/usage\/credit$/, () => engine.credit()],
  ['GET', /^\/api\/usage\/limits$/, (_q, _r, _i, url) => planLimits(provider(url.searchParams.get('who')))],
  ['POST', /^\/api\/setup$/, async (q) => { const b = await body(q); return engine.finishSetup(b.provider ? provider(b.provider) : undefined); }],
  ['GET', /^\/api\/styles$/, () => ({ styles: engine.styles.list(), models: engine.models.list(), studies: engine.listStudies() })],
  ['POST', /^\/api\/models$/, async (q) => { const b = await body(q), m = wrap(() => engine.models.change(text(b.id), b)); send('library', {}); return m; }],
  ['POST', /^\/api\/library\/cover$/, async (q) => { const b = await body(q), [, kind, id] = text(b.item).match(/^(model|style)-([a-z0-9-]+)$/) ?? []; if (!id) throw new UserError('This is not in your library'); wrap(() => engine[kind === 'model' ? 'models' : 'styles'].cover(id, text(b.picture))); send('library', {}); return {}; }],
  ['POST', /^\/api\/games\/(\d+)\/trailer$/, async (q, _r, i) => { const b = await body(q), show = wrap(() => engine.trailerFile(i, text(b.video))); if (!process.send) throw new UserError(`It is at ${show}`); process.send({ show }); return {}; }],
  ['POST', /^\/api\/models\/show$/, async (q) => { const b = await body(q), show = wrap(() => engine.models.source(text(b.id))); if (!process.send) throw new UserError(`It is at ${show}`); process.send({ show }); return {}; }],
  ['POST', /^\/api\/models\/remove$/, async (q) => { const b = await body(q); wrap(() => engine.models.remove(text(b.id))); send('library', {}); return {}; }],
  ['POST', /^\/api\/models\/drawn\/[a-f0-9]{20}$/, async (q, _r, _i, url) => {
    if (q.headers['content-type'] !== 'image/jpeg') throw new UserError('That is not a JPG picture');
    const parts: Buffer[] = []; let size = 0; for await (const c of q) { size += c.length; if (size > 3e6) throw new UserError('That picture is too big'); parts.push(c); } if (size < 100) throw new UserError('That is not a JPG picture'); return engine.keepDrawn(url.pathname.slice(-20), Buffer.concat(parts));
  }],
  ['POST', /^\/api\/games\/(\d+)\/library\/use-many$/, async (q, _r, id) => { const { items } = await body(q); if (!Array.isArray(items) || !items.length || items.length > 500) throw new UserError('Choose some models first'); return engine.useModels(id, items.map(text)); }],
  ['GET', /^\/api\/games\/(\d+)\/library$/, (_q, _r, id) => engine.gameLibrary(id)],
  ['POST', /^\/api\/games\/(\d+)\/library\/(save|use)$/, async (q, _r, id, url) => { const item = text((await body(q)).item); return url.pathname.endsWith('save') ? { saved: await engine.keep(id, item) } : { file: await engine.useModel(id, item).catch((e) => { throw new UserError(e.message); }) }; }],
  ['POST', /^\/api\/styles$/, async (q) => {
    const b = await body(q); if (b.pictures !== undefined && !(Array.isArray(b.pictures) && b.pictures.every((p: unknown) => typeof p === 'string'))) throw new UserError('Unknown pictures');
    const s = wrap(() => engine.styles.save(b.id ?? null, { name: b.name, about: b.about, guide: b.guide, roles: b.roles, careful: b.careful }, b.pictures)); send('library', {}); return s;
  }],
  ['POST', /^\/api\/styles\/remove$/, async (q) => { const b = await body(q); wrap(() => engine.styles.remove(text(b.id))); send('library', {}); return {}; }],
  ['POST', /^\/api\/styles\/study$/, async (q) => { const b = await body(q); return engine.study(typeof b.game === 'number' ? { game: b.game } : text(b.folder), String(b.about ?? '')); }],
  ['POST', /^\/api\/styles\/study\/(\d+)\/end$/, async (q, _r, id) => { await body(q); engine.endStudy(id); return {}; }],
  ['POST', /^\/api\/reviews\/(\d+)\/style$/, async (q, _r, id) => { await body(q); return wrap(() => engine.styleFromReview(id)); }],
  ['GET', /^\/api\/studio$/, () => ({ ...studioSync.state(), ...ahead.state() })],
  ['POST', /^\/api\/studio\/(install|remove)$/, async (q, _r, _i, url) => { await body(q); wrap(() => url.pathname.endsWith('install') ? studioSync.install() : studioSync.remove()); return { ...studioSync.state(), ...ahead.state() }; }],
  ['GET', /^\/api\/programs$/, () => made3d.info()],
  ['GET', /^\/api\/forge$/, () => forgeUpdates.info()],
  ['POST', /^\/api\/forge$/, async (q) => { const b = await body(q); try { if (b.check) await forgeUpdates.check(); else if (b.later) forgeUpdates.later(); else if (b.open) await forgeUpdates.open(); } catch (e: any) { throw new UserError(e.message); } return forgeUpdates.info(); }],
  ['POST', /^\/api\/programs\/(install|folder|open)$/, async (q, _r, _i, url) => {
    const b = await body(q), which = b.which; if (which === 'rojo' && url.pathname.endsWith('install')) { void made3d.install(which); return made3d.info(); } if (which !== 'blender' && which !== 'vertex-forge') throw new UserError('Unknown program');
    if (url.pathname.endsWith('install')) void made3d.install(which); else if (url.pathname.endsWith('open')) wrap(() => made3d.openForge());
    else { const folder = wrap(() => made3d.check(which, text(b.folder))); engine.setSettings({ folders: { ...engine.getSettings().folders, [which]: folder } }); }
    send('programs', {}); return made3d.info();
  }],
  ['GET', /^\/api\/games\/(\d+)\/studio-edits$/, (_q, _r, id) => wrapAsync(() => studioSync.edits(engine.game(id)))],
  ['POST', /^\/api\/games\/(\d+)\/studio-edits$/, async (q, _r, id) => {
    const { seen } = await body(q); if (!seen || typeof seen !== 'object' || !Object.keys(seen).length || !Object.values(seen).every((v) => typeof v === 'string')) throw new UserError('Choose a script first');
    return wrapAsync(() => engine.fromStudio(id, (x) => studioSync.take(x, Object.keys(seen), seen)));
  }],
  ['POST', /^\/api\/games\/(\d+)\/needed$/, async (q, _r, id) => { const b = await body(q); if (!Array.isArray(b.names) || !b.names.length || !b.names.every((n: unknown) => typeof n === 'string') || typeof b.needed !== 'boolean') throw new UserError('Choose a model first'); await wrapAsync(() => studioSync.need(engine.game(id), b.names, b.needed)); return {}; }],
  ['POST', /^\/api\/studio\/free$/, async (q) => { const { task } = await body(q); engine.freeStudio(typeof task === 'number' ? task : undefined); return {}; }],
  ['GET', /^\/api\/poweroff$/, () => power.info()],
  ['POST', /^\/api\/poweroff$/, async (q) => { const b = await body(q); wrap(() => power.set(b.on === true)); return power.info(); }],
  ['GET', /^\/api\/backups$/, () => backup.info()],
  ['POST', /^\/api\/backups$/, async (q) => { const b = await body(q); wrap(() => {
    if (typeof b.folder === 'string') backup.choose(b.folder.trim()); else if (b.run === true) backup.run(); else if (b.seen === true) backup.seen(); else if (typeof b.restore === 'string' && Array.isArray(b.parts)) backup.restore(b.restore, b.parts); else if (typeof b.show === 'string') { const x = backup.info(); if (!x.list.some((y) => y.name === b.show)) throw new UserError('This backup is not there any more'); process.send?.({ show: join(x.folder, b.show, 'backup.json') }); } else throw new UserError('Nothing to do'); }); return backup.info(); }],
  ['POST', /^\/api\/agents\/pause$/, async (q) => { if ((await body(q)).on === true) engine.easeOff(undefined, true); else engine.goOn(true); return engine.allPaused() ?? {}; }],
  ['GET', /^\/api\/updating$/, () => update.info()],
  ['POST', /^\/api\/updating$/, async (q) => { const b = await body(q); if (b.wait === false) update.hurry(); else if (b.cancel === true) update.cancel(); return update.info(); }],
  ['GET', /^\/api\/friends$/, async () => { await friends.look().catch(() => {}); return { ...friends.info(), copying: copies.copying() }; }],
  ['POST', /^\/api\/friends$/, async (q) => { const b = await body(q); if (!Number.isInteger(b.person)) throw new UserError('Choose a person first'); await wrapAsync(() => friends.invite(b.person, b.games)); return {}; }],
  ['GET', /^\/api\/friends\/games$/, () => { void friends.look().catch(() => {}); return copies.list(); }],
  ['GET', /^\/api\/friends\/talk$/, () => talk.page()],
  ['POST', /^\/api\/friends\/(\d+)\/(say|read)$/, async (q, _r, id, url) => { const b = await body(q); if (url.pathname.endsWith('/read')) talk.read(id); else talk.say(id, b.text, b.about); return {}; }],
  ['POST', /^\/api\/friends\/(\d+)\/(accept|sees|remove|take)$/, async (q, _r, id, url) => {
    const b = await body(q), what = url.pathname.split('/').pop()!;
    return wrapAsync(async () => {
      if (what === 'accept') await friends.accept(id, b.games); else if (what === 'sees') friends.allow(id, b.games, b.chat === true); else if (what === 'remove') { await friends.remove(id); talk.forget(id); }
      else if (what === 'take') return { saved: await copies.take(id, Number(b.game), text(b.item)).finally(() => send('library', {})) };
      return {};
    });
  }],
  ['GET', /^\/api\/friends\/(\d+)\/look$/, (_q, _r, id, url) => wrapAsync<unknown>(() => {
    const q = url.searchParams, what = q.get('what') ?? '', n = (k: string) => q.has(k) ? Number(q.get(k)) : undefined; if (what === 'games') return copies.games(id); if (what === 'assets') return copies.assets(id, n('game')!);
    if (!['game', 'task', 'review', 'diff', 'sounds'].includes(what)) throw new Error('Unknown question'); return copies.look(id, what as 'game', { game: n('game'), task: n('task'), review: n('review'), path: q.get('path') ?? undefined });
  })],
  // A picture, video, sound or model out of a friend's game, straight from their PC.
  ['GET', /^\/api\/friends\/(\d+)\/file$/, async (_q, res, id, url) => {
    const path = url.searchParams.get('path') ?? '', type = ['.png', '.jpg', '.jpeg', '.webp', '.mp4', '.wav', '.glb'].includes(extname(path).toLowerCase()) && TYPES[extname(path).toLowerCase().replace('.jpeg', '.jpg')]; if (!type) throw new UserError('This cannot be opened');
    let n = 0; const parts = friends.file(id, path), first = await wrapAsync(() => parts.next()); res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'private, max-age=3600' });
    try { for (let v = first; !v.done; v = await parts.next()) { n += v.value.length; if (n > 100e6 || res.destroyed) break; if (!res.write(v.value)) await Promise.race([once(res, 'drain'), once(res, 'close')]); } res.end(); } catch { res.destroy(); }
  }],
  ['GET', /^\/api\/phone$/, () => phone.info()],
  ['POST', /^\/api\/phone\/(switch|link|cancel|code|remove)$/, async (q, _r, _i, url) => { const b = await body(q), what = url.pathname.split('/').pop(); await wrapAsync(async () => what === 'switch' ? phone.switch(b.on === true) : what === 'link' ? phone.link() : what === 'cancel' ? phone.cancel() : what === 'code' ? phone.code(text(b.code)) : phone.remove(text(b.id))); return phone.info(); }],
  ['GET', /^\/api\/reminders$/, () => remind.all()],
  ['POST', /^\/api\/reminders\/(\d+)$/, async (q, _r, id) => { const b = await body(q); wrap(() => { if (b.minutes === undefined) remind.remove(id); else remind.again(id, b.minutes); }); return remind.all(); }],
  ['GET', /^\/api\/busy$/, () => ({ busy: engine.busy(), importing: imports.busy(), release: planned.next() })],
  ['GET', /^\/api\/games\/(\d+)\/release$/, (_q, _r, id) => planned.get(engine.game(id).id)],
  ['POST', /^\/api\/games\/(\d+)\/release$/, async (q, _r, id) => { const b = await body(q); engine.game(id); if (b.publish === true && b.here !== true) await onRoblox.recheck(id); wrap(() => b.cancel === true ? planned.cancel(id) : planned.set(id, b)); return planned.get(id); }],
  ['GET', /^\/api\/games$/, () => db.all('SELECT * FROM games ORDER BY id DESC')],
  ['POST', /^\/api\/games$/, async (q) => {
    const b = await body(q); if (typeof b.name !== 'string') throw new UserError('Give the game a name');
    return engine.createGame(b.name, typeof b.folder === 'string' ? b.folder : undefined, typeof b.description === 'string' ? b.description : '');
  }],
  ['POST', /^\/api\/games\/(\d+)\/remove$/, async (q, _r, id) => { await body(q); if (onRoblox.sending(id)) throw new UserError('This game is being sent to Roblox right now. Wait until that is done.'); await engine.removeGame(id); return {}; }],
  ['GET', /^\/api\/removed$/, () => removedGames(db)],
  ['POST', /^\/api\/removed\/(\d+)\/back$/, async (q, _r, id) => { await body(q); return engine.putBack(id); }],
  ['GET', /^\/api\/import$/, () => ({ now: imports.progress() })],
  ['GET', /^\/api\/import\/sessions$/, () => wrapAsync(() => imports.sessions())],
  ['POST', /^\/api\/import\/look$/, async (q) => { const b = await body(q); return wrapAsync(() => imports.look(text(b.folder), typeof b.session === 'string' ? b.session : undefined)); }],
  ['POST', /^\/api\/import$/, async (q) => { const b = await body(q); wrap(() => imports.start({ folder: text(b.folder), name: text(b.name), session: typeof b.session === 'string' ? b.session : undefined, talk: b.talk === true })); return {}; }],
  ['POST', /^\/api\/import\/(stop|clear)$/, async (q, _r, _i, url) => { await body(q); if (url.pathname.endsWith('stop')) imports.stop(); else imports.clear(); return {}; }],
  ['GET', /^\/api\/games\/(\d+)\/roblox$/, (_q, _r, id) => onRoblox.page(id)],
  ['GET', /^\/api\/games\/(\d+)\/roblox\/store$/, (_q, _r, id, url) => onRoblox.store(id, url.searchParams.has('fresh')).catch((e) => { throw new UserError(e.message); })],
  ['GET', /^\/api\/games\/(\d+)\/numbers\/update$/, (_q, _r, id, url) => onRoblox.effect(id, url.searchParams.has('day') ? Number(url.searchParams.get('day')) : null, url.searchParams.has('fresh')).catch((e) => { throw new UserError(e.message); })],
  ['GET', /^\/api\/games\/(\d+)\/numbers$/, (_q, _r, id, url) => onRoblox.numbers(id, url.searchParams.has('fresh'), false).catch((e) => { throw new UserError(e.message); })],
  ['POST', /^\/api\/games\/(\d+)\/roblox\/sell$/, async (q, _r, id) => { const b = await body(q); return onRoblox.sell(id, b).catch((e) => { throw new UserError(e.message); }); }],
  ['POST', /^\/api\/games\/(\d+)\/roblox\/restart$/, async (q, _r, id) => { const b = await body(q); await wrapAsync(() => onRoblox.restart(id, { all: b.all === true, minutes: Number(b.minutes) || 0, message: b.message })); return {}; }],
  ['GET', /^\/api\/games\/(\d+)\/roblox\/restart-note$/, (_q, _r, id) => ({ shown: hearsRestarts(engine.game(id).path) })],
  ['GET', /^\/api\/games\/(\d+)\/admin$/, (_q, _r, id) => { engine.game(id); return controls.look(id); }],
  ['POST', /^\/api\/games\/(\d+)\/admin\/use$/, async (q, _r, id) => { const b = await body(q); engine.game(id); await wrapAsync(() => controls.use(id, b.control, b.button, b.values)); return {}; }],
  ['GET', /^\/api\/games\/(\d+)\/feedback$/, (_q, _r, id) => wrapAsync(() => feedback.look(id))],
  ['POST', /^\/api\/games\/(\d+)\/feedback\/(connect|reply|close)$/, async (q, _r, id, url) => {
    const b = await body(q), what = url.pathname.split('/').pop(); engine.game(id);
    return wrapAsync(async () => { if (what === 'connect') return feedback.connect(id, b.at ?? null); await (what === 'reply' ? feedback.reply(id, b.player, b.message, b.text === undefined ? '' : b.text) : feedback.close(id, b.player, b.message, b.done === true)); return {}; });
  }],
  ['GET', /^\/api\/games\/(\d+)\/notes$/, (_q, _r, id) => wrapAsync(() => notes.look(id))],
  ['POST', /^\/api\/games\/(\d+)\/notes\/(connect|add|tick|send)$/, async (q, _r, id, url) => {
    const b = await body(q), what = url.pathname.split('/').pop(), keys = () => { if (!Array.isArray(b.keys) || !b.keys.length || b.keys.length > 200 || !b.keys.every((k: unknown) => typeof k === 'string')) throw new UserError('Choose some notes first'); return b.keys as string[]; };
    return wrapAsync(async () => what === 'connect' ? notes.connect(id, b.at ?? null) : what === 'add' ? (await notes.add(id, b.text), {}) : { failed: what === 'tick' ? await notes.tick(id, keys(), b.done === true) : await notes.send(id, keys()) });
  }],
  ['GET', /^\/api\/roblox-owners$/, (_q, _r, _i, url) => onRoblox.owners(url.searchParams.has('fresh')).catch((e) => { throw new UserError(e.message); })],
  ['GET', /^\/api\/game-icons$/, () => onRoblox.icons()],
  ['POST', /^\/api\/games\/(\d+)\/roblox\/(link|unlink|online|save|push|picture|made|owner|animate|sounds)$/, async (q, _r, id, url) => {
    const b = await body(q); try {
      switch (url.pathname.split('/').pop()) {
        case 'link': await onRoblox.link(id, text(b.link)); break; case 'unlink': onRoblox.unlink(id); planned.cancel(id); break; case 'online': onRoblox.buildOnline(id, b.on === true); if (planned.get(id).plan?.publish) planned.cancel(id); break; /* it was planned for the other place */ case 'animate': onRoblox.animate(id, text(b.name)); break; case 'sounds': onRoblox.sound(id, Array.isArray(b.names) ? b.names.slice(0, 300).map(text) : []); break; case 'owner': await onRoblox.owner(id, Number.isSafeInteger(b.group) ? b.group : null); break; case 'save': onRoblox.save(id, b); break; case 'push': void (b.saved === true ? onRoblox.pushSaved(id) : onRoblox.push(id, b.replace === true)); break;
        case 'made': onRoblox.putAway(id, Array.isArray(b.names) ? b.names.map(text) : [], b.away === true); break;
        case 'picture': return b.made !== undefined ? onRoblox.addMade(id, text(b.made), b.square === true) : onRoblox.addArt(id, text(b.path), b.square === true);
        default: throw new Error('The app does not know how to do this'); // never say it worked when nothing was done
      } return {};
    } catch (e: any) { throw new UserError(e.message); }
  }],
  ['GET', /^\/api\/games-folder$/, () => ({ folder: engine.defaultFolder() })],
  ['GET', /^\/api\/games\/(\d+)$/, (_q, _r, id) => engine.state(id)],
  ['POST', /^\/api\/games\/(\d+)\/chat$/, async (q, _r, id) => { const b = await body(q), pictures = b.pictures ?? []; if (!Array.isArray(pictures) || !pictures.every((p: unknown) => typeof p === 'string')) throw new UserError('Unknown pictures'); engine.chat(id, String(b.text ?? '').trim(), pictures); return {}; }],
  ['POST', /^\/api\/games\/(\d+)\/pictures$/, async (q, _r, id) => {
    if (!/^image\/(png|jpeg)$/.test(q.headers['content-type'] ?? '')) throw new UserError('Only PNG and JPG pictures can be added');
    const parts: Buffer[] = []; let size = 0; for await (const c of q) { size += c.length; if (size > 20e6) throw new UserError('That picture is too big. Up to 20 MB works.'); parts.push(c); } return engine.addPicture(id, Buffer.concat(parts));
  }],
  ['POST', /^\/api\/games\/(\d+)\/chat\/unread$/, async (q, _r, id) => { await body(q); engine.sendUnread(id); return {}; }],
  ['POST', /^\/api\/games\/(\d+)\/chat\/stop$/, async (q, _r, id) => { await body(q); engine.stopLead(id); return {}; }],
  ['POST', /^\/api\/games\/(\d+)\/place$/, async (q, _r, id) => {
    const b = await body(q), there = b.reviewId === undefined && b.test !== true && b.file !== true && onlinePlace(engine.game(id));
    if (there) {
      if (studioSync.state().connected.some((c) => c.game === id)) throw new UserError('A place of this game is already open in Studio.');
      if (Date.now() - (opening.get(id) ?? 0) < 20_000) throw new UserError('Studio is already opening it.');
      opening.set(id, Date.now()); await openOnline(there).catch((e) => { opening.delete(id); throw new UserError(e.message); }); return { online: true };
    }
    if (b.reviewId !== undefined || b.test === true) {
      const as = typeof b.player === 'string' && b.player ? b.player : undefined, v = b.test === true ? await engine.tryGame(id, as) : await engine.tryVersion(Number(b.reviewId), as); if (v.script) await openPrepared(v.path, v.script).catch((e) => { throw new UserError(e.message); }); else execFile('explorer.exe', [v.path]);
      return { saves: v.saves, map: v.map, saved: v.saved, file: v.file, online: v.online, why: v.why };
    }
    const p = studioSync.installed() ? await studioSync.place(engine.game(id)).catch((e) => { throw new UserError(e.message); }) : await engine.testPlace(id); execFile('explorer.exe', [p]); return { path: p }; }],
  ['POST', /^\/api\/games\/(\d+)\/test-data\/clear$/, async (q, _r, id) => { await body(q); engine.game(id); studioSync.tests.saves.clear(String(id)); return {}; }],
  ['GET', /^\/api\/tasks\/(\d+)\/undo$/, (_q, _r, id) => engine.undoInfo(id)],
  ['POST', /^\/api\/tasks\/(\d+)\/(undo|put-back)$/, async (q, _r, id, url) => { const b = await body(q); return engine.undo(id, url.pathname.endsWith('put-back'), String(b.note ?? '').slice(0, 2000)); }],
  ['POST', /^\/api\/questions\/(\d+)\/rules$/, async (q, _r, id) => { const b = await body(q); if (!Array.isArray(b.take) || !b.take.every(Number.isInteger) || typeof (b.keep ?? {}) !== 'object') throw new UserError('Choose which changes to make'); engine.cleanRules(id, b.take, b.keep ?? {}); return {}; }],
  ['POST', /^\/api\/games\/(\d+)\/rules\/delete$/, async (q, _r, id) => { const b = await body(q); engine.deleteRule(id, Number(b.id), text(b.text)); return {}; }],
  ['POST', /^\/api\/games\/(\d+)\/rules\/back$/, async (q, _r, id) => { engine.putRulesBack(id, Number((await body(q)).id)); return {}; }],
  ['POST', /^\/api\/questions\/(\d+)\/close$/, async (q, _r, id) => { await body(q); engine.dismiss(id); return {}; }],
  ['POST', /^\/api\/questions\/(\d+)$/, async (q, _r, id) => { engine.answer(id, text((await body(q)).answer)); return {}; }],
  ['GET', /^\/api\/tasks\/(\d+)\/events$/, (_q, _r, id) => db.all('SELECT * FROM (SELECT * FROM events WHERE task_id=? ORDER BY id DESC LIMIT 500) ORDER BY id', id)],
  ['POST', /^\/api\/tasks\/(\d+)\/message$/, async (q, _r, id) => { engine.message(id, text((await body(q)).text)); return {}; }],
  ['POST', /^\/api\/paused\/try$/, async (q) => { await body(q); engine.wake(true); return {}; }],
  ['POST', /^\/api\/tasks\/(\d+)\/stop$/, async (q, _r, id) => { await body(q); engine.stop(id); return {}; }],
  ['POST', /^\/api\/tasks\/(\d+)\/resume$/, async (q, _r, id) => { await body(q); engine.resume(id); return {}; }],
  ['GET', /^\/api\/reviews\/(\d+)\/files$/, (_q, _r, id) => engine.reviewFiles(id)],
  ['GET', /^\/api\/games\/(\d+)\/test-players$/, (_q, _r, id) => engine.gamePlayers(id)],
  ['GET', /^\/api\/reviews\/(\d+)\/test-players$/, (_q, _r, id) => engine.testPlayers(id)],
  ['GET', /^\/api\/reviews\/(\d+)\/sounds$/, (_q, _r, id) => engine.reviewSounds(id)],
  ['GET', /^\/api\/reviews\/(\d+)\/world$/, (_q, _r, id) => engine.reviewWorld(id)],
  ['GET', /^\/api\/reviews\/(\d+)\/blob$/, (_q, res, id, url) => {
    const path = url.searchParams.get('path') ?? '', type = TYPES[extname(path).toLowerCase()];
    const p = engine.reviewBlob(id, path);
    res.writeHead(200, { 'Content-Type': type && /image\/(png|jpeg|svg)|model/.test(type) ? type : 'application/octet-stream', 'Cache-Control': 'private, max-age=3600', ...(/svg/.test(type ?? '') ? { 'Content-Security-Policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:" } : {}) }); // an svg opened by itself may not run scripts
    p.on('error', () => res.destroy()); p.stderr.resume(); p.stdout.pipe(res);
  }],
  ['POST', /^\/api\/reviews\/(\d+)\/decide$/, async (q, _r, id) => {
    const b = await body(q); if (!['approve', 'deny', 'change'].includes(b.action)) throw new UserError('Unknown decision');
    const pictures = b.pictures ?? []; if (!Array.isArray(pictures) || !pictures.every((p: unknown) => typeof p === 'string')) throw new UserError('Unknown pictures');
    return engine.decide(id, b.action, String(b.note ?? ''), pictures, 'owner', b.sounds && typeof b.sounds === 'object' ? b.sounds : {});
  }],
  ['GET', /^\/api\/trends$/, (_q, _r, _i, url) => charts.charts(url.searchParams.has('refresh')).catch((e) => { throw new UserError(`Could not load Roblox's charts: ${e.message}`); })],
  ['GET', /^\/api\/trends\/history$/, (_q, _r, _i, url) => wrapAsync(async () => charts.history((url.searchParams.get('ids') ?? '').split(',').map(Number), Number(url.searchParams.get('hours')), Number(url.searchParams.get('step'))))],
  ['GET', /^\/api\/trends\/(\d+)$/, (_q, _r, id) => charts.game(id).catch((e) => { throw new UserError(e.message); })],
];

const own = new Set<string>();
const server = createServer(async (req, res) => {
  try {
    // Only this PC's own page may use the app: other websites open in the browser are refused.
    const origin = req.headers.origin;
    if ((KEY && req.headers['x-game-maker-key'] !== KEY) || !own.has(req.headers.host ?? '') || (origin && !own.has(origin.replace(/^http:\/\//, ''))) || req.headers['sec-fetch-site'] === 'cross-site') return json(res, 403, { error: 'Not allowed' });
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('X-Frame-Options', 'DENY');
    const url = new URL(req.url!, `http://${req.headers.host}`);
    if (url.pathname.startsWith('/api/')) {
      for (const [method, re, fn] of routes) {
        const m = req.method === method && url.pathname.match(re);
        if (m) { const v = await fn(req, res, Number(m[1]), url); if (!res.headersSent) json(res, 200, v); return; }
      }
      return json(res, 404, { error: 'Not found' });
    }
    if (/^\/sounds\/[0-9a-f]{16}\.wav$/.test(url.pathname)) return file(res, join(cfg.dataDir, 'sounds'), url.pathname.slice(8), 'max-age=86400');
    if (url.pathname.startsWith('/shots/')) return file(res, join(cfg.dataDir, 'shots'), url.pathname.slice(7), 'max-age=86400', req.headers.range);
    const pasted = url.pathname.match(/^\/pasted\/(\d+)\/([\w.-]+)$/); if (pasted) return file(res, engine.pictureDir(Number(pasted[1])), pasted[2], 'max-age=86400');
    const pic = url.pathname.match(/^\/styles\/([a-z0-9-]+)\/([\w.-]+)$/);
    if (pic) return file(res, join(cfg.libraryDir, 'styles', pic[1], 'pictures'), pic[2]);
    const saved = url.pathname.match(/^\/models\/([a-z0-9-]+)(?:\/([\w.-]+)|\.glb)$/);
    if (saved) return saved[2] ? file(res, join(cfg.libraryDir, 'models', saved[1], 'pictures'), saved[2]) : file(res, join(cfg.libraryDir, 'models'), wrap(() => engine.models.glb(saved[1])));
    const theirs = url.pathname.match(/^\/shared\/([a-f0-9]{24})\/([^/]+)$/);
    if (theirs) { const at = await shared.file(theirs[1], decodeURIComponent(theirs[2])).catch(() => null); return at ? file(res, join(cfg.dataDir, 'shared'), at) : json(res, 404, { error: 'Not found' }); }
    const art = url.pathname.match(/^\/art\/(\d+)\/([\w.-]+)$/); if (art) return file(res, join(cfg.dataDir, 'roblox', art[1]), art[2]);
    const own3d = url.pathname.match(/^\/games\/(\d+)\/models\/([^/]+)\.glb$/);
    if (own3d) { const dir = engine.game(Number(own3d[1])).path, m = gameModels(dir).find((x) => x.name === decodeURIComponent(own3d[2])); return m ? file(res, dir, m.path) : json(res, 404, { error: 'Not found' }); }
    const made = url.pathname.match(/^\/games\/(\d+)\/images\/([^/]+)$/);
    if (made) { const dir = engine.game(Number(made[1])).path, m = gameImages(dir).find((x) => x.name === decodeURIComponent(made[2])); return m ? file(res, dir, m.path) : json(res, 404, { error: 'Not found' }); }
    file(res, join(ROOT, 'dist'), url.pathname === '/' ? 'index.html' : url.pathname.slice(1), undefined, req.headers.range);
  } catch (e: any) {
    if (!(e instanceof UserError)) console.error(e);
    if (!res.headersSent) json(res, e instanceof UserError ? 400 : 500, { error: e.message ?? 'Something went wrong' }); else res.destroy();
  }
});
server.on('error', (e: any) => {
  if (e.code === 'EADDRINUSE') { console.log(`Already running (or port ${cfg.port} is taken): http://localhost:${cfg.port}`); process.exit(0); }
  throw e;
});
server.listen(cfg.port, '127.0.0.1', () => {
  const { port } = server.address() as { port: number };
  own.add(`localhost:${port}`).add(`127.0.0.1:${port}`);
  if (process.send) process.send({ port }); else console.log(`Brick Foreman: http://localhost:${port}`);
  oldGemini(cfg.dataDir); engine.oldDrawings(); engine.oldDrawn(); engine.oldVideos(); engine.wake(); void Promise.race([robloxKey, new Promise((r) => setTimeout(r, 20_000).unref())]).then(() => { if (!closing) planned.start(); }); remind.start(); backup.start(); forgeUpdates.start(); void studioSync.start(); void studioSync.lookBack(); engine.goOn(); engine.tick(); accounts.claude.check(); accounts.codex.check(); accounts.gemini.check(); if (!process.send) { void sharing.check(); void phone.restore(''); }
});
let closing = false;
const close = () => { if (closing) return; closing = true; local.stop(); phone.stop(); friends.stop(); planned.stop(); remind.stop(); tokenUse.stop(); backup.stop(); forgeUpdates.stop(); sharing.stop(); accounts.claude.stop(); ahead.stop(); studioSync.stop(); engine.shutdown(); const t0 = Date.now(); setInterval(() => { if (engine.idle() || Date.now() - t0 > 6000) process.exit(0); }, 100); };
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(s, close);
process.on('disconnect', close); // the desktop window closed, or crashed
