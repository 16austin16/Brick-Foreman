import type { Difference } from '../../server/savedata.ts';
import { Fragment, lazy, StrictMode, Suspense, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { createRoot } from 'react-dom/client';
import { Back, Icon, useBar } from './bars.tsx';
import { createPortal } from 'react-dom';
import { useAct } from './act.tsx';
import { PhoneSection } from './phone.tsx';
import { LocalBox } from './local.tsx';
import { FriendsSection, Guard, NotHere, Remarks, TalkView, TheirDiff, TheirSounds, useCopying, useTalk, VisitBar, type FriendGames } from './friends.tsx';
import { friendView, lookId } from './theirs.ts';
import type { TalkPage } from '../../server/friendtalk.ts';
import { keyed, KeyLink } from './keylink.tsx';
import { copyText, Rich } from './rich.tsx';
import { STEPS as TOUR_STEPS, stepIn, Tour } from './tour.tsx';
import { BackupBar, BackupsSection } from './backups.tsx';
import { PickBar, Tick, TickAll, usePicks, type Pick, type Picks } from './pick.tsx';
import { api, glbOf, looking, type Example, type Visit, pic, realApi, setExample, exampleOn, type Part, type TokenRow, type TokenUse, type CreditInfo, type KeyUse, deskOf, type PowerOff, type Release, type Releases, type Updating, type Reminder, sendPicture, num, ROLE, span, STATUS, statusOf, useLoad, useStream, type AgentEvent, type Account, type ClaudeInfo, type ShareInfo, type Game, type Kind, type LiveTask, endOf, type Model, type Modeling, type ProgramInfo, type Tool, type Provider, type Settings, type Study, type Style, type SavedModel, type Look, type Progress, type SessionInfo, type Parcel, type Sending, type Shared, type Shares, type PublicPage, type Person, type GameItem, type RobloxPage, type Art, type Owners, type Who, type Ai, type Question, type Review, type ReviewFile, type State, type TrendGame, type Trends, type PlanLimit, type Usage, type UsageRow, type Store, type ForSale, type History, type RulePlan, type SellRow } from './api.ts';
import { slug } from '../../server/slug.ts';
import type { Offer } from '../../server/edits.ts';
import type { ForgeInfo } from '../../server/forgenews.ts';
import type { Compared, LineId, Numbers } from '../../server/numbers.ts';
import { Bars, KINDS, LINES, pieces, Plot, share, shortNum } from './plot.tsx';
import type { NumbersPage, UpdatePage } from '../../server/roblox.ts';
import { inOrder, requests, waitsFor } from './order.ts';
import { Diff } from './diff.tsx';
import { Play, Sounds } from './sound.tsx';
import { AdminView } from './admin.tsx';
import './style.css';
const Viewer = lazy(() => import('./Viewer.tsx')), World = lazy(() => import('./World.tsx')), PLACEMENTS = 'Assets/Placements.json';

type Page = 'chat' | 'agents' | 'review' | 'admin' | 'numbers' | 'library' | 'friends' | 'trends' | 'usage' | 'roblox' | 'settings';
const PAGES: [Page, string][] = [['chat', 'Orchestrator'], ['agents', 'Agents'], ['review', 'Review'], ['admin', 'Admin'], ['roblox', 'Roblox page'], ['numbers', 'Numbers'], ['library', 'Library'], ['friends', 'Friends'], ['trends', 'Trending'], ['usage', 'Usage'], ['settings', 'Settings']];
const readHash = () => { const [p, id, ...rest] = location.hash.slice(1).split('/'); return { page: (PAGES.some(([x]) => x === p) ? p : 'chat') as Page, id: Number(id) || null, name: id || null, item: rest.length ? decodeURIComponent(rest.join('/')) : null }; };
const goTo = (hash: string) => { location.hash = hash; };
const go = (page: Page, id?: number | null) => goTo(id ? `${page}/${id}` : page);
/** For a jump that comes after waiting: it only happens if the owner is still on the page they clicked on. */
const goLater = () => { const from = location.hash; return (hash: string) => { if (location.hash === from) goTo(hash); }; };

const enterSends = (send: () => void) => (e: KeyboardEvent) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } };

interface SavedRows { rows: Difference[]; more: number }
/** What was typed in the chat but not sent. It is still there after the tour, and after a look at a friend's game. */
interface Kept { draft: string; pics: Record<number, string[]> }
interface OnTour { step: number; go: (step: number) => void; end: (finished: boolean) => void }
/** The app, or during the tour the same app with an example game in it. They are two of them, so nothing of one gets into the other. */
function Root() {
  const [step, setStep] = useState<number | null>(null), from = useRef(''), seen = useRef(false), mine = useRef<Kept>({ draft: '', pics: {} }), example = useRef<Kept>({ draft: '', pics: {} }), kept = step === null ? mine : example;
  const tourGame = useRef<Example | null>(null), [visit, setVisit] = useState<Visit | null>(null);
  const begin = async () => { const { example: made } = await import('./sample.ts'); from.current = visit ? '' : location.hash.slice(1); setVisit(null); setExample(tourGame.current = made()); example.current = { draft: '', pics: {} }; setStep(0); };
  /** Opens a friend's game in the usual pages, or goes back to the owner's own. */
  const look = (v: Visit | null, to?: string) => { const at = location.hash.slice(1).split('/')[0]; setExample(v ? friendView(v, tourGame.current) : tourGame.current); setVisit(v); goTo(to ?? (['agents', 'review', 'library'].includes(at) ? at : v ? 'agents' : 'chat')); };
  const askOwn = (text: string) => { const was = kept.current.draft; kept.current = { ...kept.current, draft: was.trim() ? `${was}\n${text}` : text }; look(null, 'chat'); };
  const end = async (finished: boolean) => { seen.current = true; await realApi('/settings', { tourSeen: true }).catch(() => {}); setExample(tourGame.current = null); setVisit(null); goTo(finished ? 'chat' : from.current || 'chat'); setStep(null); };
  return <App key={`${step === null ? 'own' : 'example'} ${visit ? lookId(visit) : ''}`} visit={visit} look={look} askOwn={askOwn} tour={step === null ? null : { step, go: (n) => { if (visit) look(null); setStep(n); }, end: (x) => void end(x) }} begin={() => void begin()} seen={seen} kept={kept} />;
}
function App({ tour, begin, seen, kept, visit, look, askOwn }: { /** The friend's game that is open. */ visit: Visit | null; look: (v: Visit | null, to?: string) => void; askOwn: (text: string) => void; tour: OnTour | null; begin: () => void; seen: RefObject<boolean>; kept: RefObject<Kept> }) {
  const [route, setRoute] = useState(readHash), [gameId, setGameId] = useState<number | null>(() => Number(localStorage.getItem('game')) || null);
  const [creating, setCreating] = useState(false), [leaving, setLeaving] = useState(false), [online, setOnline] = useState(false), [lost, setLost] = useState(false), [draft, setDraft] = useState(kept.current.draft), [pics, setPics] = useState<Record<number, string[]>>(kept.current.pics);
  useEffect(() => { if (!visit) kept.current = { draft, pics }; }, [draft, pics]);
  const games = useLoad<Game[]>(() => api('/games'), 'games');
  const ownId = games.data?.some((x) => x.id === gameId) ? gameId : games.data?.[0]?.id ?? null, id = visit ? lookId(visit) : ownId;
  const st = useLoad<State>(id ? () => api(`/games/${id}`) : null, id);
  const studio = useLoad<StudioState>(() => api('/studio'), 'studio'); useStream((k) => { if (k === 'studio' || k === 'open') studio.reload(); });
  const auth = useLoad<Accounts>(() => api('/auth'), 'auth'), set = useLoad<SettingsData>(() => api('/settings'), 'settings');
  const [stream, setStream] = useState('');
  useEffect(() => { const f = () => setRoute(readHash()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  useEffect(() => { setStream(st.data?.leadText ?? ''); }, [st.data]);
  useStream((k, v) => {
    if (k === 'lost') setLost(true);
    if (k === 'open') { setLost(false); games.reload(); st.reload(); auth.reload(); set.reload(); }
    if (k === 'auth') auth.reload();
    if (k === 'settings') { set.reload(); st.reload(); }
    if (k === 'change' && !visit) { st.reload(); if (v.gameId !== id) games.reload(); } // agents are shared, so work in another game counts too
    if (k === 'delta' && v.gameId === id) setStream((s) => s + v.text);
  });
  const s = st.data, asks = s?.questions.filter((q) => q.answer === null) ?? [], toReview = s?.tasks.filter((t) => t.status === 'review' && !t.busy) ?? [], working = s?.tasks.filter((t) => t.busy).length ?? 0;
  useEffect(() => { if (tour) return; const n = asks.length + toReview.length; document.title = visit ? `${visit.gameName}, by ${visit.name}` : `${n ? `(${n}) ` : ''}${s?.game.name ?? 'Brick Foreman'}`; });
  const pick = (g: number) => { if (!tour) localStorage.setItem('game', String(g)); if (visit) look(null); else setGameId(g); };
  const ask = (t: string) => { if (visit) return askOwn(t); setDraft(draft.trim() ? `${draft}\n${t}` : t); go('chat'); };
  /** Linking with friends is open to these accounts only, for now. */ const linking = !!auth.data?.share.user?.phone;
  const friends = useLoad<{ friends: { state: string }[] }>(linking ? () => api('/friends') : null, `friends ${linking}`), wants = friends.data?.friends.filter((f) => f.state === 'asks').length, theirs = useLoad<FriendGames[]>(linking ? () => api('/friends/games') : null, `games ${linking}`), talk = useTalk(linking), linked = theirs.data ?? [], news = talk?.list.filter((m) => !m.mine && !m.read).length ?? 0;
  useStream((k, v) => { if (linking && (k === 'open' || (k === 'friends' && !(v && ('copying' in v || 'talk' in v))))) { void friends.reload(); void theirs.reload(); } });
  useEffect(() => { if (!linking || tour) return; const t = setInterval(() => { if (!document.hidden) void theirs.reload(); }, visit ? 15_000 : 60_000); return () => clearInterval(t); }, [linking, !!tour]);
  // A friend's game: asked for again every few seconds, because their app does not say when something changes.
  const host = visit && linked.find((f) => f.friend === visit.friend), here = !!host?.here, gone = !!visit && !!theirs.data && (!host || (here && !host.games.some((g) => g.id === visit.game)));
  useEffect(() => { if (!visit || !here || tour) return; void st.reload(); const t = setInterval(() => { if (!document.hidden) void st.reload(); }, 6000); return () => clearInterval(t); }, [here]);
  useEffect(() => { if (visit && st.error) void theirs.reload(); }, [st.error]);
  const shut = (p: Page) => !!visit && ['admin', 'roblox', 'numbers'].includes(p);
  const badge: Record<Page, ReactNode> = { chat: asks.length ? <b className="badge ask">{asks.length}</b> : null, agents: working ? <b className="badge">{working}</b> : null, review: toReview.length ? <b className="badge ask">{toReview.length}</b> : null, admin: null, library: null, friends: news ? <b className="badge ask">{news}</b> : null, trends: null, usage: null, roblox: null, numbers: null, settings: wants ? <b className="badge ask">{wants}</b> : null };
  const place = useAct(), bar = useBar('nav'), TOUR = linking ? TOUR_STEPS : TOUR_STEPS.filter((x) => x.page !== 'friends' && x.sub !== 'friends'), stepOf = (p: string) => stepIn(TOUR, p), due = !tour && !!set.data?.setupDone && !set.data.tourSeen, at = tour && TOUR[tour.step];
  useEffect(() => { if (due && !seen.current) { seen.current = true; begin(); } }, [due]);
  const tourTo = (step: number) => { setCreating(false); tour!.go(step); const { page: p, sub } = TOUR[step]; if (p) goTo(sub ? `${p}/${sub}` : p); };
  // Somebody who clicks on another page during the tour gets the words about that one.
  const was = useRef(route.page); useEffect(() => { if (was.current === route.page) return; was.current = route.page; if (at && at.page !== route.page && stepOf(route.page) >= 0) tour.go(stepOf(route.page)); }, [route]);
  const ring = (x: string) => at && (at.at ?? at.page) === x ? ' ringed' : '';

  if (!auth.data || !set.data) return lost || auth.error ? <p className="error pad">The app is not responding. If this doesn’t go away, close it and open it again.</p> : null;
  if (!set.data.setupDone) return <Welcome accounts={auth.data} />;
  return <div className={`app ${bar.className}`} style={bar.style} onClickCapture={(e) => { if (tour && (e.target as Element).closest(`a[href*="${id}"]`)) e.preventDefault(); /* the example is not on Roblox */ }}>
    <header className="side">
      <div className={`game-pick${ring('game')}`}>
        <span className="lbl-soft" id="game-l">Game</span>
        {games.data && games.data.length > 0 && <GamePick games={games.data} id={id} pick={pick} remove={() => setLeaving(true)} theirs={linked} visit={visit} look={look} />}
        {online && s && <OnlinePlace game={s.game} s={studio.data} close={() => setOnline(false)} />}
        {leaving && s && <RemoveGame game={s.game} working={working + (s.leadBusy ? 1 : 0)} close={() => setLeaving(false)} done={() => { setLeaving(false); games.reload(); }} />}
        <button className="quiet" onClick={() => setCreating(true)}>New game</button>
      </div>
      <nav aria-label="Screens">{PAGES.filter(([p]) => p !== 'friends' || (linking && linked.length > 0)).map(([p, label]) => shut(p) ? <span key={p} className="off" aria-disabled="true" title={`Only ${visit!.name} sees this`}><Icon of={p} /><span>{label}</span></span> : <a key={p} href={`#${p}`} className={ring(p).trim() || undefined} aria-current={route.page === p ? 'page' : undefined} title={bar.shut ? label : undefined} onClick={() => setCreating(false)}><Icon of={p} /><span>{label}</span>{badge[p]}</a>)}</nav>
      <div className={`side-foot${ring('studio')}`}>{visit && <><button disabled>Open game in Studio</button><p>Only {visit.name} can open or change this game.</p></>}{s && !visit && <><OpenGame key={id} id={id!} place={place} noMap={() => setOnline(true)}><StudioLine id={id!} s={studio.data} there={builtOnline(s.game)} online={() => setOnline(true)} /></OpenGame>{place.note}</>}<UsageRing accounts={auth.data} lead={!tour && !visit && s?.leadOn || set.data.ai.orchestrator} /></div>
    </header>
    <main>
      {visit && <VisitBar v={visit} here={here} back={() => look(null)} home={games.data?.find((g) => g.id === ownId)?.name ?? null} />}
      {!tour && <><ReminderBar game={ownId} /><UpdateBar /><BackupBar /><BuilderBar /><ForgeBar on={set.data?.modeling === 'vertex-forge'} /><PowerBar />{st.data?.allPaused && <AllPausedBar p={st.data.allPaused} />}<SignInBar accounts={auth.data} set={set.data} />{id && !visit && <StudioEdits key={`e${id}`} id={id} ready={studio.data?.connected.find((c) => c.game === id)?.ready ?? 0} />}{st.data?.paused.map((p) => <PausedBar key={p.provider + p.only} p={p} pc={!!st.data?.onPc} />)}</>}
      {lost && <p className="lost" role="status">The app is not responding. If this doesn’t go away, close it and open it again.</p>}
      {(games.error || (!visit && st.error)) && <p className="error pad">{games.error || st.error}</p>}
      {!creating && route.page === 'trends' ? <TrendsPage onUse={(t) => { if (visit) return askOwn(t); setDraft(t); go('chat'); }} />
        : !creating && route.page === 'library' ? <Guard key={`library ${id}`}><LibraryPage page={route.name} item={route.item} s={gone ? null : s} online={!auth.data || auth.data.share.online} ask={ask} /></Guard>
        : !creating && route.page === 'friends' && linking ? <TalkView talk={talk} friends={linked} id={route.id} ask={ask} open={(f, m) => { if (!m.own) { const g = f.games.find((x) => x.id === m.game); look({ friend: f.friend, name: f.name, game: m.game, gameName: g?.name ?? m.gameName, place: g?.place ?? null }, `agents/${m.task}`); } else { if (visit || m.game !== ownId) pick(m.game); goTo(`agents/${m.task}`); } }} />
        : !creating && route.page === 'usage' ? <UsagePage games={games.data ?? []} accounts={auth.data} />
        : !creating && route.page === 'settings' ? <SettingsPage page={route.name} item={route.item} friends={linking ? { games: games.data ?? [], wants: wants ?? 0, visit: look } : null} set={set.data} accounts={auth.data} studio={studio.data} tour={begin} />
        : creating || (games.data && !games.data.length) ? <StartGame first={!games.data?.length} start={games.data?.length ? '' : draft} onDone={(g) => { setCreating(false); if (g) { setDraft(''); games.reload(); pick(g.id); go('chat'); } }} />
        : visit && (gone || !s) ? <NotHere v={visit} here={here || !theirs.data} problem={host?.problem || (here ? st.error : '')} gone={gone} />
        : !s || shut(route.page) ? null
        : route.page === 'chat' ? <Chat key={id} s={s} stream={stream} asks={asks} draft={draft} setDraft={setDraft} pics={pics[id!] ?? []} setPics={(f) => setPics((p) => ({ ...p, [id!]: f(p[id!] ?? []) }))} />
        : route.page === 'roblox' ? <RobloxPageView key={id} s={s} ask={ask} />
        : route.page === 'admin' ? <AdminView key={id} s={s} tab={route.name} ask={ask} />
        : route.page === 'numbers' ? <NumbersPageView key={id} id={id!} ask={ask} />
        : route.page === 'agents' ? <Guard key={`agents ${id}`}><Agents s={s} set={visit ? null : set.data} asks={asks} openId={route.id} talk={talk} ask={ask} /></Guard>
        : <Guard key={`review ${id}`}><ReviewPage key={id} s={s} queue={toReview} openId={route.id} talk={talk} ask={ask} /></Guard>}
    </main>{bar.edge}{tour && <Tour steps={TOUR} step={tour.step} go={tourTo} end={tour.end} />}
  </div>;
}

// ------------------------------------------------------------------ accounts
const PROVIDERS: Provider[] = ['claude', 'codex', 'gemini'], PROGRAM: Record<Provider, string> = { claude: 'Claude', codex: 'Codex', gemini: 'Gemini' }, PLAN: Record<Provider, string> = { claude: 'Claude', codex: 'ChatGPT', gemini: 'Gemini' };
interface Accounts { claude: ClaudeInfo; codex: Account; gemini: Account; share: ShareInfo }
/** Only for sharing with others. The sign-in itself is in the owner's browser. */
function ShareAccount({ a }: { a: ShareInfo }) {
  const act = useAct(); if (!a.ready) return null;
  const start = (way: ShareInfo['ways'][number]) => act.act(async () => { const r = await api('/share/sign-in', { way }); if (r.url) window.open(r.url, '_blank', 'noreferrer'); });
  return <div className="set-row"><div><strong>Sharing</strong><p className="muted">{a.user ? `Signed in with ${WAY[a.user.provider]} as ${a.user.name}. ${a.user.handle ? `Friends find you as ${a.user.handle}.` : 'Sign out and in again once, so friends can find you by your username.'}${a.user.admin ? ' You can approve what others share.' : ''}` : 'Optional. Only needed to share your own models and styles with others.'}</p></div>
    <div className="acct-act">{a.state === 'waiting' ? <><span role="status">Finish signing in in your browser.</span><button disabled={act.busy} onClick={() => act.act(() => api('/share/cancel', {}))}>Cancel</button></>
      : a.user ? <button disabled={act.busy} onClick={() => act.act(() => api('/share/sign-out', {}))}>Sign out</button> : a.ways.map((w) => <button key={w} disabled={act.busy} onClick={() => start(w)}>Sign in with {WAY[w]}</button>)}{a.error && <span className="error" role="alert">{a.error}</span>}{act.note}</div></div>;
}
const WAY = { github: 'GitHub', discord: 'Discord' };
/** Signing in to Codex or Gemini happens in a window of its own and in the browser. */
function AccountAction({ p, a, main }: { p: 'codex' | 'gemini'; a: Account; main?: boolean }) {
  const act = useAct();
  if (a.state === 'checking') return <span className="muted">Checking…</span>;
  if (a.state === 'in') return <span className="ok">Signed in</span>;
  if (a.state === 'installing') return <span role="status">Downloading {PROGRAM[p]}{a.percent !== null ? `, ${a.percent}%` : ''}…</span>;
  if (a.state === 'signing-in') return <span role="status">Finish signing in in your browser. If no page opened, use the link in the {PROGRAM[p]} window.</span>;
  return <div className="acct-act"><button className={main ? 'primary' : ''} disabled={act.busy} onClick={() => act.act(() => api('/auth/sign-in', { provider: p }))}>{a.state === 'unfinished' ? 'Try again' : a.state === 'missing' ? 'Download and sign in' : `Sign in to ${PLAN[p]}`}</button>
    {a.state === 'unfinished' && <span className="muted">The sign-in was not finished.</span>}{a.error && <span className="error">{a.error}</span>}{act.note}</div>;
}
/** Claude runs through the owner's own Claude Code, or with their API key. Neither the key nor a sign-in passes through this page's requests. */
function ClaudeAction({ a, main }: { a: ClaudeInfo; main?: boolean }) {
  const act = useAct();
  switch (a.state) {
    case 'checking': return <span className="muted">Checking…</span>;
    case 'in': return a.mode === 'key' ? <span className="ok">API key works</span> : <span className="ok">Claude Code found{a.payPerUse ? '' : ', signed in'}</span>;
    case 'missing': return <div className="acct-act"><a className={main ? 'button primary' : 'button'} href="https://code.claude.com/docs/en/setup" target="_blank" rel="noreferrer">Get Claude Code</a><span className="muted">Not installed yet. This page notices when it is.</span></div>;
    case 'old': return <span>{a.version ? `Claude Code ${a.version} is too old for this app.` : 'This copy of Claude Code does not start.'} Run <code>claude update</code> in a terminal.</span>;
    case 'out': return <div className="acct-act"><button className={main ? 'primary' : ''} disabled={act.busy} onClick={() => act.act(() => api('/auth/sign-in', { provider: 'claude' }))}>Open Claude Code</button><span className="muted">Sign in there. If it does not ask, type /login.</span>{act.note}</div>;
    case 'no-key': return <span>No API key saved.</span>;
    case 'getting': return <span role="status">Downloading the part that runs Claude{a.percent !== null ? `, ${a.percent}%` : ''}…</span>;
    case 'not-got': return <div className="acct-act"><span className="error" role="alert">{a.error}</span><button disabled={act.busy} onClick={() => act.act(() => api('/auth/claude', { mode: 'key' }))}>Try again</button></div>;
    case 'bad-key': return <span className="error">Anthropic no longer accepts this API key.</span>;
  }
}
function KeyForm({ replace, beside, done }: { replace?: boolean; /** The plan stays, the key joins it. */ beside?: boolean; done: () => void }) {
  const [key, setKey] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  if (!window.desktop?.saveKey) return <p className="muted small">API keys can only be saved in the desktop app.</p>;
  const save = async () => { setBusy(true); setError(''); const e = await (beside ? api('/auth/claude', { mode: 'plan', beside: true }) : Promise.resolve()).then(() => window.desktop!.saveKey(key)).catch(() => 'The key could not be saved.'); setBusy(false); setKey(''); if (e) setError(e); else done(); };
  return <form className="key-form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
    <label htmlFor="key">{replace ? 'New API key' : 'API key'}</label>
    <div className="row"><input id="key" type="password" autoComplete="off" spellCheck={false} placeholder="sk-ant-…" value={key} onChange={(e) => setKey(e.target.value)} /><button className="primary" disabled={busy || !key.trim()}>{busy ? 'Checking…' : beside ? 'Save key' : 'Save and use'}</button></div>
    {error && <p className="error" role="alert">{error}</p>}
    <p className="muted small">{beside ? 'Make the key in the Console organization that your plan\'s credits go to.' : 'You pay Anthropic for what the agents use, apart from any plan.'} <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer">Make a key</a> and set a spending limit there. Windows locks the key on this PC, and it is only sent to Anthropic.</p></form>;
}
function ClaudeAccount({ a }: { a: ClaudeInfo }) {
  const act = useAct(), [form, setForm] = useState(false), use = (mode: 'plan' | 'key') => { if (mode === 'key' && !a.hasKey) return setForm(true); setForm(false); if (mode !== a.mode) act.act(() => api('/auth/claude', { mode })); };
  const shown = form && !a.hasKey ? 'key' : a.mode;
  return <div className="claude-acct"><div><strong>Claude</strong><p className="muted">{shown === 'key' ? 'Uses your API key. You pay for what is used.' : a.state === 'in' && a.payPerUse ? 'Uses your Claude Code, which is set up with an API key. You pay for what is used.' : 'Uses the Claude Code on this PC, and the plan it is signed in to.'}</p></div>
    <div className="stack"><div className="seg" role="group" aria-label="How to use Claude"><button aria-pressed={shown === 'plan'} disabled={act.busy} onClick={() => use('plan')}>My Claude Code</button><button aria-pressed={shown === 'key'} disabled={act.busy} onClick={() => use('key')}>API key</button></div>
      {shown === a.mode && <ClaudeAction a={a} />}
      {(form || a.mode === 'key' && ['no-key', 'bad-key'].includes(a.state)) && <KeyForm replace={a.hasKey} done={() => setForm(false)} />}
      {a.mode === 'key' && a.hasKey && !form && <div className="row"><button onClick={() => setForm(true)}>Change key</button><button onClick={() => act.act(async () => { await window.desktop?.removeKey(); })}>Remove key</button></div>}{act.note}</div></div>;
}
const dollars = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`, monthDay = (t: number) => new Date(t).toLocaleDateString([], { month: 'long', day: 'numeric' });
function useCredit() { const c = useLoad<CreditInfo>(() => api('/usage/credit'), 'credit'), r = c.reload; useStream((k) => { if (k === 'credit' || k === 'usage' || k === 'settings' || k === 'auth' || k === 'open') r(); }); return c.data; }
const KEY_USE: [KeyUse, string][] = [['off', 'Do not use it'], ['first', 'Use it first, then my plan'], ['after', 'Only when my plan has run out']];
/** The API key and how much of it agents may use each month. */
function CreditSettings({ a }: { a: ClaudeInfo }) {
  const c = useCredit(), act = useAct(), [draft, setDraft] = useState<{ use?: KeyUse; month?: string; keep?: string; day?: string }>({}), [change, setChange] = useState(false); if (!c) return null;
  const only = a.payPerUse, v = { use: draft.use ?? c.use, month: draft.month ?? (c.month ? String(c.month) : ''), keep: draft.keep ?? (c.keep ? String(c.keep) : ''), day: draft.day ?? String(c.day) }, month = Number(v.month || 0), keep = Number(v.keep || 0), on = only || v.use !== 'off';
  const save = () => act.act(async () => { await api('/settings', { credit: { use: v.use, month, keep, day: Number(v.day) } }); setDraft({}); });
  const field = (id: 'month' | 'keep', label: string, about: string, none: string) => <div className="set-row"><div><label htmlFor={`cr-${id}`}><strong>{label}</strong></label><p className="muted">{about}</p></div><div className="money"><span aria-hidden="true">$</span><input id={`cr-${id}`} type="number" min={0} step="any" inputMode="decimal" placeholder={none} value={v[id]} onChange={(e) => setDraft({ ...draft, [id]: e.target.value })} /></div></div>;
  return <section><h2>{only ? 'Monthly amount for the API key' : 'API credits beside your plan'}</h2>
    <p className="muted">{only ? 'Agents stop at this amount and go on by themselves when a new month begins.' : 'Claude Max comes with $100 of API credits each month and Ultra with $200. Turn them on under Settings, Billing on claude.ai. What is not used by the end of the month is lost. With an API key, your agents can use them.'}</p>
    {!only && (!a.hasKey || change ? <><KeyForm beside replace={a.hasKey} done={() => setChange(false)} />{change && <div className="row"><button onClick={() => setChange(false)}>Cancel</button></div>}</> : <div className="set-row"><div><strong>API key</strong><p className={a.keyBad ? 'error' : 'muted'}>{a.keyBad ? 'Anthropic does not accept this key any more.' : 'Saved, locked by Windows on this PC.'}</p></div><div className="row"><button onClick={() => setChange(true)}>Change key</button><button onClick={() => act.act(async () => { await window.desktop?.removeKey(); })}>Remove key</button></div></div>)}
    {(only || a.hasKey) && <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
      {!only && <div className="set-row"><div><label htmlFor="cr-use"><strong>When to use it</strong></label><p className="muted">{v.use === 'first' ? 'Agents run on the API key until its amount for the month is used, and on your plan after that.' : v.use === 'after' ? 'Agents run on your plan. The API key takes over when the plan is used up or reaches the percentage you set, until it is back.' : 'Agents only run on your plan.'}</p></div><div><select id="cr-use" value={v.use} onChange={(e) => setDraft({ ...draft, use: e.target.value as KeyUse })}>{KEY_USE.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></div></div>}
      {on && <>{field('month', 'Amount each month', only ? 'Leave it empty for no limit.' : 'What you get each month.', only ? 'No limit' : '100')}{field('keep', 'Leave for other things', month > keep ? `Agents use up to ${dollars(month - keep)} a month.` : 'Agents do not touch this part.', '0')}
        <div className="set-row"><div><label htmlFor="cr-day"><strong>Renews on day</strong></label><p className="muted">{only ? 'The day of the month the amount starts again.' : <>The day of the month your plan is paid. The credits are full again then. You find it on <a href="https://claude.ai/settings/billing" target="_blank" rel="noreferrer">claude.ai, under Settings, Billing</a>: it is the day on your newest invoice.</>}</p></div><div><select id="cr-day" value={v.day} onChange={(e) => setDraft({ ...draft, day: e.target.value })}>{Array.from({ length: 31 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select></div></div></>}
      <div className="row"><button className="primary" disabled={act.busy || !Object.keys(draft).length}>Save</button></div></form>}{act.note}</section>;
}
/** What is left of the API key this month, as far as this app knows. */
function CreditBar({ c, full }: { c: CreditInfo; /** The Usage page, with everything there is to say. */ full?: boolean }) {
  const a = useAct(), may = c.month - c.keep, percent = c.month ? Math.min(100, c.spent / may * 100) : 0;
  return <><div className="limits"><div><p><strong>{c.left === null ? `${dollars(Math.round(c.spent * 100) / 100)} used` : `${dollars(Math.round(c.left * 100) / 100)} left`}</strong>{c.left !== null && <span>{dollars(Math.round(c.spent * 100) / 100)} of {dollars(may)} used</span>}</p>
      {c.left !== null && <div className={`meter ${level(percent)}`} role="meter" aria-label="API credits used this month" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)}><i style={{ width: `${percent}%` }} /></div>}
      <p className="muted small">{c.left === null ? <>Since {monthDay(c.since)}. <a href="#settings/accounts">Set your monthly amount</a> to see what is left.</> : <>{c.keep > 0 && `${dollars(c.keep)} more is left for other things. `}Full again on {monthDay(c.again)}.</>}{c.how === 'beside' && c.left !== null && <> {c.use === 'off' ? 'Agents do not use it.' : c.use === 'first' ? 'Used before your plan.' : 'Used only when your plan has run out.'}</>}{c.how === null && ' The key is not used now.'}</p></div></div>
    {c.empty && <div className="row"><p className="error">Anthropic says nothing is left on this key.</p><button disabled={a.busy} onClick={() => a.act(() => api('/paused/try', {}))}>Try again</button>{a.note}</div>}
    {full && <p className="muted small">Counted by this app, at API prices. Anthropic does not tell apps what is left on a key, so other uses of the key are not in it. <a href="https://platform.claude.com/spending/billing" target="_blank" rel="noreferrer">See the balance at Anthropic</a>{c.left !== null && <> or <a href="#settings/accounts">change the amount</a></>}.</p>}</>;
}
const claudeTrouble: Partial<Record<ClaudeInfo['state'], string>> = { missing: 'Claude Code is not installed on this PC.', old: 'Your Claude Code needs an update.', out: 'Your Claude Code is not signed in.', 'no-key': 'There is no Claude API key.', 'bad-key': 'Your Claude API key does not work.', getting: 'The part that runs Claude is still downloading.', 'not-got': 'The part that runs Claude could not be downloaded.' };
/** Closed messages stay closed until they say something new: the key is what they say. Kept over a restart. */
function useClose(key: string): [boolean, ReactNode] {
  const read = (): string[] => { try { const v = JSON.parse(localStorage.getItem('closed') ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; } }, [, again] = useState(0);
  return [read().includes(key), <button key="close" className="quiet close" aria-label="Close this message" title="Close" onClick={() => { localStorage.setItem('closed', JSON.stringify([...read().filter((x) => x !== key), key].slice(-20))); again((n) => n + 1); }}><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg></button>];
}
/** Shown while something that is set to run on an account is not signed in. */
function SignInBar({ accounts, set }: { accounts: Accounts; set: SettingsData }) {
  const out = PROVIDERS.filter((p) => (Object.keys(set.ai) as Who[]).some((w) => set.ai[w].provider === p && (w !== 'reviewer' || set.review)) && !['in', 'checking'].includes(accounts[p].state));
  return <>{out.map((p) => <SignInLine key={p} p={p} accounts={accounts} />)}</>;
}
function SignInLine({ p, accounts }: { p: Provider; accounts: Accounts }) {
  const [gone, close] = useClose(`sign-in ${p} ${accounts[p].state}`); if (gone) return null;
  return <section className="signin" role="status" aria-label={`${PLAN[p]} sign-in`}><p><strong>{p === 'claude' ? claudeTrouble[accounts.claude.state] : `You are not signed in to ${PLAN[p]}.`}</strong> The orchestrator and agents need it to work.</p>
    <div className="row">{p !== 'claude' ? <AccountAction p={p} a={accounts[p]} main /> : accounts.claude.mode === 'key' ? <a className="button primary" href="#settings/accounts">Open Settings</a> : <ClaudeAction a={accounts.claude} main />}{close}</div></section>;
}
interface Update { /** Built from the source code on this PC. */ local?: boolean; state: 'off' | 'idle' | 'looking' | 'newest' | 'loading' | 'ready' | 'failed'; version: string; next: string; percent: number | null; error: string; /** What the versions since this one bring, newest first. */ news: { version: string; text: string }[] }
/** What the desktop app says about its own version. Null in a browser. */
function useUpdate() {
  const [u, setU] = useState<Update | null>(null);
  useEffect(() => { const d = window.desktop; if (!d?.update) return; void d.update().then(setU); return d.onUpdate(setU); }, []);
  return u;
}
/** The patch notes of the versions that are new. */
function News({ news, open }: { news: Update['news']; open?: boolean }) {
  if (!news.length) return null;
  return <details className="news" open={open}><summary>What's new</summary><div tabIndex={0} role="group" aria-label="What's new">{news.map((n) => <Fragment key={n.version}>{news.length > 1 && <h3>{n.version}</h3>}<Rich text={n.text} /></Fragment>)}</div></details>;
}
const useReminders = () => { const l = useLoad<Reminder[]>(() => api('/reminders'), 'reminders'); useStream((k) => { if (k === 'reminders' || k === 'open') l.reload(); }); return l.data ?? []; };
/** What was due, until the owner says they saw it. */
function ReminderBar({ game }: { game: number | null }) {
  const a = useAct(), due = useReminders().filter((r) => r.fired !== null); if (!due.length) return null;
  return <>{due.map((r) => <section key={r.id} className="signin" role="status" aria-label="Reminder"><p><strong>Reminder{r.game_id !== game && ` for ${r.name}`}:</strong> {r.text} <span className="muted small">Set for {when(r.at)}</span></p>
    <div className="row"><button className="primary" disabled={a.busy} onClick={() => a.act(() => api(`/reminders/${r.id}`, {}))}>Done</button><button disabled={a.busy} onClick={() => a.act(() => api(`/reminders/${r.id}`, { minutes: 60 }))}>Again in an hour</button></div></section>)}{a.note}</>;
}
/** What the orchestrator will remind the owner of in this game. */
function ReminderList({ game }: { game: number }) {
  const a = useAct(), list = useReminders().filter((r) => r.game_id === game && r.fired === null); if (!list.length) return a.note;
  return <><h2>Reminders</h2><ul className="decisions">{list.map((r) => <li key={r.id}><span>{r.text}<small className="muted"> {when(r.at)}</small></span><button className="quiet" disabled={a.busy} aria-label={`Remove reminder: ${r.text}`} title="Remove this reminder" onClick={() => a.act(() => api(`/reminders/${r.id}`, {}))}><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg></button></li>)}</ul>{a.note}</>;
}
const useUpdating = () => { const l = useLoad<Updating>(() => api('/updating'), 'updating'); useStream((k) => { if (k === 'updating' || k === 'open') l.reload(); }); return l.data; };
function UpdateBar() {
  const u = useUpdate(), p = useUpdating(), a = useAct(), [later, setLater] = useState('');
  if (p?.on) return <section className="signin update" role="status" aria-label="Update"><div><p><strong>{p.closing ? 'Everything is paused. Closing for the update…' : 'Pausing for the update.'}</strong> {!p.closing && (p.names.length ? `Waiting until ${p.names.length === 1 ? 'this one has' : `these ${p.names.length} have`} finished ${p.names.length === 1 ? 'its' : 'their'} step, for up to 5 minutes:` : p.other ? `Waiting for ${p.other}.` : '')}</p>{p.names.length > 0 && <p className="muted small">{p.names.slice(0, 6).join('; ')}{p.names.length > 6 && `; and ${p.names.length - 6} more`}</p>}{a.note}</div>
    {!p.closing && <div className="row">{p.names.length > 0 && <button disabled={a.busy} onClick={() => a.act(() => api('/updating', { wait: false }))}>Don't wait</button>}<button disabled={a.busy} onClick={() => a.act(() => api('/updating', { cancel: true }))}>Cancel</button></div>}</section>;
  if (u?.state !== 'ready' || later === u.next) return null;
  return <section className="signin update" role="status" aria-label="Update"><div><p><strong>{u.local ? 'A newer build of Brick Foreman' : `Brick Foreman ${u.next}`} is ready.</strong> Updating pauses your agents first, and they go on by themselves afterwards. {u.local ? 'Or you get it the next time you open the app.' : 'Or it is installed when you close the app.'}</p><News news={u.news} open={!u.local} /></div><div className="row"><button className="primary" onClick={() => void window.desktop!.installUpdate()}>Update now</button><button onClick={() => setLater(u.next)}>Later</button></div></section>;
}
const useBuilder = () => { const l = useLoad<Record<Tool, ProgramInfo>>(() => api('/programs'), 'programs'); useStream((k) => { if (k === 'programs' || k === 'open') l.reload(); }); return l.data?.rojo; };
/** Without Rojo no game can be built, so the app fetches it and says so until it is there. */
function BuilderBar() {
  const r = useBuilder(), a = useAct(), [gone, close] = useClose(`rojo ${r && r.state !== 'missing' ? 'getting' : r?.error}`); if (!r || r.state === 'ready' || gone) return null; const busy = r.state !== 'missing';
  return <section className="signin" role="status" aria-label="Rojo"><p>{busy ? <><strong>Getting Rojo, which builds your games.</strong> {r.state === 'unpacking' ? 'Unpacking…' : `${r.percent ?? 0}% of about 5 MB. You can look around in the meantime.`}</> : <><strong>Rojo is missing, so games cannot be built yet.</strong> {r.error} You can also install it from <a href="https://rojo.space" target="_blank" rel="noreferrer">its website</a>.</>}</p>
    <div className="row">{!busy && <button className="primary" disabled={a.busy} onClick={() => a.act(() => api('/programs/install', { which: 'rojo' }))}>Try again</button>}{a.note}{close}</div></section>;
}
const useForge = () => { const l = useLoad<ForgeInfo>(() => api('/forge'), 'forge'); useStream((k) => { if (k === 'programs' || k === 'open' || k === 'change') l.reload(); }); return l; };
const ForgeButton = ({ f, a, main }: { f: ForgeInfo; a: ReturnType<typeof useAct>; main?: boolean }) => <button className={main ? 'primary' : ''} disabled={a.busy || f.busy.length > 0} onClick={() => a.act(() => api('/forge', { open: true }))}>Update Vertex Forge</button>;
const forgeBusy = (n: string[]) => `Still working in it: ${n.slice(0, 4).join('; ')}${n.length > 4 ? `; and ${n.length - 4} more` : ''}. Updating restarts Vertex Forge, so wait until ${n.length === 1 ? 'it is' : 'they are'} done, or pause ${n.length === 1 ? 'it' : 'them'} first.`;
/** Once for each version. What was put away here is still in Settings. */
function ForgeBar({ on }: { on: boolean }) {
  const f = useForge().data, a = useAct(), u = f?.update; if (!on || !f || !u || f.later) return null;
  return <section className="signin update" role="status" aria-label="Vertex Forge"><div><p><strong>Vertex Forge {u.next} is available.</strong> You have {u.now}. {f.busy.length ? forgeBusy(f.busy) : 'The button opens its update window, where you confirm.'}</p>{u.notes && <News news={[{ version: u.next, text: u.notes }]} />}{a.note}</div><div className="row"><ForgeButton f={f} a={a} main /><button disabled={a.busy} onClick={() => a.act(() => api('/forge', { later: true }))}>Not now</button></div></section>;
}
/** In Settings, next to the program itself. */
function ForgeVersion() {
  const l = useForge(), f = l.data, a = useAct(), [looked, setLooked] = useState(false); if (!f?.now) return null; const u = f.update; // the version itself is in the line above
  return <div className="small forge-version"><p role="status">{u ? <strong>{u.next} is available.</strong> : f.restart ? 'Newer files are installed, but it still runs the old ones. Close it and open it again.' : looked ? 'This is the newest one.' : ''} {(u || f.restart) && f.busy.length > 0 && forgeBusy(f.busy)}</p>{u?.notes && <News news={[{ version: u.next, text: u.notes }]} />}
    <div className="row">{u ? <ForgeButton f={f} a={a} /> : <button className="quiet" disabled={a.busy} onClick={() => a.act(async () => { await api('/forge', { check: true }); await l.reload(); setLooked(true); })}>{a.busy ? 'Checking…' : 'Check for updates'}</button>}</div>{a.note}</div>;
}
const ISSUES = 'https://github.com/16austin16/Brick-Foreman/issues/new/choose';
function AboutSection({ tour }: { tour: () => void }) {
  const u = useUpdate(), rojo = useBuilder(), says: Record<Update['state'], string> = { off: 'This copy was built from the source code, so it does not update itself.', idle: 'New versions download automatically and are installed when you close the app.', looking: 'Checking for a new version…', newest: 'This is the newest version.', loading: `Downloading ${u?.next}${u?.percent != null ? `, ${u.percent}%` : ''}…`, ready: u?.local ? 'A newer build is ready. You get it the next time you open the app.' : `Version ${u?.next} is ready. It will be installed when you close the app.`, failed: `Could not check for a new version: ${u?.error}.` };
  return <><section><h2>Brick Foreman</h2>{u && <div className="set-row"><div><strong>Version {u.version}</strong><p className="muted" role="status">{says[u.state]}</p><News news={u.news} /></div>
    {u.state === 'ready' ? <button className="primary" onClick={() => void window.desktop!.installUpdate()}>Update now</button> : u.state !== 'off' && <button disabled={['looking', 'loading'].includes(u.state)} onClick={() => void window.desktop!.checkUpdate()}>Check now</button>}</div>}
    {rojo && <div className="set-row"><div><strong>Rojo{rojo.version && ` ${rojo.version}`}</strong><p className="muted" title={rojo.folder}>{rojo.state === 'ready' ? 'Builds your games into Roblox places. If you have none of your own, the app downloads one.' : 'Builds your games into Roblox places. It is not here yet.'}</p></div></div>}</section>
    <section><h2>Help</h2><div className="set-row"><div><strong>Tour of the pages</strong><p className="muted">Explains what each page is for.</p></div><button onClick={tour}>Show the tour</button></div></section>
    <section><h2>Problems and ideas</h2><div className="set-row"><div><strong>Tell us on GitHub</strong><p className="muted">Report something that does not work, or suggest something new. It needs a free GitHub account, and everybody can read it.</p></div><a className="button" href={ISSUES} target="_blank" rel="noreferrer">Open the Issues page</a></div></section></>;
}
const usePower = () => { const l = useLoad<PowerOff>(() => api('/poweroff'), 'off'); useStream((k) => { if (k === 'poweroff' || k === 'open') l.reload(); }); return l.data; };
/** Turns the PC off after the work is done, once. */
function AllPausedBar({ p }: { p: NonNullable<State['allPaused']> }) {
  const a = useAct(); return <section className="signin" role="status" aria-label="Paused"><p><strong>You paused all agents.</strong> {p.finishing ? `${p.finishing === 1 ? 'One is' : `${p.finishing} are`} still finishing a step. ` : ''}Nobody starts until you let them go on. The orchestrator still answers you, and you can review.</p><div className="row"><button className="primary" disabled={a.busy} onClick={() => a.act(() => api('/agents/pause', { on: false }))}>Let them go on</button>{a.note}</div></section>;
}
/** In every game at once. */
function PauseAll({ s }: { s: State }) {
  const a = useAct(); if (s.allPaused) return null;
  return <div className="off-row"><button disabled={a.busy} title="In every game. They finish their step first, and nobody starts until you let them go on." onClick={() => a.act(() => api('/agents/pause', { on: true }))}>Pause all agents</button>{a.note}</div>;
}
function PowerSwitch() {
  const p = usePower(), a = useAct(); if (!p?.can) return null;
  return <div className="off-row"><label><input type="checkbox" checked={p.on} disabled={a.busy} onChange={(e) => { const on = e.target.checked; a.act(() => api('/poweroff', { on })); }} /> Shut down this PC when all agents are done</label>{p.on && <p className="muted small">In every game, not only this one. Work that is waiting for your answer or approval counts as done. Work that is waiting for your usage to reset does not, if that happens within 12 hours. You get two minutes to cancel, and programs with unsaved work can still stop it. This turns itself off afterwards.</p>}{a.note}</div>;
}
/** The last two minutes before the PC goes off. */
function PowerBar() {
  const p = usePower(), a = useAct(), [, tick] = useState(0), at = p?.at ?? null; useEffect(() => { if (!at) return; const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, [at]); if (!at) return null;
  return <section className="signin" role="alert" aria-label="Shutting down"><p><strong>All agents are done. This PC shuts down in {span(Math.max(0, at - Date.now()))}.</strong></p><button className="primary" disabled={a.busy} onClick={() => a.act(() => api('/poweroff', { on: false }))}>Keep it on</button>{a.note}</section>;
}
/** The plan is used up: says when everything goes on. */
function PausedBar({ p, pc }: { p: State['paused'][number]; /** The AI on this PC goes on with scripting. */ pc?: boolean }) {
  const [gone, close] = useClose(`paused ${p.provider} ${p.only ?? ''} ${p.by ?? ''} ${p.sure ? p.until : 'open'}`), a = useAct(), at = new Date(p.until), far = p.until - Date.now() > 20 * 3_600_000, time = at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), when = far ? `${at.toLocaleDateString([], { weekday: 'long' })}, ${time}` : time, what = `${PLAN[p.provider]} usage${p.only && p.only !== p.provider ? ` for ${p.only[0].toUpperCase()}${p.only.slice(1)}` : ''}`, over = p.own ? `reached the ${p.at}% that Brick Foreman may use` : p.pictures ? `reached ${p.at}%, and the rest is kept for pictures` : p.at ? `reached the ${p.at}% you set` : 'is used up', again = p.at ? 'Go on anyway' : 'Try now';
  if (gone) return null;
  if (p.key) return <section className="signin" role="status" aria-label="Usage"><p><strong>Your {what} {over}, so your API credits do the work.</strong> {p.sure ? `New work goes back to your plan at ${when}.` : `The app tries your plan again at ${when}.`} <a href="#usage">See what is left</a></p><div className="row"><button disabled={a.busy} onClick={() => a.act(() => api('/paused/try', {}))}>{again}</button>{a.note}{close}</div></section>;
  if (p.money) return <section className="signin" role="status" aria-label="Paused"><p><strong>{p.by ? '' : 'Paused: '}{p.sure ? `${p.by ? 'Your' : 'your'} API key reached the amount you set for this month` : `Anthropic says nothing is left on your API key`}{p.by ? `, so ${PLAN[p.by]} does the work` : ''}.</strong> {p.sure ? `Claude goes on by itself on ${monthDay(p.until)}.` : `The app tries again by itself at ${when}.`} Nothing is lost. <a href="#settings/accounts">Change</a></p><div className="row">{!p.sure && <button disabled={a.busy} onClick={() => a.act(() => api('/paused/try', {}))}>Try now</button>}{a.note}{close}</div></section>;
  if (p.by) return <section className="signin" role="status" aria-label="Usage"><p><strong>Your {what} {over}, so {PLAN[p.by]} does the work.</strong> {!!p.stay?.length && `Set to wait: ${p.stay.join(', ')}. `}{p.sure ? `It goes back by itself at ${when}.` : `The app tries again by itself at ${when}.`} <a href="#settings/accounts">Change</a></p><div className="row"><button disabled={a.busy} onClick={() => a.act(() => api('/paused/try', {}))}>{again}</button>{a.note}{close}</div></section>;
  return <section className="signin" role="status" aria-label="Paused"><p><strong>Paused: your {what} {over}.</strong> {p.sure ? `The orchestrator and ${pc ? 'the other agents' : 'agents'} go on by themselves at ${when}.` : `The app tries again by itself at ${when}.`}{pc && ' The AI on this PC goes on with scripting.'} Nothing is lost, and you can still review and approve.{p.at && <> <a href="#settings/accounts">Change</a></>}</p><div className="row"><button disabled={a.busy} onClick={() => a.act(() => api('/paused/try', {}))}>{again}</button>{a.note}{close}</div></section>;
}
function Welcome({ accounts }: { accounts: Accounts }) {
  const a = useAct(), [form, setForm] = useState(false), c = accounts.claude, start = (provider?: Provider) => a.act(() => api('/setup', { provider }));
  const go = (p: Provider) => accounts[p].state === 'in' && <button className="primary" disabled={a.busy} onClick={() => start(p)}>Start with {PROGRAM[p]}</button>;
  return <main className="welcome"><div><h1>Who should build your games?</h1><p className="lede">The orchestrator and agents run on your own Claude, ChatGPT or Gemini account. Set up one to start. You can add the others later and choose who does what in Settings.</p>
    <div className="accts"><section className="acct" aria-label="Claude"><h2>Claude</h2><p className="muted">By Anthropic. Uses the Claude Code on this PC and the plan it is signed in to, or an API key.</p>
        {form ? <KeyForm done={() => setForm(false)} /> : <ClaudeAction a={c} main />}{!form && go('claude')}
        {(form || c.mode === 'plan') && <button className="quiet" onClick={() => setForm(!form)}>{form ? 'Use my Claude Code instead' : 'Use an API key instead'}</button>}</section>
      <section className="acct" aria-label="Codex"><h2>Codex</h2><p className="muted">By OpenAI. Uses your ChatGPT plan. Downloaded from OpenAI when you choose it; takes about 500 MB on your drive.</p><AccountAction p="codex" a={accounts.codex} />{go('codex')}</section>
      <section className="acct" aria-label="Gemini"><h2>Gemini</h2><p className="muted">By Google. Uses your Google AI plan, or the small free amount without one. Downloaded from Google when you choose it; takes about 340 MB on your drive.</p><AccountAction p="gemini" a={accounts.gemini} />{go('gemini')}</section></div>
    <p className="muted small">Signing in happens in Claude Code, or on OpenAI's or Google's page. This app never sees your password.</p>{a.note}
    <button className="quiet" disabled={a.busy} onClick={() => start()}>Skip for now</button></div></main>;
}
type SettingsData = Settings & { max: number; /** What a Studio window of each game takes, measured on this PC. */ windows: { name: string; gb: number }[]; models: Record<Provider, Model[]> };
const JOBS: [Who, string, string][] = [['orchestrator', 'Orchestrator', 'Talks with you, plans and hands out the work'], ['scripter', 'Scripter', 'Writes the code'], ['modeler', 'Modeler', 'Makes the 3D models'], ['reviewer', 'Reviewer', 'Checks finished work and sends it back if something is wrong, before you see it']];
const EFFORT: Record<string, string> = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' };
/** Model and thinking time. Shared by the standard jobs and the owner's own agents. */
function ModelPick({ now, set, accounts, disabled, off, by, pc, onChange }: { now: Ai & { pc?: boolean }; /** The AI on this PC can be chosen too. */ pc?: boolean; set: SettingsData; accounts: Accounts; disabled: boolean; /** Only for a job that can be switched off. */ off?: boolean; by?: string; onChange: (a: (Ai & { pc?: boolean }) | null) => void }) {
  const model = set.models[now.provider].find((m) => m.id === now.model), efforts = model?.efforts ?? Object.keys(EFFORT);
  const pick = (v: string) => {
    if (v === 'off') return onChange(null); if (v === 'pc') return onChange({ ...now, pc: true });
    const [p, ...rest] = v.split(':'), provider = p as Provider, id = rest.join(':'), can = set.models[provider].find((m) => m.id === id)?.efforts ?? [];
    onChange({ provider, model: id, effort: can.includes(now.effort) ? now.effort : '', stay: now.stay, ...(pc !== undefined ? { pc: false } : {}) });
  };
  return <><label><span>Model</span><select aria-describedby={by} value={off ? 'off' : now.pc ? 'pc' : `${now.provider}:${now.model}`} disabled={disabled} onChange={(e) => pick(e.target.value)}>
      {off !== undefined && <option value="off">Off, straight to me</option>}
      {PROVIDERS.map((p) => <optgroup key={p} label={`${PROGRAM[p]}${accounts[p].state === 'in' ? '' : ' (not set up)'}`}>{set.models[p].map((m) => <option key={m.id} value={`${p}:${m.id}`} disabled={accounts[p].state !== 'in' && now.provider !== p}>{m.name}</option>)}
        {now.provider === p && !model && <option value={`${p}:${now.model}`}>{now.model}</option>}</optgroup>)}{pc !== undefined && <optgroup label={`On this PC${pc ? '' : ' (not turned on)'}`}><option value="pc" disabled={!pc && !now.pc}>AI on this PC</option></optgroup>}</select></label>
    {!now.pc && <label><span>Thinking</span><select aria-describedby={by} value={now.effort} disabled={disabled || off || !efforts.length} onChange={(e) => onChange({ ...now, effort: e.target.value })}>
      <option value="">Automatic</option>{efforts.map((e) => <option key={e} value={e}>{EFFORT[e] ?? e}</option>)}{now.effort && !efforts.includes(now.effort) && <option value={now.effort}>{EFFORT[now.effort] ?? now.effort}</option>}</select></label>}</>;
}
/** Only there when the app may switch accounts at all. */
function Stay({ now, set, disabled, onChange }: { now: Ai; set: SettingsData; disabled: boolean; onChange: (stay: boolean) => void }) {
  if (!set.switchOver) return null;
  return <label className="check stay"><input type="checkbox" checked={!!now.stay} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /> Never switch to another account. Wait until my {PLAN[now.provider]} usage is back</label>;
}
/** The owner's own agents: as many kinds as they like, each with its own model. */
function Crew({ set, accounts }: { set: SettingsData; accounts: Accounts }) {
  const [open, setOpen] = useState<string | null>(null), named = (k: Kind) => set.models[k.provider].find((m) => m.id === k.model)?.name ?? (k.model || PROGRAM[k.provider]);
  return <section id="crew"><h2>Your own agents</h2><p className="muted">Add as many as you like, such as a car modeler on a strong model and a prop modeler on a cheaper one. The orchestrator gives each piece of work to the one that fits, and can add agents when you ask. Other work goes to the Scripter and Modeler above.</p>
    {set.crew.map((k) => open === k.id ? <KindForm key={k.id} k={k} {...{ set, accounts }} done={() => setOpen(null)} /> : <div key={k.id} className="kind"><div><strong>{k.name}</strong>{k.about && <p className="muted">{k.about}</p>}<p className="small">{k.pc ? <>Writes code, AI on this PC, {set.local.count === 1 ? 'one at a time' : 'up to 2 at once'}</> : <>{k.role === 'modeler' ? 'Makes 3D models' : 'Writes code'}, {named(k)}, {k.effort ? `${(EFFORT[k.effort] ?? k.effort).toLowerCase()} thinking` : 'automatic thinking'}, {k.count === 1 ? 'one at a time' : `up to ${k.count} at once`}{k.stay && set.switchOver ? ', never switches to another account' : ''}</>}</p>
      {k.pc && !set.local.on && <p className="muted small">The AI on this PC is off, so the Scripter's account does its work. <a href="#agents">Turn it on</a></p>}
      {!k.pc && accounts[k.provider].state !== 'in' && accounts[k.provider].state !== 'checking' && <p className="error small">{PROGRAM[k.provider]} is not set up, so it cannot work.</p>}</div><button aria-label={`Edit ${k.name}`} onClick={() => setOpen(k.id)}>Edit</button></div>)}
    {open === '' ? <KindForm {...{ set, accounts }} done={() => setOpen(null)} /> : <div><button onClick={() => setOpen('')}>Add an agent</button></div>}</section>;
}
function KindForm({ k, set, accounts, done }: { k?: Kind; set: SettingsData; accounts: Accounts; done: () => void }) {
  const [v, setV] = useState<Omit<Kind, 'id'>>(k ?? { name: '', role: 'modeler', about: '', count: 1, ...set.ai.modeler }), [sure, setSure] = useState(false), a = useAct();
  return <form className="kind-form" aria-label={k ? `Edit ${k.name}` : 'New agent'} onSubmit={(e) => { e.preventDefault(); a.act(async () => { await api('/agents', { ...v, id: k?.id }); done(); }); }}>
    <div className="field"><label htmlFor="kn">Name</label><input id="kn" autoFocus value={v.name} maxLength={40} placeholder="Car Modeler" onChange={(e) => setV({ ...v, name: e.target.value })} /></div>
    <div className="field"><span className="lbl" id="kr">What it does</span><div className="seg" role="group" aria-labelledby="kr">{([['modeler', 'Makes 3D models'], ['scripter', 'Writes code'], ['player', 'Plays the game blind']] as const).map(([r, l]) => <button type="button" key={r} aria-pressed={(v.blind ? 'player' : v.role) === r} onClick={() => setV({ ...v, role: r === 'modeler' ? r : 'scripter', blind: r === 'player', ...(r === 'scripter' ? {} : { pc: false }) })}>{l}</button>)}</div>
      {v.blind && <p className="muted small">It plays as a made-up person in Studio, sees only the screen, and keeps a diary of what it likes, skips, buys and why. It never sees your files, rules, prices, chat or other tasks. Ask your orchestrator to send it in and say who should play. It takes many pictures, so it uses more of your plan.</p>}</div>
    <div className="field"><label htmlFor="ka">{v.blind ? 'A note for you and the orchestrator. The player does not see it.' : 'What is it for?'}</label><textarea id="ka" rows={2} maxLength={1000} value={v.about} placeholder={v.blind ? 'Finds out what new players think of the game.' : 'Cars and trucks. Doors open, the inside is modeled too.'} onChange={(e) => setV({ ...v, about: e.target.value })} /></div>
    <div className="kind-ai"><ModelPick now={v} pc={v.role === 'scripter' && !v.blind ? set.local.on : undefined} disabled={a.busy} {...{ set, accounts }} onChange={(x) => x && setV({ ...v, ...x })} />
      {!v.pc && <label><span>At once, up to</span><select value={v.count} onChange={(e) => setV({ ...v, count: Number(e.target.value) })}>{Array.from({ length: set.max }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select></label>}</div>
    {v.pc ? <p className="muted small">Uses nothing of your plan, and works whatever percentage you set. It is slower and makes more mistakes, so it fits small, clear tasks. What it gets stuck on goes to the Scripter's account.</p> : <Stay now={v} set={set} disabled={a.busy} onChange={(stay) => setV({ ...v, stay })} />}
    {!v.pc && v.count > set.maxAgents && <p className="muted small">Only {set.maxAgents} {set.maxAgents === 1 ? 'agent works' : 'agents work'} at the same time now. You can raise that at the top of this page.</p>}{a.note}
    <div className="row"><button className="primary" disabled={a.busy || !v.name.trim()}>{k ? 'Save' : 'Add agent'}</button><button type="button" onClick={done}>Cancel</button>{k && !sure && <button type="button" className="danger-quiet" onClick={() => setSure(true)}>Remove</button>}</div>
    {k && sure && <div className="row"><span>Remove {k.name}? Its remaining work goes to the {ROLE[k.role]}.</span><button type="button" className="danger" disabled={a.busy} onClick={() => a.act(async () => { await api('/agents/remove', { id: k.id }); done(); })}>Remove</button><button type="button" onClick={() => setSure(false)}>Keep</button></div>}</form>;
}
function Job({ who, name, about, set, accounts, busy, save }: { who: Who; name: string; about: string; set: SettingsData; accounts: Accounts; busy: boolean; save: (p: object) => void }) {
  const now = set.ai[who], off = who === 'reviewer' && !set.review, model = set.models[now.provider].find((m) => m.id === now.model);
  return <div className="job"><div><strong id={`j-${who}`}>{name}</strong><p className="muted">{about}</p></div>
    <ModelPick now={now} set={set} accounts={accounts} disabled={busy} off={who === 'reviewer' ? off : undefined} by={`j-${who}`} onChange={(x) => save(x ? { ...(who === 'reviewer' ? { review: true } : {}), ai: { [who]: x } } : { review: false })} />
    {!off && model?.about && <p className="muted small">{model.name}: {model.about[0].toLowerCase() + model.about.slice(1)}</p>}
    {!off && <Stay now={now} set={set} disabled={busy} onChange={(stay) => save({ ai: { [who]: { ...now, stay } } })} />}</div>;
}
interface StudioState { /** Approved models go in without a click. */ addModels: boolean; installed: boolean; problem: string; /** Games that saved something while a version was tried. */ testData: number[]; connected: { game: number; edited: string[]; models: number; waiting: string[]; maps: string[]; unneeded: string[]; ready: number; unsure: number; note: string }[]; /** Shapes that go to Roblox from a window in the background. */ uploading: { game: number; done: number; total: number; slow: boolean } | null; wrong: { game: number; why: string }[] }
/** Linked to a game its owner already had on Roblox, so that is the place to build in. The same rule as onlinePlace in server/roblox.ts. */
const builtOnline = (g: Game) => { const r = JSON.parse((g as { roblox?: string | null }).roblox ?? '{}'); return !!(r.universe && r.place && !r.made); };
type Tried = { saves: boolean; map: 'files' | 'copy' | 'none'; saved?: number; file: string; /** It is the place on Roblox. */ online?: true; /** Why that one, or its newest version, was not used. */ why?: string };
/** Which map a test has, when it is not the newest one. */
const whichMap = (t: Tried) => t.online ? t.why ? ` The newest version on Roblox could not be fetched: ${t.why}` : ' It is what you last saved on Roblox.' : t.why ? ` It is the file on this PC, because your place on Roblox could not be fetched: ${t.why}` : '';
/** Opens the place the owner builds in, or a separate copy of the approved game to test it with a save. */
function OpenGame({ id, place, noMap, children }: { children: ReactNode; id: number; place: ReturnType<typeof useAct>; noMap: () => void }) {
  const players = useLoad<{ name: string; about: string }[]>(() => api(`/games/${id}/test-players`), id), [as, setAs] = useState(''), [got, setGot] = useState<Tried | null>(null);
  useStream((k, v) => { if (k === 'open' || (k === 'change' && v.gameId === id)) players.reload(); });
  const who = players.data?.find((p) => `as ${p.name}` === as), test = as === 'own' || !!who;
  const open = () => place.act(async () => { setGot(null); if (test) setGot(await api(`/games/${id}/place`, { test: true, player: who?.name })); else await api(`/games/${id}/place`, {}).catch((e) => { if (/map of this game is not/.test(e.message)) noMap(); else throw e; }); });
  return <><button disabled={place.busy} onClick={open}>{place.busy ? 'Building…' : who ? `Test as ${who.name}` : test ? 'Test in Studio' : 'Open game in Studio'}</button>
    <div className="play-as"><label htmlFor="play-as">Play as</label><select id="play-as" value={test ? as : ''} onChange={(e) => { setAs(e.target.value); setGot(null); }}><option value="">No save</option><option value="own">My test save</option>{players.data?.map((p) => <option key={p.name} value={`as ${p.name}`}>{p.name}</option>)}{players.data?.length === 0 && <option disabled>No others yet: ask the orchestrator</option>}</select></div>
    {test && !got && <p>{who ? `${who.about.replace(/[.\s]+$/, '')}. ` : 'Goes on where your last test stopped. '}Opens a separate copy to test in. Nothing you build there is kept.</p>}
    {got && <p role="status">{got.map === 'copy' ? <>This is a copy of your place, saved {when(got.saved!)}.{whichMap(got)} Wait until Studio's Output says "Ready", then press Play.</> : got.map === 'none' && got.why ? <>This test has no map, because your place on Roblox could not be fetched: {got.why}</> : got.map === 'none' ? <>This test has no map. In your place in Studio, choose File, Download a Copy, save it as <span className="path">{got.file}</span>, and test again.</> : `Press Play in Studio. Nothing you build there is kept.${got.why ? ` This test is made from the game's files, because your place on Roblox could not be fetched: ${got.why}` : ''}`}{!got.saves && as !== '' && ' No datastores were found in the game\'s files, so the save may not show.'}</p>}{!test && children}</>;
}
/** Which of the approved models that wait for Studio the game does not need there. */
function Needed({ id, c, close }: { id: number; c: StudioState['connected'][number]; close: () => void }) {
  const box = useRef<HTMLDialogElement>(null), a = useAct(), [on, setOn] = useState<string[]>([]), all = c.waiting, picked = on.filter((n) => all.includes(n)); useEffect(() => { box.current?.showModal(); }, []);
  const say = (names: string[], needed: boolean) => a.act(async () => { await api(`/games/${id}/needed`, { names, needed }); setOn([]); });
  return <dialog ref={box} className="ask-box need-box" aria-labelledby="nd-h" onCancel={(e) => { e.preventDefault(); close(); }}><h2 id="nd-h">Models waiting for Studio</h2>
    {all.length > 0 ? <><p>Choose the ones the game does not need, such as source files or tries. They are no longer offered in Studio. Their files stay, and a changed version is offered again.</p>
        <div className="need-list">{all.length > 1 && <label className="check"><input type="checkbox" checked={picked.length === all.length} onChange={(e) => setOn(e.target.checked ? all : [])} /> <strong>All {all.length}</strong></label>}{all.map((n) => <label key={n} className="check"><input type="checkbox" checked={on.includes(n)} onChange={(e) => setOn(e.target.checked ? [...on, n] : on.filter((x) => x !== n))} /> {n}</label>)}</div></>
      : c.models > 0 ? <p>Studio still runs an older version of the Brick Foreman panel, which cannot say which models are waiting. Save your place, close Studio and open it again.</p> : <p>No models are waiting.</p>}
    {c.unneeded.length > 0 && <><h3>Not needed</h3><ul className="need-list">{c.unneeded.map((n) => <li key={n}>{n}<button disabled={a.busy} aria-label={`Offer ${n} again`} onClick={() => say([n], true)}>Offer again</button></li>)}</ul></>}{a.note}
    <div className="row">{all.length > 0 && <button className="primary" disabled={a.busy || !picked.length} onClick={() => say(picked, false)}>Not needed in the game</button>}<button onClick={close}>Close</button></div></dialog>;
}
/** Scripts the owner changed in Studio. They are only in that place until they come into the game's files. */
function StudioEdits({ id, ready }: { id: number; ready: number }) {
  const [open, setOpen] = useState(false), [said, setSaid] = useState(''); useEffect(() => { if (!said) return; const t = setTimeout(() => setSaid(''), 12_000); return () => clearTimeout(t); }, [said]);
  const [shut, x] = useClose(`edits-${id}-${ready}`);
  if (!ready && !open) return said ? <section className="signin" role="status"><p>{said}</p></section> : null;
  return <>{!!ready && !shut && <section className="signin" role="status" aria-label="Changed in Studio"><p>You changed {ready === 1 ? 'a script' : `${ready} scripts`} in Studio. Agents do not see that until you bring {ready === 1 ? 'it' : 'them'} in.</p><div className="row"><button className="primary" onClick={() => setOpen(true)}>Look at {ready === 1 ? 'it' : 'them'}</button>{x}</div></section>}
    {open && <EditsBox id={id} ready={ready} close={(t) => { setOpen(false); if (t) setSaid(t); }} />}</>;
}
function EditsBox({ id, ready, close }: { id: number; ready: number; close: (said?: string) => void }) {
  const box = useRef<HTMLDialogElement>(null), a = useAct(), l = useLoad<Offer[]>(() => api(`/games/${id}/studio-edits`), `${id}/${ready}`), [off, setOff] = useState<string[]>([]), [on, setOn] = useState<string[]>([]), [left, setLeft] = useState<{ name: string; why: string }[]>([]);
  useEffect(() => { box.current?.showModal(); }, []); useStream((k) => { if (k === 'studio') l.reload(); });
  // What is certain is ticked already; where something could be lost, the owner ticks it.
  const list = l.data ?? [], picked = list.filter((o) => o.how !== 'cannot' && (o.how === 'choose' ? on.includes(o.id) : !off.includes(o.id))), short = (n: string) => n.split('.').pop();
  const flip = (o: Offer) => o.how === 'choose' ? setOn(on.includes(o.id) ? on.filter((x) => x !== o.id) : [...on, o.id]) : setOff(off.includes(o.id) ? off.filter((x) => x !== o.id) : [...off, o.id]);
  const bring = () => a.act(async () => { const r = await api<{ files: string[]; left: { name: string; why: string }[] }>(`/games/${id}/studio-edits`, { seen: Object.fromEntries(picked.map((o) => [o.id, o.seen])) }); if (r.left.length) { setLeft(r.left); await l.reload(); } else close(r.files.length === 1 ? '1 script from Studio is in the game now.' : `${r.files.length} scripts from Studio are in the game now.`); });
  return <dialog ref={box} className="ask-box edits-box" aria-labelledby="ed-h" onCancel={(e) => { e.preventDefault(); close(); }}><h2 id="ed-h">Different in Studio</h2>
    {l.error ? <p className="error">{l.error}</p> : !l.data ? <p className="muted" role="status">Comparing with the app’s version…</p> : !list.length ? <p>The app has all of it already.</p> : <><p>Choose what goes into the game’s files. Agents that start after that work with your version.</p>
      <ul>{list.map((o) => <li key={o.id}>{o.how === 'cannot' ? <p><strong>{short(o.name)}</strong></p> : <label className="check"><input type="checkbox" checked={picked.includes(o)} onChange={() => flip(o)} /> <strong>{short(o.name)}</strong> <span className="muted small">{o.file}</span></label>}
        {o.why && <p className={o.how === 'merge' ? 'small' : 'small warn'}>{o.why}</p>}{o.diff && <details><summary>What changes in the app</summary><Diff text={o.diff} /></details>}</li>)}</ul></>}
    {left.map((x) => <p key={x.name} className="error">{short(x.name)}: {x.why}</p>)}{a.note}
    <div className="row">{!!list.length && <button className="primary" disabled={a.busy || !picked.length} onClick={bring}>{a.busy ? 'Bringing in…' : `Bring in ${picked.length}`}</button>}<button onClick={() => close()}>Close</button></div>
    {!!list.length && <p className="muted small">To drop your changes instead, click “Replace with the app’s version” in the Brick Foreman panel in Studio.</p>}</dialog>;
}
/** Under "Open game in Studio": is this game open there, and does it need anything from you? */
function StudioLine({ id, s, there, online }: { id: number; s?: StudioState | null; there: boolean; online: () => void }) {
  const c = s?.connected.find((x) => x.game === id), [choose, setChoose] = useState(false), [compare, setCompare] = useState(false), up = s?.uploading?.game === id ? s.uploading : null, wrong = s?.wrong.find((x) => x.game === id)?.why;
  const ahead = up ? <p role="status">Uploading approved models in the background: {up.done} of {up.total}.{up.slow && ' Roblox asked to slow down, so it waits a moment.'} They go into your place the next time you open it.</p> : wrong && !c ? <p>Approved models could not be uploaded in the background: {wrong} They are uploaded when you open your place.</p> : null;
  if (there && !c) return <><p>Opens your online place from Roblox.{s?.installed && ' Work you approve goes into it once it is connected.'}</p>{ahead}<p><button className="link" onClick={online}>{s?.installed ? 'How to connect it' : 'Put approved work into it by itself'}</button></p></>;
  if (!s?.installed) return <><p>Everything you have approved so far, as a place file.</p><p><a href="#settings/studio">Keep Studio up to date by itself</a></p><p><button className="link" onClick={online}>Connect an online place instead</button></p></>;
  if (!c) return <><p>Opens this game's place. Work you approve goes into it by itself.</p>{ahead}<p><button className="link" onClick={online}>Connect an online place instead</button></p></>;
  return <><p className="status"><span className="dot approved" />Studio is connected</p>
    {c.note && <p>{c.note}</p>}
    {c.models > 0 && <p>{c.models === 1 ? '1 model is' : `${c.models} models are`} ready. {s.addModels ? 'They go in by themselves, one after another, while your place is open in Studio; if one stays here, look at the Brick Foreman panel in Studio.' : <>Click Add in the Brick Foreman panel in Studio, or <a href="#settings/studio">have them added by themselves</a>.</>}</p>}
    {c.maps.length > 0 && <p>{c.maps.length === 1 ? 'A map change is' : `${c.maps.length} map changes are`} approved. Click "{c.maps.length === 1 ? 'Put it in' : 'Add all'}" in the Brick Foreman panel in Studio.</p>}
    {(c.models > 0 || c.unneeded.length > 0) && <p><button className="link" onClick={() => setChoose(true)}>{c.models > 0 ? 'Not needed in the game?' : `${c.unneeded.length} model${c.unneeded.length === 1 ? '' : 's'} not needed`}</button></p>}{choose && <Needed id={id} c={c} close={() => setChoose(false)} />}
    {c.edited.length > 0 && <p>{c.edited.length === 1 ? '1 script is' : `${c.edited.length} scripts are`} different in Studio: {c.edited.slice(0, 6).map((e) => e.split('.').pop()).join(', ')}{c.edited.length > 6 && ` and ${c.edited.length - 6} more`}{c.ready + c.unsure > 0 && <> <button className="link" onClick={() => setCompare(true)}>Compare</button></>}</p>}{compare && <EditsBox id={id} ready={c.ready + c.unsure} close={() => setCompare(false)} />}</>;
}
/** For a game this app put on Roblox: from now on the owner builds in its place there, not in the file on this PC. */
function GoOnline({ id, done }: { id: number; done?: () => unknown }) {
  const [sure, setSure] = useState(false), a = useAct();
  return !sure ? <button onClick={() => setSure(true)}>Build in the online place from now on</button> : <div className="stack"><p>"Open game in Studio" then opens the place on Roblox. <strong>What you changed in the file on this PC since you last published is not in it</strong>, so publish that first. The file stays where it is, and you can switch back. An update you planned is canceled.</p>
    <div className="row"><button className="primary" disabled={a.busy} onClick={() => a.act(async () => { await api(`/games/${id}/roblox/online`, { on: true }); setSure(false); await done?.(); })}>Use the online place</button><button onClick={() => setSure(false)}>Not now</button></div>{a.note}</div>;
}
/** How to use the place the owner already builds in, instead of a file in the game's folder. */
function OnlinePlace({ game, s, close }: { game: Game; s?: StudioState | null; close: () => void }) {
  const box = useRef<HTMLDialogElement>(null), a = useAct(); useEffect(() => { box.current?.showModal(); }, []);
  const on = s?.connected.some((c) => c.game === game.id), there = builtOnline(game), made = !there && !!JSON.parse((game as { roblox?: string | null }).roblox ?? '{}').universe, [link, setLink] = useState(''), file = game.path.split(/[\\/]/).pop();
  return <dialog ref={box} className="ask-box online-box" aria-labelledby="op-h" onCancel={(e) => { e.preventDefault(); close(); }}><h2 id="op-h">Connect your online place</h2>
    {on ? <p role="status"><span className="dot approved" /> A place is connected to {game.name}. Work you approve goes into it by itself. Open it in Studio as usual, and publish it from there.</p> : <>
      <p>{game.imported ? 'The map is not in this game\'s files. ' : ''}Use the place you already build in: work you approve goes straight into it, and what is in it stays.</p>
      <ol>{!s?.installed && <li>Turn on syncing. <button disabled={a.busy} onClick={() => a.act(() => api('/studio/install', {}))}>Turn on</button></li>}
        <li>{there ? <>Open your online place. <button disabled={a.busy} onClick={() => a.act(() => api(`/games/${game.id}/place`, {}))}>Open in Studio</button></> : made ? <>This game was put on Roblox from this app, so the file on this PC is the one you build in.<GoOnline id={game.id} /></> : <>Paste the game's link from roblox.com, so "Open game in Studio" opens that place. <form className="pick" onSubmit={(e) => { e.preventDefault(); a.act(async () => { await api(`/games/${game.id}/roblox/link`, { link }); setLink(''); }); }}><input aria-label="The game's link on roblox.com" value={link} placeholder="https://www.roblox.com/games/…" onChange={(e) => setLink(e.target.value)} /><button disabled={a.busy || !link.trim()}>Connect</button></form></>} If Studio was open before syncing was turned on, restart it.</li>
        <li>If you use Roblox's Script Sync in that place, stop it and choose to keep the files. The two would write the same scripts.</li>
        <li>In the Plugins tab, click <strong>Brick Foreman</strong>, then <strong>Choose a game</strong>, then <strong>Connect to {game.name}</strong>.</li></ol>{a.note}
      <p className="muted small" role="status">This changes by itself once the place is connected.</p>
      {!there && <details><summary>Use a separate copy of the place instead</summary><p>In Studio, choose <strong>File</strong>, <strong>Download a Copy</strong>, and save it as <strong>{file}.rbxl</strong> in <span className="path">{game.path}</span>. "Open game in Studio" and publishing from this app then use that copy, so changes you make in the online place after that are not in it.</p></details>}</>}
    <div className="row"><button autoFocus className={on ? 'primary' : ''} onClick={close}>{on ? 'Done' : 'Close'}</button></div></dialog>;
}
function StudioSection({ s, set }: { s?: StudioState | null; set: SettingsData }) {
  const a = useAct(); if (!s) return null;
  return <><section><h2>Your open place</h2><p className="muted">A small Studio plugin puts the work you approve into your open place by itself. It leaves scripts you changed in Studio alone, and does nothing in places that are not connected to a game here.</p>
    <div className="set-row"><div><strong>Syncing</strong><p className="muted">{s.problem || (s.installed ? s.connected.length ? 'On, and a place is connected' : 'On. Open a game with "Open game in Studio", or connect an online place with the link below that button.' : 'Off. Turning it on adds the plugin to Studio.')}</p></div>
      <div>{s.installed ? <button disabled={a.busy} onClick={() => a.act(() => api('/studio/remove', {}))}>Turn off</button> : <button className="primary" disabled={a.busy} onClick={() => a.act(() => api('/studio/install', {}))}>Turn on</button>}</div></div>
    {s.installed && !s.connected.length && <p className="muted small">The first time, restart Studio if it was already open. Studio then asks to let the plugin connect to localhost and change scripts. Allow both.</p>}
    <div className="set-row"><div><strong>Add approved models by themselves</strong><p className="muted">{set.addModels ? 'On. A model you approve goes into your connected place like scripts do. Its meshes and pictures are uploaded to the Roblox account or group the game belongs to, also while your place is closed: the app opens a small Studio window behind the others for that and closes it again. The model itself goes in the next time your place is open, and then you save. One that would replace something you made yourself still waits for your click.' : 'Off. You click Add in the Brick Foreman panel in Studio for each batch. Adding uploads the meshes and pictures to the Roblox account or group the game belongs to. Turn this on to have that happen after each approval, starting with the models waiting now.'}</p></div>
      <div><button className={set.addModels ? '' : 'primary'} disabled={a.busy} onClick={() => a.act(() => api('/settings', { addModels: !set.addModels }))}>{set.addModels ? 'Turn off' : 'Turn on'}</button></div></div>{a.note}</section>
    <section><h2>What agents may do</h2>
    <div className="set-row"><div><strong>Agents test in Studio</strong><p className="muted">{set.studio ? `On. Agents that write code play their version in a Studio window of their own, several at the same time. The app measures how much memory the windows take, and agents wait for each other when that runs short. ${set.windows.length ? `A window takes about ${set.windows.map((w) => `${w.gb} GB for ${w.name}`).join(', ')}.` : 'It counts on 3 GB for each until it has measured.'} The Reviewer only reads the code.` : 'Off. Agents hand in code without having played it.'}</p></div>
      <div><button className={set.studio ? '' : 'primary'} disabled={a.busy} onClick={() => a.act(() => api('/settings', { studio: !set.studio }))}>{set.studio ? 'Turn off' : 'Turn on'}</button></div></div>
    {set.studio && <div className="set-row"><div><strong id="mw">Studio windows at the same time</strong><p className="muted">{set.maxStudios ? `Agents that need another window wait for a free one. A test with several players waits until there is room for all of it: the agent's own, one for the server and one for each player, so 4 for two players${set.maxStudios < 4 ? ', so those are not possible with this number' : ''}. Your own windows do not count.` : 'As many as fit in the free memory of this PC, up to one for each agent.'}</p></div>
      <div><select aria-labelledby="mw" value={set.maxStudios} disabled={a.busy} onChange={(e) => { const maxStudios = Number(e.target.value); a.act(() => api('/settings', { maxStudios })); }}><option value={0}>As many as fit</option>{Array.from({ length: set.max }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}</select></div></div>}
    {set.studio && <p className="muted small">Windows open and close by themselves while they test, and stay behind your other windows. Click one in the taskbar to look at it. It needs "Enable Studio as MCP server", which is in Studio under Assistant, ..., Manage MCP Servers. That setting also lets other AI programs on this PC use Studio.</p>}
    <div className="set-row"><div><strong>Free models and sounds from the Creator Store</strong><p className="muted">{!set.studio ? 'Needs "Agents test in Studio".' : set.store ? 'On. Agents that write code may take free models and sounds for small things. Scripts in a found model are always taken out, and Review says what was taken and whose it is.' : 'Off. Everything in your game is made by your agents or by you.'}</p></div>
      <div><button className={set.store || !set.studio ? '' : 'primary'} disabled={a.busy || !set.studio} onClick={() => a.act(() => api('/settings', { store: !set.store }))}>{set.store ? 'Turn off' : 'Turn on'}</button></div></div>{a.note}</section></>;
}
const MAKERS: { id: Modeling; name: string; about: string; get: string; site: string }[] = [
  { id: 'vertex-forge', name: 'Vertex Forge', about: 'Made for AI modeling, with its own tools for car bodies. It starts by itself, without a window, when a modeler needs it. Beta 7 and older have to be open.', get: 'From its GitHub page, about 205 MB. It is a beta.', site: 'https://github.com/16austin16/Vertex-Forge/releases' },
  { id: 'blender', name: 'Blender', about: 'The best-known 3D program. Each modeler gets a hidden one of its own, so it does not have to be open and your own files stay out of it.', get: 'Version 4.5 from blender.org, about 400 MB. You do not need an add-on.', site: 'https://www.blender.org/download/' },
];
/** Which program the Modeler and the Reviewer work in, and getting the ones that are missing. */
function ModelingSection({ set }: { set: SettingsData }) {
  const a = useAct(), p = useLoad<Record<Modeling, ProgramInfo>>(() => api('/programs'), 'programs'); useStream((k) => { if (k === 'programs' || k === 'open') p.reload(); });
  const choose = (which: Modeling) => a.act(async () => { const folder = await window.desktop!.pickFolder(p.data?.[which].folder ?? '', 'program'); if (folder) { await api('/programs/folder', { which, folder }); await p.reload(); } });
  return <section id="modeling"><h2 id="mk">3D modeling program</h2><p className="muted">What your modelers build in, and what the Reviewer looks at models with. Changes apply the next time one starts working.</p>
    <div className="makers" role="radiogroup" aria-labelledby="mk">{MAKERS.map((m) => { const i = p.data?.[m.id], on = set.modeling === m.id, busy = i?.state === 'downloading' || i?.state === 'unpacking';
      return <div key={m.id} className={`maker ${on ? 'on' : ''}`}><label><input type="radio" name="maker" checked={on} disabled={a.busy} onChange={() => a.act(() => api('/settings', { modeling: m.id }))} /><strong>{m.name}</strong></label>
        <p className="muted small">{m.about}</p>
        {!i ? <p className="muted small">Looking for it…</p> : i.state === 'ready' ? <p className="small" title={i.folder}><span className="ok">Installed{i.version && `, version ${i.version}`}</span></p>
          : busy ? <div role="status" className="small"><p>{i.state === 'unpacking' ? 'Unpacking…' : `Downloading${i.percent !== null ? `, ${i.percent}%` : ''}…`}</p><progress max={100} value={i.state === 'unpacking' ? undefined : i.percent ?? undefined} aria-label={`${m.name} download`} /></div>
          : <p className="small"><span className={on ? 'error' : 'muted'}>Not found on this PC.</span> <span className="muted">{m.get}</span></p>}
        {m.id === 'vertex-forge' && i?.state === 'ready' && <ForgeVersion />}
        {i?.error && <p className="error small" role="alert">{i.error} You can also get it from <a href={m.site} target="_blank" rel="noreferrer">its website</a> and choose its folder.</p>}
        {i && !busy && <div className="row">{i.state === 'missing' && <button className={on ? 'primary' : ''} disabled={a.busy} onClick={() => a.act(() => api('/programs/install', { which: m.id }))}>Download</button>}{i.opens && <button disabled={a.busy} onClick={() => a.act(() => api('/programs/open', { which: m.id }))}>Open</button>}{window.desktop && <button className="quiet" disabled={a.busy} onClick={() => choose(m.id)}>{i.state === 'ready' ? 'Use another folder…' : 'I have it, choose its folder…'}</button>}</div>}</div>; })}</div>{a.note}{p.error && <p className="error">{p.error}</p>}</section>;
}
const SETS = [['agents', 'Agents'], ['accounts', 'Accounts'], ['studio', 'Roblox Studio'], ['modeling', '3D modeling'], ['phone', 'Phone'], ['friends', 'Friends'], ['backups', 'Backups'], ['about', 'About']] as const;
/** All categories stay on the page, only hidden, so that a half filled in form is still there after a look at another one. */
function SettingsPage({ page, item, friends, set, accounts, studio, tour }: { item: string | null; /** Not for everybody yet. */ friends: { games: Game[]; wants: number; visit: (v: Visit) => void } | null; /** Shows the tour of the pages again. */ tour: () => void; page: string | null; set: SettingsData; accounts: Accounts; studio?: StudioState | null }) {
  const a = useAct(), save = (p: object) => a.act(() => api('/settings', p)), at = SETS.find(([x]) => x === page)?.[0] ?? 'agents', box = useRef<HTMLDivElement>(null); useEffect(() => { box.current?.scrollTo(0, 0); }, [at]);
  return <div className="scroll" ref={box}><div className="settings"><header><h1>Settings</h1><nav className="tabs" aria-label="Settings pages">{SETS.filter(([x]) => (x !== 'phone' || accounts.share.user?.phone) && (x !== 'friends' || friends)).map(([x, l]) => <a key={x} href={`#settings/${x}`} aria-current={x === at ? 'page' : undefined}>{l}{x === 'friends' && !!friends?.wants && <b className="badge ask">{friends.wants}</b>}</a>)}</nav></header>{a.note}
    <div className="set-page" hidden={at !== 'agents'}>
      <section><h2 id="n">Agents at the same time</h2><p className="muted">You can have more agents than this. The others wait their turn. A higher number finishes sooner, uses up your plan faster and needs a stronger PC.</p>
        <select className="how-many" aria-labelledby="n" value={set.maxAgents} disabled={a.busy} onChange={(e) => save({ maxAgents: Number(e.target.value) })}>{Array.from({ length: set.max }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}</select></section>
      <section><h2>Who does what</h2><p className="muted">Stronger models and more thinking give better work and use up your plan faster. Changes apply the next time that agent starts working.</p>{JOBS.map(([who, name, about]) => <Job key={who} {...{ who, name, about, set, accounts, save }} busy={a.busy} />)}</section>
      <Crew set={set} accounts={accounts} /><LocalBox set={set} />
      <section><h2>How they report</h2><div className="set-row"><div><strong>Brief summaries</strong><p className="muted">{set.brief ? 'On. Agents that write code tell you in a few short sentences what you get. Anything longer is folded under More detail.' : 'Off. Agents that write code explain their work at length.'}</p></div><div><button className={set.brief ? '' : 'primary'} disabled={a.busy} onClick={() => save({ brief: !set.brief })}>{set.brief ? 'Turn off' : 'Turn on'}</button></div></div></section></div>
    <div className="set-page" hidden={at !== 'accounts'}>
      <section><h2>Who runs your agents</h2><ClaudeAccount a={accounts.claude} /><div className="set-row"><div><strong>Codex</strong><p className="muted">{accounts.codex.state === 'missing' ? 'Uses your ChatGPT plan. Not downloaded yet, takes about 500 MB.' : 'Uses your ChatGPT plan'}</p></div><AccountAction p="codex" a={accounts.codex} /></div>
        <div className="set-row"><div><strong>Gemini</strong><p className="muted">{accounts.gemini.state === 'missing' ? 'Uses your Google AI plan, or the small free amount without one. Not downloaded yet, takes about 340 MB.' : 'Uses your Google AI plan, or the small free amount without one.'} Google may use what you send to improve its products. <a href="https://antigravity.google/docs/faq" target="_blank" rel="noreferrer">Google on turning that off</a></p></div><AccountAction p="gemini" a={accounts.gemini} /></div></section>
      <section><h2>When your usage runs out</h2><div className="set-row"><div><strong>Go on with another account</strong><p className="muted">{set.switchOver ? `On. When a plan is used up, another one you are signed in to takes over the unfinished work and hands it back when your usage resets. Claude comes first, then ChatGPT, then Gemini. On the Agents page you can choose agents that never switch.${PROVIDERS.filter((p) => accounts[p].state === 'in').length > 1 ? '' : ' It needs two accounts that are signed in.'} API credits go first, when you have turned them on below.` : 'Off. When a plan is used up, the work waits until it is back.'}</p></div><div><button className={set.switchOver ? '' : 'primary'} disabled={a.busy} onClick={() => save({ switchOver: !set.switchOver })}>{set.switchOver ? 'Turn off' : 'Turn on'}</button></div></div></section>
      <CreditSettings a={accounts.claude} />
      <section><h2>Stop before your usage runs out</h2><p className="muted">Keeps a part of your plan for yourself. When any of its limits reaches this percentage, agents stop where they are and go on by themselves after it resets{set.switchOver ? ', or another account of yours takes over' : ''}. It is checked every two minutes, so it can end up a little higher.</p>
        {PROVIDERS.map((p) => { const name = PLAN[p], off = p === 'claude' ? accounts.claude.state === 'in' && accounts.claude.payPerUse : accounts[p].state !== 'in'; return <div key={p} className="set-row"><div><strong id={`st-${p}`}>{name}</strong><p className="muted">{off ? p === 'claude' ? 'Runs on an API key, which has no plan limit.' : `Counts once ${PROGRAM[p]} is signed in.` : set.stopAt[p] ? `Stops at ${set.stopAt[p]}% used.` : 'Uses all of it.'}</p></div><div><select aria-labelledby={`st-${p}`} value={set.stopAt[p]} disabled={a.busy} onChange={(e) => save({ stopAt: { [p]: Number(e.target.value) } })}><option value={0}>Use all of it</option>{[95, 90, 85, 80, 75, 70, 60, 50, 40, 30, 20, 10].map((n) => <option key={n} value={n}>Stop at {n}%</option>)}</select></div></div>; })}</section>
      <ShareSettings set={set} accounts={accounts} save={save} busy={a.busy} />
      <section><h2>AI pictures</h2><div className="set-row"><div><strong>Let agents make pictures with GPT</strong><p className="muted">{set.paint ? `On. The orchestrator and agents can make painted or photo-like pictures, such as icons and thumbnails.${accounts.codex.state === 'in' ? '' : ' Codex has to be signed in for this.'} Each picture uses up your ChatGPT plan several times faster than other work.` : 'Off. They only draw simple pictures themselves, which costs nothing extra.'}</p></div><div><button className={set.paint ? '' : 'primary'} disabled={a.busy} onClick={() => save({ paint: !set.paint })}>{set.paint ? 'Turn off' : 'Turn on'}</button></div></div>
        {set.paint && <div className="set-row"><div><strong id="pk">Keep ChatGPT usage for pictures</strong><p className="muted">{set.paintKeep ? `Agents stop using ChatGPT at ${Math.max(1, (set.stopAt.codex || 100) - set.paintKeep)}% used${set.switchOver ? ', and another account of yours takes over' : ''}. Pictures can still be made ${set.stopAt.codex ? `until ${set.stopAt.codex}%, where you stop everything` : 'until the plan is used up'}.` : 'Agents may use all of it, so nothing may be left when you want a picture.'}{accounts.codex.state === 'in' ? '' : ' Counts once Codex is signed in.'}</p></div><div><select aria-labelledby="pk" value={set.paintKeep} disabled={a.busy} onChange={(e) => save({ paintKeep: Number(e.target.value) })}><option value={0}>Keep nothing</option>{[10, 20, 30, 40, 50, 60, 70, 80, 90].map((n) => <option key={n} value={n}>Keep {n}%</option>)}</select></div></div>}</section>
      {accounts.share.ready && <section><h2>Sharing with others</h2><ShareAccount a={accounts.share} /></section>}
      <section><h2>Roblox</h2><p className="muted">Your Roblox API key is on the <a href="#roblox">Roblox page</a>.</p></section></div>
    <div className="set-page" hidden={at !== 'studio'}><StudioSection s={studio} set={set} /></div>
    <div className="set-page" hidden={at !== 'modeling'}><ModelingSection set={set} /></div>
    {accounts.share.user?.phone && <div className="set-page" hidden={at !== 'phone'}><PhoneSection /></div>}
    {friends && <div className="set-page" hidden={at !== 'friends'}><FriendsSection id={Number(item) || null} on={at === 'friends'} games={friends.games} Find={FindFriend} visit={friends.visit} /></div>}
    <div className="set-page" hidden={at !== 'backups'}><BackupsSection /></div>
    <div className="set-page" hidden={at !== 'about'}><AboutSection tour={tour} /></div>
  </div></div>;
}

// ------------------------------------------------------------------ the game on Roblox
/** Stands in for the picture of a game that is not on Roblox yet. */
const NoIcon = () => <svg className="game-icon" viewBox="0 0 48 48" aria-hidden="true"><rect width="48" height="48" fill="#6b727c" /><path fill="#fff" fillRule="evenodd" d="M15.3 9.5 38.5 15.7 32.7 38.5 9.5 32.3ZM21.9 19.6 19.6 26.1 26.1 28.4 28.4 21.9Z" /></svg>;
/** Asks before a game leaves the app. */
function RemoveGame({ game, working, close, done }: { game: Game; working: number; close: () => void; done: () => void }) {
  const a = useAct(), box = useRef<HTMLDialogElement>(null); useEffect(() => { box.current?.showModal(); }, []);
  return <dialog ref={box} className="ask-box" aria-labelledby="rm-h" onCancel={(e) => { e.preventDefault(); if (!a.busy) close(); }}><h2 id="rm-h">Remove {game.name} from the app?</h2>
    <p>Nothing is deleted. Its files stay in <span className="path">{game.path}</span>, and you can put it back later with its chat and tasks, under New game.</p>
    {working > 0 && <p>{working === 1 ? 'The agent working on it is' : `The ${working} agents working on it are`} stopped first.</p>}{a.note}
    <div className="row"><button autoFocus disabled={a.busy} onClick={close}>Keep it</button><button className="danger" disabled={a.busy} onClick={() => a.act(async () => { await api(`/games/${game.id}/remove`, {}); done(); })}>{a.busy ? 'Removing…' : 'Remove from the app'}</button></div></dialog>;
}
function PutBack({ onDone }: { onDone: (g: Game) => void }) {
  const l = useLoad<{ id: number; name: string; path: string; removed: number }[]>(() => api('/removed'), 'removed'), a = useAct(); useStream((k) => { if (k === 'change' || k === 'open') l.reload(); });
  return l.data?.length ? <section className="put-back"><h2>Removed from the app</h2><ul>{l.data.map((g) => <li key={g.id}><div><strong>{g.name}</strong><p className="muted small path">{g.path}</p></div><button disabled={a.busy} aria-label={`Put ${g.name} back`} onClick={() => a.act(async () => onDone(await api<Game>(`/removed/${g.id}/back`, {})))}>Put back</button></li>)}</ul>{a.note}</section> : null;
}
function GamePick({ games, id, pick, remove, theirs, visit, look }: { /** The games friends show. */ theirs: FriendGames[]; visit: Visit | null; look: (v: Visit) => void; games: Game[]; id: number | null; pick: (id: number) => void; remove: () => void }) {
  const [open, setOpen] = useState(false), box = useRef<HTMLDivElement>(null), icons = useLoad<Record<number, string>>(() => api('/game-icons'), 'icons'), now = games.find((g) => g.id === id);
  useStream((k) => { if (k === 'roblox' || k === 'open') icons.reload(); });
  useEffect(() => { if (!open) return; const off = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); }; addEventListener('pointerdown', off); box.current?.querySelector<HTMLElement>('[aria-selected=true]')?.focus(); return () => removeEventListener('pointerdown', off); }, [open]);
  const icon = (g?: Game) => g && icons.data?.[g.id] ? <img className="game-icon" src={icons.data[g.id]} alt="" referrerPolicy="no-referrer" /> : <NoIcon />;
  const close = () => { setOpen(false); box.current?.querySelector('button')?.focus(); };
  const keys = (e: KeyboardEvent) => { if (!open) return; if (e.key === 'Escape') return close(); const d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0; if (!d) return; e.preventDefault(); const l = [...box.current!.querySelectorAll<HTMLElement>('[role=option]')]; l[(l.indexOf(document.activeElement as HTMLElement) + d + l.length) % l.length]?.focus(); };
  return <div className="pick-game" ref={box} onKeyDown={keys} onBlur={(e) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false); }}><button id="game" className="pick-now" aria-haspopup="listbox" aria-expanded={open} aria-labelledby="game-l game" onClick={() => setOpen(!open)}>{visit ? <NoIcon /> : icon(now)}<span>{visit?.gameName ?? now?.name}</span><svg className="chev" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg></button>
    {open && <div className="pick-list"><div role="listbox" aria-labelledby="game-l">{games.map((g) => <button key={g.id} role="option" aria-selected={g.id === id} onClick={() => { pick(g.id); close(); }}>{icon(g)}<span>{g.name}</span></button>)}{theirs.filter((f) => f.games.length).map((f) => <Fragment key={f.friend}><p className="pick-of"><span className={`dot ${f.here ? 'approved' : ''}`} />{f.name}{!f.here && ', away'}</p>{f.games.map((g) => <button key={g.id} role="option" aria-selected={visit?.friend === f.friend && visit.game === g.id} onClick={() => { close(); look({ friend: f.friend, name: f.name, game: g.id, gameName: g.name, place: g.place ?? null }); }}><NoIcon /><span>{g.name}{g.working + g.ready > 0 && <small>{[g.working && `${g.working} working`, g.ready && `${g.ready} ready for review`].filter(Boolean).join(', ')}</small>}</span></button>)}</Fragment>)}</div>{now && <button className="pick-remove" onClick={() => { close(); remove(); }}><span>Remove {now.name}…</span></button>}</div>}</div>;
}
function RobloxKeyBox({ p }: { p: RobloxPage }) {
  const [key, setKey] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false), [change, setChange] = useState(false), k = p.key;
  if (!window.desktop) return <p className="muted small">A Roblox API key can only be saved in the desktop app.</p>;
  const save = async () => { setBusy(true); setError(''); const e = await window.desktop!.saveKey(key, 'roblox').catch(() => 'The key could not be saved.'); setBusy(false); setKey(''); if (e) setError(e); else setChange(false); };
  if (k.state !== 'none' && !change) return <div className="rkey"><p>{k.state === 'ok' ? <span className="ok">Roblox key works{k.name && `: ${k.name}`}</span> : k.state === 'bad' ? <span className="error">Roblox does not accept the saved key any more.</span> : 'The app could not check the saved key with Roblox.'}</p>
    {k.missing.length > 0 && <><p className="muted small">It does not seem to have these permissions, so those parts will not work:</p><ul className="small">{k.missing.map((m) => <li key={m}>{m}</li>)}</ul><p className="muted small">Add what you need to <KeyLink>your key in the Creator Hub</KeyLink> and save it there. The key stays the same, so you do not have to change it here.</p></>}
    <div className="row"><button onClick={() => setChange(true)}>Change key</button><button onClick={() => void window.desktop!.removeKey('roblox')}>Remove key</button></div></div>;
  return <form className="key-form" onSubmit={(e) => { e.preventDefault(); void save(); }}><label htmlFor="rk"><strong>Roblox API key</strong></label><div className="row"><input id="rk" type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} /><button className="primary" disabled={busy || !key.trim()}>{busy ? 'Checking…' : 'Save key'}</button>{change && <button type="button" onClick={() => setChange(false)}>Cancel</button>}</div>
    {error && <p className="error" role="alert">{error}</p>}<p className="muted small">The key lets this app publish for you, with no password. Windows locks it on this PC, and it is only sent to Roblox.</p>
    <details><summary>How to make one</summary><ol><li>Open <KeyLink>API Keys in the Creator Hub</KeyLink> and press Create API Key. Make it under your own account, not a group.</li><li>Under Access Permissions add these, for all your experiences: universe (write), universe-places (write), universe.place (write), and assets (read and write). To publish for groups, also add group (read), which only lets the app see what your role in each group may do, and include those groups under assets. To see and make what players buy, add developer-product (read and write) and game-pass (read and write). To let the orchestrator look at things your game saved, such as notes from an admin menu, add universe-datastores and tick only read under universe-datastores.objects. If it should also change them, which you agree to each time, tick update there too. For your players’ feedback on the Admin page, tick list as well. For the controls there, which reach all running servers, add messaging-service (publish). If you build a game in its place on Roblox and want to publish it from here, add legacy-asset (manage), which lets the app fetch what you saved. Roblox may word them a little differently. After you save the key, this page says if one is missing.</li><li>Save, copy the key, and paste it here.</li></ol></details></form>;
}
/** Whose game it will be: yours, or one of the groups Roblox says you can publish for. */
function OwnerPick({ p, choose, busy }: { p: RobloxPage; choose: (group: number | null) => void; busy: boolean }) {
  const [again, setAgain] = useState(0), o = useLoad<Owners>(() => api(`/roblox-owners${again ? '?fresh=1' : ''}`), `${p.key.name} ${p.key.missing.length} ${again}`), l = o.data?.groups ?? [], open = l.filter((g) => g.can !== 'no'), closed = l.filter((g) => g.can === 'no'), now = l.find((g) => g.id === p.group?.id);
  const row = (id: number | null, name: string, note: string, icon?: string | null) => <label key={id ?? 0} className="owner"><input type="radio" name="owner" checked={(p.group?.id ?? null) === id} disabled={busy} onChange={() => choose(id)} />{icon ? <img src={icon} alt="" referrerPolicy="no-referrer" /> : <span className="noicon" aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>}<span><strong>{name}</strong>{note && <small className="muted">{note}</small>}</span></label>;
  return <fieldset className="owners"><legend>Who owns the game</legend><div className="owner-list">{row(null, 'You', o.data?.me ?? '')}{p.group && !now && row(p.group.id, p.group.name, 'Group')}{open.map((g) => row(g.id, g.name, g.can === 'yes' ? g.role : `${g.role}. Not confirmed`, g.icon))}</div>
    {o.error ? <p className="error small">{o.error}</p> : !o.data ? <p className="muted small">Looking for your groups…</p> : <>{!l.length && <p className="muted small">You are not in any groups.</p>}{!o.data.checked && open.some((g) => g.can === 'unknown') && <p className="muted small">Your key cannot see what your role in these groups may do. Edit the key on Roblox, add group (read), and press Check again. You can also just try a group; Roblox refuses if you may not.</p>}
      {now && !now.pictures && <p className="muted small">Your key does not seem to cover pictures for {now.name}, so its icon and images may be refused. Add the group to the key's assets permission.</p>}{closed.length > 0 && <details className="small"><summary>{closed.length === 1 ? '1 group where your role does not manage games' : `${closed.length} groups where your role does not manage games`}</summary>{closed.map((g) => row(g.id, g.name, g.role, g.icon))}</details>}</>}
    <div><button type="button" className="quiet" onClick={() => setAgain(again + 1)}>Check again</button></div></fieldset>;
}
/** The game as Roblox shows it: title, description and pictures, and the way to get it there. */
type Kinds = 'pass' | 'product';
/** Makes something players can buy, or changes it. What will be sent is shown once more before it goes to Roblox. */
function SellBox({ id, kind, item, pictures, close, done }: { id: number; kind: Kinds; item: ForSale | null; pictures: RobloxPage['made']; close: () => void; done: () => void }) {
  const a = useAct(), box = useRef<HTMLDialogElement>(null), [name, setName] = useState(item?.name ?? ''), [about, setAbout] = useState(item?.about ?? ''), [price, setPrice] = useState(item?.price ? String(item.price) : ''), [onSale, setOnSale] = useState(item?.onSale ?? false), [icon, setIcon] = useState<Art | null>(null), [sure, setSure] = useState(false), [made, setMade] = useState(0), [tell, setTell] = useState(''), [told, setTold] = useState(false);
  useEffect(() => { box.current?.showModal(); }, []);
  const word = kind === 'pass' ? 'pass' : 'developer product', cost = /^[1-9]\d*$/.test(price.trim()) ? Number(price) : null, send = { ...(!item || name.trim() !== item.name ? { name: name.trim() } : {}), ...(about.trim() !== (item?.about ?? '') ? { about: about.trim() } : {}), ...(cost !== null && cost !== item?.price ? { price: cost } : {}), ...(!item || onSale !== item.onSale ? { onSale } : {}), ...(icon ? { icon: icon.id } : {}) };
  const badPrice = !!price.trim() && cost === null, ready = !!name.trim() && !badPrice && (!onSale || cost !== null) && !(item?.price && !price.trim()) && Object.keys(send).length > 0, leave = () => { if (a.busy) return; if (made) done(); else close(); };
  const pick = (get: () => Promise<Art | null>) => a.act(async () => { const x = await get(); if (x) setIcon(x); });
  const go = () => a.act(async () => { const r = await api<{ id: number }>(`/games/${id}/roblox/sell`, { kind, item: item?.id, ...send }); if (item) return done(); setMade(r.id); setTell(`I made the ${word} "${name.trim()}"${cost ? ` for ${num(cost)} Robux` : ''}. Its ID is ${r.id}. Add it to the game.${about.trim() ? ` What players get: ${about.trim()}` : ''}`); });
  const now = (v: string, was?: string) => item && was !== undefined ? `${was || 'none'} → ${v}` : v;
  return <dialog ref={box} className="ask-box sell-box" aria-labelledby="sl-h" onCancel={(e) => { e.preventDefault(); leave(); }}>
    <h2 id="sl-h">{made ? `${name.trim()} is on Roblox` : sure ? item ? `Change ${item.name}?` : `Make this ${word}?` : item ? `Change ${item.name}` : `New ${word}`}</h2>
    {made ? <><p>Its ID is <strong className="sell-id">{made}</strong>. The game does not {kind === 'pass' ? 'use' : 'give'} it yet: the orchestrator can have that added.</p>{told ? <p className="ok" role="status">Sent to the orchestrator.</p> : <div className="field"><label htmlFor="sl-t">Message to the orchestrator</label><textarea id="sl-t" rows={4} value={tell} onChange={(e) => setTell(e.target.value)} /></div>}{a.note}
        <div className="row">{!told && <button className="primary" disabled={a.busy || !tell.trim()} onClick={() => a.act(async () => { await api(`/games/${id}/chat`, { text: tell.trim() }); setTold(true); })}>Send to the orchestrator</button>}<button disabled={a.busy} onClick={leave}>{told ? 'Done' : 'Not now'}</button></div></>
      : sure ? <><dl className="sell-sum">{'name' in send && <div><dt>Name</dt><dd>{now(send.name!, item?.name)}</dd></div>}{'price' in send && <div><dt>Price</dt><dd>{now(`${num(send.price!)} Robux`, item ? item.price ? num(item.price) : '' : undefined)}</dd></div>}{'onSale' in send && <div><dt>For sale</dt><dd>{send.onSale ? 'Yes, players can buy it right away' : 'No, not yet'}</dd></div>}{'about' in send && <div><dt>Description</dt><dd>{send.about || 'None'}</dd></div>}{icon && <div><dt>Icon</dt><dd><img src={icon.url!} alt="The new icon" /></dd></div>}</dl>
        {!item && <p className="muted small">It cannot be deleted from here later, only taken off sale.</p>}{a.note}<div className="row"><button className="primary" disabled={a.busy} onClick={go}>{a.busy ? 'Sending…' : item ? 'Change it on Roblox' : 'Make it on Roblox'}</button><button disabled={a.busy} onClick={() => setSure(false)}>Back</button></div></>
      : <form className="stack" onSubmit={(e) => { e.preventDefault(); if (ready) setSure(true); }}><div className="field"><label htmlFor="sl-n">Name</label><input id="sl-n" autoFocus value={name} maxLength={100} onChange={(e) => setName(e.target.value)} /></div>
        <div className="field"><label htmlFor="sl-d">What players get</label><textarea id="sl-d" rows={3} value={about} maxLength={1000} onChange={(e) => setAbout(e.target.value)} /></div>
        <div className="field"><label htmlFor="sl-p">Price in Robux</label><input id="sl-p" inputMode="numeric" value={price} aria-invalid={badPrice} onChange={(e) => setPrice(e.target.value)} />{badPrice && <p className="error small">Use a whole number, 1 or more.</p>}{item?.varies && <p className="muted small">Roblox may show some players another price.</p>}</div>
        <div className="field"><span className="lbl">Icon</span><div className="row">{(icon?.url ?? item?.icon) && <img className="sell-icon" src={(icon?.url ?? item?.icon)!} alt="Icon" referrerPolicy="no-referrer" />}{window.desktop && <button type="button" disabled={a.busy} onClick={() => pick(async () => { const [path] = await window.desktop!.pickPictures(); return path ? api<Art>(`/games/${id}/roblox/picture`, { path, square: true }) : null; })}>Choose a picture…</button>}</div>
          {pictures.some((x) => x.square) && <div className="sell-pics">{pictures.filter((x) => x.square).slice(0, 12).map((x) => <button type="button" key={x.name} disabled={a.busy} aria-label={`Use ${x.name}`} title={x.name} onClick={() => pick(() => api<Art>(`/games/${id}/roblox/picture`, { made: x.name, square: true }))}><img src={x.url} alt="" /></button>)}</div>}</div>
        <div><label className="check"><input type="checkbox" checked={onSale} onChange={(e) => setOnSale(e.target.checked)} /> For sale</label><p className="muted small">{!item ? 'Leave this off until the game gives players what they paid for.' : onSale && !item.onSale ? 'Make sure the published game gives players what they paid for.' : ''}{onSale && !price.trim() ? ' It needs a price first.' : ''}</p></div>{a.note}
        <div className="row"><button className="primary" disabled={!ready || a.busy}>Continue</button><button type="button" disabled={a.busy} onClick={leave}>Cancel</button></div></form>}</dialog>;
}
/** What players can buy with Robux in this game, as Roblox lists it. */
function ForSaleList({ p, id }: { p: RobloxPage; id: number }) {
  const [again, setAgain] = useState(0), [box, setBox] = useState<{ kind: Kinds; item: ForSale | null } | null>(null), l = useLoad<Store>(() => api(`/games/${id}/roblox/store${again ? '?fresh=1' : ''}`), `${id} ${p.linked!.universe} ${p.key.state} ${p.key.name} ${again}`), hub = `https://create.roblox.com/dashboard/creations/experiences/${p.linked!.universe}/monetization/`;
  const list = (title: string, about: string, items: ForSale[], where: string, none: ReactNode, kind: Kinds) => { const can = l.data!.can[kind]; return <div className="sale"><div className="sale-head"><h3>{title} {items.length > 0 && <span className="muted">{items.length}</span>}</h3><div className="row"><a href={hub + where} target="_blank" rel="noreferrer">Open on Roblox</a>{can && <button onClick={() => setBox({ kind, item: null })}>{kind === 'pass' ? 'New pass…' : 'New product…'}</button>}</div></div><p className="muted small">{about}</p>
    {items.length ? <ul>{items.map((x) => <li key={x.id}>{x.icon ? <img src={x.icon} alt="" referrerPolicy="no-referrer" /> : <span className="noicon" aria-hidden="true">{x.name.slice(0, 1).toUpperCase()}</span>}<div><strong>{x.name}</strong>{x.about && x.about !== x.name && <p className="muted small">{x.about}</p>}</div><div className="price">{x.price !== null && <strong>{num(x.price)} Robux</strong>}{!x.onSale ? <small className="muted">Not for sale</small> : x.varies && <small className="muted">Can differ per player</small>}{can && <button aria-label={`Change ${x.name}`} onClick={() => setBox({ kind, item: x })}>Change…</button>}</div></li>)}</ul> : none}
    {!can && p.key.state !== 'none' && <p className="muted small">To make and change {kind === 'pass' ? 'passes' : 'products'} here, add {kind === 'pass' ? 'game-pass' : 'developer-product'} (write) to <KeyLink>your key</KeyLink>, then press Check again.</p>}</div>; };
  return <section className="sales"><div className="sale-head"><h2>What players can buy</h2><button disabled={!l.data && !l.error} onClick={() => setAgain(again + 1)}>Check again</button></div>
    {l.error ? <p className="error">{l.error}</p> : !l.data ? <p className="muted">Asking Roblox…</p> : <>{l.data.problems.map((x) => <p key={x} className="error small">{keyed(x)}</p>)}
      {list('Passes', 'Bought once and kept.', l.data.passes, 'passes', <p className="muted">No passes.</p>, 'pass')}
      {list('Developer products', 'Can be bought again and again, such as in-game money.', l.data.products, 'developer-products', l.data.needs ? <p className="muted">Roblox only shows these to a key that may read them. {p.key.state === 'none' ? 'Save a Roblox API key first, with developer-product (read).' : <>Edit your key under <KeyLink>API Keys in the Creator Hub</KeyLink>, add developer-product (read), and press Check again.</>}</p> : <p className="muted">No developer products.</p>, 'product')}</>}
    {box && <SellBox id={id} kind={box.kind} item={box.item} pictures={p.made} close={() => setBox(null)} done={() => { setBox(null); setAgain(again + 1); }} />}</section>;
}
/** Animations the owner approved. They only play in the real game once they are on Roblox. */
function MotionList({ p, ready, send, busy }: { p: RobloxPage; ready: boolean; send: (name: string) => void; busy: boolean }) {
  const open = p.animations.filter((x) => x.state !== 'on').length, can = ready && !!p.linked && !p.busy && !busy;
  return <section className="sales motions"><div className="sale-head"><h2>Character animations</h2></div><p className="muted small">{open ? 'Made by your agents and approved. In the real game one only plays after you put it on Roblox and then publish the game. It goes to whoever owns the game there, is free, and cannot be deleted from here later.' : 'All of them are on Roblox.'}</p>
    <div className="sale"><ul>{p.animations.map((x) => <li key={x.name}><span className="noicon" aria-hidden="true">{x.name.slice(0, 1).toUpperCase()}</span><div><strong>{x.name}</strong><p className="muted small">{x.about} {x.says}.</p></div><div className="price">{x.state === 'on' ? <a href={`https://create.roblox.com/store/asset/${x.asset}`} target="_blank" rel="noreferrer">On Roblox</a> : <><button disabled={!can} onClick={() => send(x.name)}>{x.state === 'changed' ? 'Put the new version on Roblox' : 'Put it on Roblox'}</button>{x.state === 'changed' && <small className="muted">Players still see the old one</small>}</>}</div></li>)}</ul></div>
    {open > 0 && !can && !p.busy && !busy && <p className="muted small">{!p.linked ? 'Put the game on Roblox first.' : 'Save a Roblox API key first.'}</p>}</section>;
}
/** Sounds from code that the owner approved, in the version they picked. */
function SoundsMade({ p, ready, send, busy }: { p: RobloxPage; ready: boolean; send: (names: string[]) => void; busy: boolean }) {
  const open = p.sounds.filter((x) => x.state !== 'on'), can = ready && !!p.linked && !p.busy && !busy;
  return <section className="sales motions"><div className="sale-head"><h2>Sounds</h2>{open.length > 1 && <button disabled={!can} onClick={() => send(open.map((x) => x.name))}>Put all {open.length} on Roblox</button>}</div><p className="muted small">{open.length ? 'Made from code by your agents and approved. In the game one is silent until you put it on Roblox and then publish the game. It is free and goes to whoever owns the game there. Roblox checks each one, limits how many you can upload in a month, and one cannot be replaced or deleted from here.' : 'All of them are on Roblox.'}</p>
    <div className="sale"><ul>{p.sounds.map((x) => <li key={x.name}><Play of={x} name={x.name} loop={x.loop} /><div><strong>{x.name}</strong><p className="muted small">{x.about} {x.says}.</p></div><div className="price">{x.state === 'on' ? <a href={`https://create.roblox.com/store/asset/${x.asset}`} target="_blank" rel="noreferrer">On Roblox</a> : <><button disabled={!can} onClick={() => send([x.name])}>{x.state === 'changed' ? 'Put the new version on Roblox' : 'Put it on Roblox'}</button>{x.state === 'changed' && <small className="muted">Players still hear the old one</small>}</>}</div></li>)}</ul></div>
    {open.length > 0 && !can && !p.busy && !busy && <p className="muted small">{!p.linked ? 'Put the game on Roblox first.' : 'Save a Roblox API key first.'}</p>}</section>;
}
/** Videos for the game's page. Roblox has no way to upload them for you, so the owner does it there. */
function TrailerList({ p, id }: { p: RobloxPage; id: number }) {
  const a = useAct(), [first, ...older] = p.trailers, [at, setAt] = useState(''), x = p.trailers.find((y) => y.video === at) ?? first;
  return <section className="sales trailer"><div className="sale-head"><h2>Trailer</h2>{older.length > 0 && <select aria-label="Which trailer" value={x.video} onChange={(e) => setAt(e.target.value)}>{p.trailers.map((y) => <option key={y.video} value={y.video}>{y.name}, {when(y.at)}</option>)}</select>}</div>
    <div className="ba"><Video key={x.video} src={pic(`/shots/${x.video}`)} poster={pic(`/shots/${x.picture}`)} name={x.name} seconds={x.seconds} sound /></div>
    <p className="muted small">You upload it to Roblox yourself: in the Creator Dashboard open your game, then Configurations, Places, your place, Videos. It is free, up to 3 videos a month. Roblox looks at each one first, and one it refuses counts too, so watch it to the end before you upload it.</p>
    <div className="row"><button disabled={a.busy} onClick={() => a.act(() => api(`/games/${id}/trailer`, { video: x.video }))}>Show the file</button>{p.linked && <a className="btn" href={`https://create.roblox.com/dashboard/creations/experiences/${p.linked.universe}/overview`} target="_blank" rel="noreferrer">Open the Creator Dashboard</a>}</div>{a.note}</section>;
}
const EVERY = { 0: 'Once', 1: 'Every day', 7: 'Every week' } as const, FINISH = [1, 5, 10, 15, 30, 60];
/** Publishing and restarting at a time the owner picks. */
function Planned({ id, online, from, ask }: { id: number; ask: Ask; /** Built in its place on Roblox: what was last saved there goes out. */ online: RobloxPage['online']; from: string }) {
  const l = useLoad<Releases>(() => api(`/games/${id}/release`), id), a = useAct(), [open, setOpen] = useState(false), [f, setF] = useState<Omit<Release, 'at'> & { day: string; time: string }>({ day: '', time: '18:00', publish: true, restart: 'old', minutes: 10, every: 0, message: '' });
  useStream((k) => { if (k === 'roblox' || k === 'open') l.reload(); }); if (!l.data) return null; const { plan, last } = l.data, at = new Date(`${f.day}T${f.time}`).getTime(), two = (n: number) => String(n).padStart(2, '0'), day = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
  const says = (p: Omit<Release, 'at'>) => { const r = p.restart === 'no' ? '' : `${p.restart === 'all' ? 'all servers restart' : 'servers with an older version restart'}${p.minutes ? `, with up to ${p.minutes} ${p.minutes === 1 ? 'minute' : 'minutes'} for players to finish` : ' right away'}${p.message ? `. They are told: "${p.message}"` : ''}`; return p.publish ? `${!online ? 'Your game' : p.here ? 'The place file on this PC' : 'What you last saved on Roblox'} is published${r ? `, then ${r}` : ''}.` : `${r[0]?.toUpperCase() ?? ''}${r.slice(1)}.`; };
  const edit = () => { const t = plan?.at ?? Date.now() + 86_400_000; setF({ ...f, here: undefined, message: '', ...(plan ? { ...plan, time: `${two(new Date(t).getHours())}:${two(new Date(t).getMinutes())}` } : {}), day: day(t) }); setOpen(true); };
  if (open) return <form className="stack" onSubmit={(e) => { e.preventDefault(); const { day: _, time: __, ...rest } = f; a.act(async () => { await api(`/games/${id}/release`, { ...rest, at }); setOpen(false); }); }}><h2>Plan an update</h2>
    <div className="pair"><div className="field"><label htmlFor="pl-d">Day</label><input id="pl-d" type="date" required min={day(Date.now())} value={f.day} onChange={(e) => setF({ ...f, day: e.target.value })} /></div><div className="field"><label htmlFor="pl-t">Time</label><input id="pl-t" type="time" required value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} /></div></div>
    <div className="field"><label htmlFor="pl-e">How often</label><select id="pl-e" value={f.every} onChange={(e) => setF({ ...f, every: Number(e.target.value) as Release['every'] })}>{([0, 1, 7] as const).map((n) => <option key={n} value={n}>{EVERY[n]}</option>)}</select></div>
    <label className="tick"><input type="checkbox" checked={f.publish} onChange={(e) => setF({ ...f, publish: e.target.checked })} /> Publish the game</label>
    {f.publish && online?.possible && <div className="field"><label htmlFor="pl-h">What goes out</label><select id="pl-h" value={f.here ? 'here' : 'online'} onChange={(e) => setF({ ...f, here: e.target.value === 'here' ? true : undefined })}><option value="online">What you last saved on Roblox</option><option value="here">The place file on this PC</option></select></div>}
    <div className="field"><label htmlFor="pl-r">Servers</label><select id="pl-r" value={f.restart} onChange={(e) => setF({ ...f, restart: e.target.value as Release['restart'] })}><option value="old">Restart those with an older version</option><option value="all">Restart all of them</option><option value="no">Leave them running</option></select></div>
    {f.restart !== 'no' && <div className="field"><label htmlFor="pl-m">Players in them</label><select id="pl-m" value={f.minutes} onChange={(e) => setF({ ...f, minutes: Number(e.target.value) })}><option value={0}>Are disconnected right away</option>{FINISH.map((n) => <option key={n} value={n}>May finish, up to {n} {n === 1 ? 'minute' : 'minutes'}</option>)}</select></div>}
    {f.restart !== 'no' && <RestartNote id={id} of="pl-n" minutes={f.minutes} text={f.message ?? ''} set={(message) => setF({ ...f, message })} ask={ask} />}
    <p className="small">{f.publish && <><strong>What players get is replaced without asking you again.</strong> {online && !f.here ? 'The newest version saved on Roblox by then goes out, also one Studio saved by itself. Approved work is only in it once you added it in Studio and saved. Save and close the game in Studio before that time.' : online ? <>{from.replace('This uploads', 'It uploads')} <strong>That replaces everything you built on Roblox since.</strong></> : <>Everything you approved by then goes out. {from.replace('This uploads', 'It uploads')}</>} {f.every > 0 && 'A time with nothing new is skipped. '}</>}This PC has to be on and awake then, with the app open. If it is not, nothing happens and you are told.</p>{a.note}
    <div className="row"><button className="primary" disabled={a.busy || !(at > Date.now()) || (!f.publish && f.restart === 'no')}>{plan ? 'Save' : 'Plan it'}</button><button type="button" onClick={() => setOpen(false)}>Cancel</button></div></form>;
  return <div className="stack"><h2>Planned update</h2>{plan ? <><p><strong>{EVERY[plan.every] === 'Once' ? '' : `${EVERY[plan.every]}, next `}{when(plan.at)}</strong></p><p className="muted">{says(plan)}</p><div className="row"><button onClick={edit}>Change…</button><button className="danger-quiet" disabled={a.busy} onClick={() => a.act(() => api(`/games/${id}/release`, { cancel: true }))}>Cancel it</button></div></> : <><p className="muted">Let an update go out and the servers restart at a time you choose.</p><div><button onClick={edit}>Plan an update…</button></div></>}
    {last && <p className={last.ok ? 'muted small' : 'error'}>{last.text}</p>}{a.note}</div>;
}
/** For a game built on Roblox, the file on this PC is the exception, and may be old. */
function FromHere({ online, from, children }: { online: boolean; from: string; children: ReactNode }) {
  return online ? <details className="small"><summary>Publish the place file on this PC instead</summary><div className="stack"><p><strong>This replaces everything you built on Roblox since that file was saved, map included.</strong> {from}</p>{children}</div></details> : <>{children}</>;
}
type Ask = (text: string) => void;
const SHOW_NOTE = 'Add a restart notice to the game. Shortly before a server restarts, Roblox fires game.ServerRestartScheduled(restartTime: DateTime, source: Enum.CloseReason, attributes) on the server. Show every player a clear banner with a countdown to restartTime and the text in attributes.message, a string of up to 200 characters that I type in Brick Foreman. If there is none, say that a new version of the game is ready.';
/** What players read before their server closes. Roblox gives it to the game, which has to show it. */
function RestartNote({ id, of, minutes, text, set, ask }: { id: number; /** The id of its field. */ of: string; minutes: number; text: string; set: (t: string) => void; ask: Ask }) {
  const { data } = useLoad<{ shown: boolean }>(() => api(`/games/${id}/roblox/restart-note`), id);
  if (!minutes) return <p className="muted small">To send players a message, give them at least a minute to finish.</p>;
  return <div className="field"><label htmlFor={of}>Message to players (optional)</label><input id={of} value={text} maxLength={200} placeholder="New cars are coming!" aria-describedby={`${of}-h`} onChange={(e) => set(e.target.value)} />
    <div id={`${of}-h`} className="small">{data && (data.shown ? <p className="muted">A script in your game shows it before the restart.</p> : <><p>Your game cannot show this yet, because a script in it has to. Servers show it once they run a version that has the script.</p><button type="button" className="quiet" onClick={() => ask(SHOW_NOTE)}>Ask the orchestrator to add it</button></>)}</div></div>;
}
/** Players in a running server keep the version it started with until it closes. */
function Restart({ id, busy, ask }: { id: number; busy: boolean; ask: Ask }) {
  const a = useAct(), [open, setOpen] = useState(false), [all, setAll] = useState(false), [minutes, setMinutes] = useState(10), [message, setMessage] = useState(''), [done, setDone] = useState('');
  if (!open) return <div className="stack"><h2>Servers</h2><p className="muted">Servers that are running keep their old version until they close. Restart them to get everyone on the newest one.</p>{done && <p className="ok" role="status">{done}</p>}<div><button disabled={busy} onClick={() => { setDone(''); setOpen(true); }}>Restart servers…</button></div></div>;
  return <form className="stack" onSubmit={(e) => { e.preventDefault(); a.act(async () => { await api(`/games/${id}/roblox/restart`, { all, minutes, message }); setOpen(false); setMessage(''); setDone(minutes ? `Roblox is restarting them. Players have up to ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} to finish.` : 'Roblox is restarting them now.'); }); }}><h2>Restart servers</h2>
    <div className="field"><label htmlFor="rs-w">Which ones</label><select id="rs-w" value={all ? 'all' : 'old'} onChange={(e) => setAll(e.target.value === 'all')}><option value="old">Only those with an older version</option><option value="all">All of them</option></select></div>
    <div className="field"><label htmlFor="rs-m">When</label><select id="rs-m" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}><option value={0}>Right away</option>{FINISH.map((n) => <option key={n} value={n}>Let players finish, up to {n} {n === 1 ? 'minute' : 'minutes'}</option>)}</select></div>
    <RestartNote id={id} of="rs-n" minutes={minutes} text={message} set={setMessage} ask={ask} />
    <p className="small">{minutes ? 'No new players join these servers, and they close when the time is over.' : 'Everyone in them is disconnected now.'} Players who are in the game notice this.</p>{a.note}
    <div className="row"><button className={minutes ? 'primary' : 'danger'} disabled={a.busy || busy}>{a.busy ? 'Asking Roblox…' : 'Restart'}</button><button type="button" onClick={() => setOpen(false)}>Cancel</button></div></form>;
}
/** What agents and the orchestrator made for the page. The owner takes off what they do not want to see there; the files stay. */
function MadeForPage({ id, made, reload, children }: { id: number; made: RobloxPage['made']; reload: () => Promise<unknown>; children: (x: RobloxPage['made'][number]) => ReactNode }) {
  const picks = usePicks(`made-${id}`), a = useAct(), [old, setOld] = useState(false), here = made.filter((x) => x.page), gone = made.filter((x) => x.away), ticked = here.filter((x) => picks.now.on.has(x.name)), pick = (x: { name: string }): Pick => ({ id: x.name, name: x.name });
  const move = async (names: string[], away: boolean) => { await api(`/games/${id}/roblox/made`, { names, away }); await reload(); };
  if (!here.length && !gone.length) return null;
  return <div className="field made-for"><div className="fold-head"><h3 className="lbl">Made for this page</h3><TickAll picks={picks} list={here.map(pick)} of="Made for this page" /></div>
    {here.length ? <div className="rpics made">{here.map((x) => <figure key={x.name} className={picks.now.on.has(x.name) ? 'on' : ''}><Tick picks={picks} p={pick(x)} /><img src={x.url} alt={x.name} loading="lazy" /><figcaption>{children(x)}<button aria-label={`Remove ${x.name} from this list`} disabled={a.busy || !!picks.now.run} onClick={() => a.act(async () => { await move([x.name], true); picks.set([pick(x)], false); })}>Remove</button></figcaption></figure>)}</div> : <p className="muted">You removed all of them.</p>}
    <PickBar picks={picks} count={ticked.length} none="" acts={[{ label: 'Remove', danger: true, of: ticked.map(pick), doing: 'Removing', done: (n) => `Removed ${n}. You find ${n > 1 ? 'them' : 'it'} under "Show removed".`, all: async (names) => { await move(names, true); return {}; } }]} />
    {a.note}{gone.length > 0 && <><div><button className="quiet" aria-expanded={old} onClick={() => setOld(!old)}>{old ? 'Hide removed' : `Show removed (${gone.length})`}</button></div>
      {old && <div className="rpics made gone">{gone.map((x) => <figure key={x.name}><img src={x.url} alt={x.name} loading="lazy" /><figcaption><button aria-label={`Put ${x.name} back`} disabled={a.busy} onClick={() => a.act(() => move([x.name], false))}>Put back</button></figcaption></figure>)}</div>}</>}</div>;
}
function RobloxPageView({ s, ask }: { s: State; ask: Ask }) {
  const id = s.game.id, page = useLoad<RobloxPage>(() => api(`/games/${id}/roblox`), id), p = page.data, [edit, setEdit] = useState<{ title: string; about: string; icon?: Art; images?: Art[] } | null>(null), [link, setLink] = useState(''), [sure, setSure] = useState<'' | 'push' | 'saved' | 'unlink'>(''), a = useAct();
  useStream((k) => { if (k === 'roblox' || k === 'open') page.reload(); });
  useEffect(() => { const f = () => void page.reload(); addEventListener('focus', f); return () => removeEventListener('focus', f); }, [page.reload]); // the owner may just have saved in Studio
  const waits = !!p && (p.iconWait || p.images.some((x) => !x.url)); useEffect(() => { if (!waits) return; const t = setInterval(() => page.reload(), 30_000); return () => clearInterval(t); }, [waits, id]);
  if (page.error) return <p className="error pad">{page.error}</p>; if (!p) return <p className="muted pad">Loading…</p>;
  const v = edit ?? { title: p.title, about: p.about }, set = (x: Partial<NonNullable<typeof edit>>) => setEdit({ ...v, ...x }), images = v.images ?? p.images, ready = p.key.state === 'ok' || p.key.state === 'unknown', can = (!p.linked || (ready && p.known)) && !p.busy, icon = v.icon?.url ?? p.icon;
  const post = (what: string, b: object = {}) => api(`/games/${id}/roblox/${what}`, b);
  const add = (square: boolean) => a.act(async () => { const files = await window.desktop!.pickPictures(); if (!files.length) return; if (square) { set({ icon: await post('picture', { path: files[0], square }) }); return; } const got: Art[] = []; for (const path of files.slice(0, 10 - images.length)) got.push(await post('picture', { path })); set({ images: [...images, ...got] }); });
  const use = (name: string, square: boolean) => a.act(async () => { const x: Art = await post('picture', { made: name, square }); set(square ? { icon: x } : { images: [...images, x] }); });
  const words = !!edit && (edit.title !== p.title || edit.about !== p.about), save = () => a.act(async () => { await post('save', { title: v.title, about: v.about, icon: v.icon?.id, images: v.images?.map((x) => x.id), text: words }); await page.reload(); setEdit(null); });
  const push = () => a.act(async () => { if (edit && !p.linked) { await post('save', { title: v.title, about: v.about, icon: v.icon?.id, images: v.images?.map((x) => x.id) }); setEdit(null); } await post('push', { replace: true }); setSure(''); }), move = (i: number, d: number) => { const l = [...images]; [l[i], l[i + d]] = [l[i + d], l[i]]; set({ images: l }); };
  const from = p.place.from === 'studio' ? `This uploads the place you last saved in Studio, ${when(p.place.saved!)}. If it is open there now, press Ctrl+S first.` : `This uploads a place made from the game's files.${p.place.models ? ` ${p.place.models === 1 ? 'Its 3D model is' : `Its ${p.place.models} 3D models are`} not in it: use "Open game in Studio", add ${p.place.models === 1 ? 'it' : 'them'} in the Brick Foreman panel, and save.` : ''}`;
  return <div className="scroll rpage"><header>{icon ? <img className="ricon" src={icon} alt={`Icon of ${p.title}`} referrerPolicy="no-referrer" /> : <div className="ricon"><NoIcon /></div>}<div><h1>{p.title}</h1>
      {p.linked ? <p className="muted">{[p.info?.by ? `By ${p.info.by}` : p.group && `By ${p.group.name}`, p.visibility === 'private' ? 'Private' : p.visibility === 'public' ? 'Public' : ''].filter(Boolean).join('. ')}</p> : <p className="muted">Not on Roblox yet</p>}
      {p.iconWait && !v.icon && <p className="muted small">Roblox is checking the new icon. Players see it after that.</p>}
      {p.linked && <div className="row"><a className="btn" href={`https://www.roblox.com/games/${p.linked.place}`} target="_blank" rel="noreferrer">Open on Roblox</a><a className="btn" href={`https://create.roblox.com/dashboard/creations/experiences/${p.linked.universe}/overview`} target="_blank" rel="noreferrer">Creator Hub</a></div>}
      {!p.linked && window.desktop && <div className="row"><button disabled={!can || a.busy} onClick={() => add(true)}>Choose icon…</button></div>}</div>
      {p.info && <dl><div><dt>Playing now</dt><dd>{num(p.info.players)}</dd></div><div><dt>Visits</dt><dd>{num(p.info.visits)}</dd></div><div><dt>Favorites</dt><dd>{num(p.info.favorites)}</dd></div></dl>}</header>
    {p.busy && <p className="working" role="status"><span className="dot running" /> {p.busy}…</p>}{p.problem && !p.busy && <div className="error" role="alert">{p.problem.split('\n').map((x) => <p key={x}>{keyed(x)}</p>)}</div>}{a.note}
    <div className="rcols"><section>{p.linked && <div className="sale-head"><h2>Roblox page</h2></div>}<div className="field"><label htmlFor="rt">Title</label><input id="rt" value={v.title} maxLength={50} disabled={!can} onChange={(e) => set({ title: e.target.value })} /></div>
        <div className="field"><label htmlFor="ra">Description</label><textarea id="ra" rows={9} value={v.about} maxLength={1000} disabled={!can} placeholder="What players do, and why it is fun" onChange={(e) => set({ about: e.target.value })} /></div>
        <div className="field"><span className="lbl">Images</span>{images.length ? <div className="rpics">{images.map((x, i) => <figure key={x.id}>{x.url ? <img src={x.url} alt={`Image ${i + 1}`} referrerPolicy="no-referrer" /> : <div className="noshot">Roblox is still checking it</div>}
            {can && <figcaption><button aria-label={`Move image ${i + 1} forward`} disabled={!i} onClick={() => move(i, -1)}>‹</button><button aria-label={`Move image ${i + 1} back`} disabled={i === images.length - 1} onClick={() => move(i, 1)}>›</button><button onClick={() => set({ images: images.filter((_, j) => j !== i) })}>Remove</button></figcaption>}</figure>)}</div> : <p className="muted">No images yet. Wide ones look best, 1920 by 1080.</p>}</div>
        <div className="row">{window.desktop && images.length < 10 && <button disabled={!can || a.busy} onClick={() => add(false)}>Add images…</button>}{window.desktop && p.linked && <button disabled={!can || a.busy} onClick={() => add(true)}>Change icon…</button>}</div>
        <MadeForPage id={id} made={p.made} reload={page.reload}>{(x) => x.square ? <button disabled={!can || a.busy} onClick={() => use(x.name, true)}>Use as icon</button> : images.length < 10 && <button disabled={!can || a.busy} onClick={() => use(x.name, false)}>Add to images</button>}</MadeForPage>
        {p.linked ? ready && <div className="rsave"><div className="row"><button className="primary" disabled={!can || a.busy || !(edit || p.unsent) || !v.title.trim()} onClick={save}>Update the page</button>{edit && <button disabled={a.busy} onClick={() => setEdit(null)}>Undo changes</button>}</div><p className="muted small">{!p.known ? 'Roblox did not say what is on the page now, so it cannot be changed. Open this screen again in a moment. ' : edit ? 'Sends only these changes. ' : p.unsent ? 'Some changes did not reach Roblox yet. ' : 'Change something above first. '}The game itself is not published or changed.</p></div>
          : edit && <div className="row"><button className="primary" disabled={!can || a.busy || !v.title.trim()} onClick={save}>Save</button><button onClick={() => setEdit(null)}>Undo changes</button></div>}
        {p.linked && !ready && <p className="muted small">To change these here, save a Roblox API key.</p>}</section>
      <aside><h2>{p.linked ? 'Publish the game' : 'Put it on Roblox'}</h2>
        {p.pushed && <p className="muted">Last published {when(p.pushed.at)}{p.pushed.version ? `, version ${p.pushed.version}` : ''}.</p>}{p.online ? <p>You build this game in its place on Roblox.{p.online.saved && <> Last saved there {when(p.online.saved.at)}, version {p.online.saved.version}. <strong>{p.online.saved.live ? 'Players have it.' : 'Players do not have it yet.'}</strong></>}</p> : <p>{from}</p>}{p.linked && !p.online?.saved?.live && <p className="muted">{p.visibility === 'private' ? 'Publishing makes it the live version. The game stays private until you change that in the Creator Hub.' : 'Publishing makes it the version players get.'}</p>}{!p.linked && <p>New games normally start private. This page shows whether yours is, and you choose who can play it in the Creator Hub.</p>}
        {p.linked && !p.online && !p.busy && <GoOnline id={id} done={page.reload} />}{p.moved && !p.busy && <div><button className="quiet" disabled={a.busy} onClick={() => a.act(async () => { await post('online', { on: false }); await page.reload(); })}>Build in the file on this PC again</button></div>}
        {ready && !p.linked && !p.busy && <OwnerPick p={p} busy={a.busy} choose={(group) => { setSure(''); a.act(async () => { await post('owner', { group }); await page.reload(); }); }} />}
        {ready && p.online && !p.online.may && <p className="muted small">To publish it from here, and to test in your newest map, your API key needs one more permission. In the Creator Hub, <KeyLink>open the key</KeyLink>, add legacy-asset under Access Permissions, tick manage, and save. It lets the app fetch what you saved. You can also use File, Publish to Roblox in Studio.</p>}
        {ready && p.online && !p.online.saved?.live && (sure === 'saved' ? <><p><strong>This publishes {p.online.saved ? `version ${p.online.saved.version}` : 'what you last saved on Roblox'} right away.</strong> Close the game in Studio first. Roblox keeps the older versions, so you can go back in the Creator Hub.</p><div className="row"><button className="primary" disabled={a.busy} onClick={() => a.act(async () => { await post('push', { saved: true }); setSure(''); })}>Publish it</button><button onClick={() => setSure('')}>Not now</button></div></> : <div><button className="primary" disabled={!!p.busy || a.busy} onClick={() => setSure('saved')}>Publish what I saved</button></div>)}
        {ready && (!p.online || p.online.possible) && <FromHere online={!!p.online} from={from}>{(sure === 'push' ? <><p><strong>{p.linked ? 'This publishes it right away and replaces the version on Roblox now.' : p.group ? `Put "${v.title}" on Roblox, owned by the group ${p.group.name}?` : `Put "${v.title}" on your Roblox account?`}</strong>{p.linked && ' Roblox keeps the older versions, so you can go back in the Creator Hub.'}{p.linked && edit && ' Your changes to the page are not included: use "Update the page" for those.'}</p><div className="row"><button className="primary" disabled={a.busy} onClick={push}>{p.linked ? 'Publish it' : 'Yes, put it on Roblox'}</button><button onClick={() => setSure('')}>Not now</button></div></> : <div><button className={p.online ? '' : 'primary'} disabled={!!p.busy || a.busy || !v.title.trim()} onClick={() => setSure('push')}>{p.online ? 'Publish that file' : p.linked ? 'Publish this version' : 'Put it on Roblox'}</button></div>)}</FromHere>}
        {p.linked && ready && <><Restart id={id} busy={!!p.busy} ask={ask} /><Planned key={id} id={id} online={p.online} from={from} ask={ask} /></>}
        <RobloxKeyBox p={p} />
        {!p.linked ? <form className="field" onSubmit={(e) => { e.preventDefault(); a.act(async () => { await post('link', { link }); setLink(''); setEdit(null); }); }}><label htmlFor="rl">Already on Roblox?</label><div className="pick"><input id="rl" value={link} placeholder="https://www.roblox.com/games/…" aria-describedby="rl-h" onChange={(e) => setLink(e.target.value)} /><button disabled={a.busy || !link.trim()}>Connect</button></div><p className="muted small" id="rl-h">Open your game's page on roblox.com and copy the address, like https://www.roblox.com/games/123456/My-Game. Its Creator Hub address works too, and so does a private game. "Open game in Studio" then opens that online place.</p></form>
          : sure === 'unlink' ? <div className="stack"><p>Disconnect it from this app? The game stays on Roblox.</p><div className="row"><button disabled={a.busy} onClick={() => a.act(async () => { await post('unlink'); setSure(''); setEdit(null); })}>Disconnect</button><button onClick={() => setSure('')}>Keep</button></div></div> : <div><button className="quiet" onClick={() => setSure('unlink')}>Not this game? Disconnect</button></div>}</aside></div>{p.trailers.length > 0 && <TrailerList p={p} id={id} />}{p.animations.length > 0 && <MotionList p={p} ready={ready} send={(name) => a.act(() => post('animate', { name }))} busy={a.busy} />}{p.sounds.length > 0 && <SoundsMade p={p} ready={ready} send={(names) => a.act(() => post('sounds', { names }))} busy={a.busy} />}{p.linked && <ForSaleList p={p} id={id} />}</div>;
}

// ------------------------------------------------------------------ usage
const price = (n: number) => n > 0 && n < 0.01 ? 'under $0.01' : `$${n.toFixed(2)}`;
const when = (t: number) => { const d = new Date(t), time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); return d.toDateString() === new Date().toDateString() ? `today at ${time}` : `${d.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })} at ${time}`; };
type Limits = { at: number; list: PlanLimit[] } | null;
/** How much of each plan this app may use itself, whatever else the owner uses it for. */
function ShareSettings({ set, accounts, save, busy }: { set: SettingsData; accounts: Accounts; save: (p: { share: object }) => void; busy: boolean }) {
  const two = set.models.gemini.some((m) => /claude|gpt/i.test(m.id)), rows = ([['claude', 'Claude', 'claude'], ['codex', 'ChatGPT', 'codex'], ['gemini', 'Gemini', 'gemini'], ['gemini-claude', 'Claude on the Gemini plan', 'gemini']] as const).filter(([x]) => x !== 'gemini-claude' || two || set.share[x].week > 0 || set.share[x].hours > 0);
  return <section><h2>Brick Foreman’s share</h2><p className="muted">How much of a plan your agents may use. Only what Brick Foreman uses counts: with a share of 80%, they get their 80% even when you used 15% somewhere else. They stop when their share or the whole plan is used up, and go on after it resets.</p>
    {rows.map(([x, name, p]) => { const on = accounts[p].state === 'in' && !(p === 'claude' && accounts.claude.payPerUse), s = set.share[x]; return <div key={x} className="set-row share-row"><div><strong id={`sh-${x}`}>{name}</strong>{!on && <p className="muted">{p === 'claude' ? 'Counts on a Claude plan, not on an API key.' : `Counts once ${PROGRAM[p]} is signed in.`}</p>}</div>
      <div>{([['week', 'Each week'], ['hours', 'Each 5 hours']] as const).map(([k, label]) => <label key={k}><span>{label}</span><select aria-describedby={`sh-${x}`} value={s[k]} disabled={busy} onChange={(e) => save({ share: { [x]: { [k]: Number(e.target.value) } } })}><option value={0}>No limit</option>{[95, 90, 85, 80, 75, 70, 60, 50, 40, 30, 20, 10, 5].map((n) => <option key={n} value={n}>{n}%</option>)}</select></label>)}</div></div>; })}
    <p className="muted small">The plans only say how full they are, not who used them, so the app works out its own part while agents work. It is about right, not exact. At first it needs a few percent of use to measure, and until then a share does not stop anything.</p></section>;
}
const level = (percent: number) => percent >= 90 ? 'full' : percent >= 75 ? 'high' : '', onPlan = (c: ClaudeInfo) => c.state === 'in' && !c.payPerUse;
function LimitBars({ list }: { list: PlanLimit[] }) {
  const groups = [...new Set(list.map((x) => x.group))]; if (groups.length > 1) return <div className="limit-groups">{groups.map((g) => <div key={g ?? ''}><h4>{g ?? 'Everything'}</h4><LimitBars list={list.filter((x) => x.group === g)} /></div>)}</div>;
  return <div className="limits">{list.map((x) => <div key={x.name}><p><strong>{x.name}</strong><span>{Math.round(x.percent)}% used</span></p><div className={`meter ${level(x.percent)}`} role="meter" aria-label={x.group ? `${x.name}, ${x.group}` : x.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={x.percent}>{x.own != null && x.percent >= 1 ? <><i style={{ width: `${Math.min(100, x.own)}%` }} /><i className="else" style={{ width: `${Math.max(0, Math.min(100, x.percent) - x.own)}%` }} /></> : <i style={{ width: `${Math.min(100, x.percent)}%` }} />}</div>
    {x.own !== undefined && x.percent >= 1 && <p className="muted small">{x.own === null ? 'Measuring what was used here' : `About ${Math.round(x.own)}% here, ${Math.max(0, Math.round(x.percent) - Math.round(x.own))}% elsewhere`}</p>}
    {(x.percent >= 90 || x.resets) && <p className="muted small">{x.percent >= 100 ? 'Used up. ' : x.percent >= 90 ? 'Almost used up. ' : ''}{x.resets && `Resets ${when(Date.parse(x.resets))}`}</p>}</div>)}</div>;
}
const PLANS = [{ who: 'claude', name: 'Claude', asks: 'Claude Code' }, { who: 'codex', name: 'Codex', asks: 'Codex' }, { who: 'gemini', name: 'Gemini', asks: 'Gemini' }] as const;
/** How full the plan of each account is that has one. */
function usePlans(accounts: Accounts) {
  const c = onPlan(accounts.claude), x = accounts.codex.state === 'in', g = accounts.gemini.state === 'in', a = useLoad<Limits>(c ? () => api('/usage/limits?who=claude') : null, c), b = useLoad<Limits>(x ? () => api('/usage/limits?who=codex') : null, x), e = useLoad<Limits>(g ? () => api('/usage/limits?who=gemini') : null, g), ra = a.reload, rb = b.reload, re = e.reload;
  return { reload: useCallback(() => { ra(); rb(); re(); }, [ra, rb, re]), list: PLANS.map((p, i) => ({ ...p, on: [c, x, g][i], data: [a, b, e][i].data, error: [a, b, e][i].error })).filter((p) => p.on && !(p.data && !p.data.list.length)) }; // no limits: an API key
}
/** The small ring at the bottom left: how full the plan is that the orchestrator runs on, by its fullest limit. A click shows every plan. */
function UsageRing({ accounts, lead }: { accounts: Accounts; lead: { provider: Provider; model: string } }) {
  const { list: plans, reload } = usePlans(accounts), credit = useCredit(), keyed = !!credit && (!!credit.how || accounts.claude.hasKey), [open, setOpen] = useState(false), box = useRef<HTMLDivElement>(null);
  useStream((k) => { if (k === 'usage' || k === 'open') reload(); });
  // Asking starts the program of each account for a moment, so not too often, and not while nobody looks.
  useEffect(() => { const t = setInterval(() => { if (!document.hidden) reload(); }, 5 * 60_000); return () => clearInterval(t); }, [reload]);
  useEffect(() => { if (!open) return; reload(); const off = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); }; addEventListener('pointerdown', off); return () => removeEventListener('pointerdown', off); }, [open, reload]);
  if (!plans.length && !keyed) return null; const own = plans.find((p) => p.who === lead.provider), list = own ? [own, ...plans.filter((p) => p !== own)] : plans, counts = (x: PlanLimit) => { const others = /claude|gpt/i; if (x.group) return others.test(x.group) === others.test(lead.model); const one = /(?:^|, )([^,]+) only$/.exec(x.name)?.[1]; return !one || lead.model.toLowerCase().includes(one.toLowerCase()); }; // a limit of one model counts when the orchestrator uses that one
  const top = (own ? [{ ...own, data: own.data && { ...own.data, list: own.data.list.filter(counts) } }] : list).flatMap((p) => p.data?.list.map((x) => ({ ...x, plan: p.name })) ?? []).reduce<(PlanLimit & { plan: string }) | null>((a, x) => !a || x.percent > a.percent ? x : a, null), text = top ? `${own ? 'Orchestrator, ' : ''}${top.plan} plan: ${Math.round(top.percent)}% used (${top.name.toLowerCase()})` : 'Plan usage';
  return <div className="ring-box" ref={box} onKeyDown={(e) => { if (e.key === 'Escape' && open) { setOpen(false); box.current?.querySelector('button')?.focus(); } }}>
    <button className={`ring ${top ? level(top.percent) : ''}`} aria-expanded={open} aria-label={text} title={open ? undefined : text} onClick={() => setOpen(!open)}><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.5" />{top && top.percent > 0 && <circle className="used" cx="10" cy="10" r="7.5" pathLength={100} strokeDasharray={`${Math.min(100, Math.max(3, top.percent))} 100`} transform="rotate(-90 10 10)" />}</svg></button>
    {open && <div className="ring-pop" role="group" aria-label="Your plans">{list.map((p) => <section key={p.who} aria-label={`${p.name} plan`}><h3>{p.name}{p === own && <span className="muted small">Runs the orchestrator</span>}</h3>{p.data ? <LimitBars list={p.data.list} /> : <p className="muted">{p.error || `Asking ${p.asks}…`}</p>}</section>)}{keyed && <section aria-label="API credits"><h3>API credits</h3><CreditBar c={credit} /></section>}<a href="#usage" onClick={() => setOpen(false)}>Open Usage</a></div>}</div>;
}
function PlanLimits({ accounts }: { accounts: Accounts }) {
  const { list, reload } = usePlans(accounts), c = accounts.claude, credit = useCredit();
  useEffect(() => { const t = setInterval(reload, 90_000); return () => clearInterval(t); }, [reload]);
  return <>{c.state === 'in' && c.payPerUse && <p className="muted">Claude runs on an API key, so there is no plan limit here. A spending limit can be set <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer">at Anthropic</a>.</p>}
    {credit && (credit.how || c.hasKey) && <section><h2>Your API credits</h2><CreditBar c={credit} full /></section>}
    {list.map((p) => <section key={p.who}><h2>Your {p.name} plan</h2>{p.error ? <p className="error">{p.error}</p> : !p.data && <p className="muted">Asking {p.asks}…</p>}{p.data && <LimitBars list={p.data.list} />}
      <p className="muted small">This is your whole account, so it includes {p.name} outside this app.</p></section>)}</>;
}
function UsageTable({ title, first, rows, unpriced, link }: { title: string; first: string; rows: UsageRow[]; unpriced: boolean; link?: (r: UsageRow) => string | null }) {
  const top = Math.max(...rows.map((r) => r.cost), 0), most = Math.max(...rows.map((r) => r.input + r.output), 1); // Codex and Gemini name no price, so then the tokens are compared
  return <section><h2>{title}</h2><table className="usage"><thead><tr><th>{first}</th><th className="n">Runs</th>{top > 0 && <th className="n">Tokens</th>}<th className="bar">{top > 0 ? 'Price' : 'Tokens'}</th></tr></thead><tbody>{rows.map((r, i) => { const to = link?.(r); return <tr key={i}>
    <th scope="row">{to ? <a href={to}>{r.name}</a> : r.name}{r.model && <small>{r.model}</small>}</th><td className="n">{r.runs}</td>{top > 0 && <td className="n">{r.input + r.output ? num(r.input + r.output) : '–'}</td>}
    <td className="bar" title={r.input + r.output ? `${num(r.input)} read, ${num(r.output)} written` : undefined}><div><span>{!top ? num(r.input + r.output) : unpriced && !r.cost ? 'not given' : price(r.cost)}</span>{(r.cost > 0 || !top) && <i style={{ width: `${(top ? r.cost / top : (r.input + r.output) / most) * 100}%` }} />}</div></td></tr>; })}</tbody></table></section>;
}
/** What a run is made of, in the order of the bar. */
const USED: [Part, string, string][] = [['think', 'Thinking', 'What agents work out before they act.'], ['write', 'Writing', 'Answers, code and the steps they give to tools.'], ['fresh', 'New material', 'Files, pictures and results they look at for the first time.'], ['reread', 'Reading the chat again', 'Each step reads the whole chat so far, at a small part of the price.'], ['again', 'Loading a chat again', 'The whole chat at full price: after a long pause, a summary, or too many pictures.']];
const WHY: Record<keyof TokenRow['loads'], string> = { pause: 'after a long pause', pictures: 'because of many pictures', summary: 'after a summary', other: 'for another reason' };
function PartBar({ r, all }: { r: { cost: number; parts: TokenRow['parts'] }; all: number }) {
  return <div className="parts" style={{ width: `${Math.max(2, r.cost / all * 100)}%` }}>{USED.map(([p, l]) => r.parts[p] > 0 && <i key={p} className={`p-${p}`} style={{ flexGrow: r.parts[p] }} title={`${l}: ${price(r.parts[p])}, ${Math.round(r.parts[p] / r.cost * 100)}%`} />)}</div>;
}
/** Where the tokens go. It reads saved conversations, which takes a while the first time, so it waits for a click. */
function TokenPart({ days, game, model, sample }: { /** Which of SPANS. */ days: number; game: string; model: (id: string) => string; /** The tour shows it right away. */ sample: boolean }) {
  const [on, setOn] = useState(sample || localStorage.getItem('tokens') === '1'), l = useLoad<TokenUse>(on ? () => api(`/usage/tokens?since=${SPANS[days][1]()}&game=${game}`) : null, `${days}/${game}/${on}`), d = l.data;
  useStream((k) => { if (k === 'tokens' || k === 'open') l.reload(); });
  const total = d && { cost: d.cost, parts: Object.fromEntries(USED.map(([p]) => [p, d.rows.reduce((n, r) => n + r.parts[p], 0)])) as TokenRow['parts'] }, top = d ? Math.max(...d.rows.map((r) => r.cost), 0) : 0;
  return <section className="tokens"><h2>Where the tokens go</h2>
    {!on ? <><p className="muted">Shows what agents spend on thinking, reading and long chats, and what would save the most. The app reads the conversations that Claude Code saved on this PC. Nothing leaves the PC, and no tokens are used.</p><div className="row"><button onClick={() => { localStorage.setItem('tokens', '1'); setOn(true); }}>Analyze</button></div></>
      : l.error ? <p className="error">{l.error}</p> : !d ? <p className="muted">Looking…</p> : d.state === 'reading' ? <div role="status"><p className="muted">Reading the conversations, {d.done} of {d.of}. The first time takes a few minutes. After that only new ones are read.</p><progress value={d.done} max={d.of} aria-label="Conversations read" /></div>
      : d.state === 'none' ? <p className="muted">There are no saved Claude conversations from this period.</p> : <>
        <PartBar r={total!} all={total!.cost} /><table className="usage legend"><tbody>{USED.map(([p, name, about]) => <tr key={p}><th scope="row"><i className={`key p-${p}`} />{name}<small>{about}</small></th><td className="n">{Math.round(total!.parts[p] / d.cost * 100)}%</td><td className="n">{price(total!.parts[p])}</td></tr>)}</tbody></table>
        {d.tips.length > 0 && <><h3>What stands out</h3><ol className="tips">{d.tips.map((t) => <li key={t.id}><div><strong>{t.title}</strong><p>{t.text}{t.to && <> <a href={`#${t.to}`}>Change it</a></>}</p></div><span className="n">{price(t.cost)}</span></li>)}</ol><p className="muted small">These overlap, and only a part of each can be saved.</p></>}
        <h3>By agent</h3><div className="by-agent">{d.rows.map((r, i) => <details key={i}><summary><span><strong>{r.name}</strong><small>{model(r.model)}{r.effort && `, ${(EFFORT[r.effort] ?? r.effort).toLowerCase()}`}</small></span><span className="n">{price(r.cost)}</span><PartBar r={r} all={top} /></summary>
          <p className="muted small">{r.steps.toLocaleString('en-US')} steps. A step reads about {num(r.chat)} tokens of chat.{(Object.keys(WHY) as (keyof typeof WHY)[]).filter((w) => r.loads[w].times).map((w) => ` Loaded again ${r.loads[w].times === 1 ? 'once' : `${r.loads[w].times} times`} ${WHY[w]}, ${price(r.loads[w].cost)}.`)}</p>
          {r.tools.length > 0 && <table className="usage"><thead><tr><th>What tools brought in</th><th className="n">Calls</th><th className="n">Tokens each</th><th className="n">Price</th></tr></thead><tbody>{r.tools.map((t) => <tr key={t.name}><th scope="row">{t.name}</th><td className="n">{t.calls.toLocaleString('en-US')}</td><td className="n">{num(t.each)}</td><td className="n">{price(t.cost)}</td></tr>)}</tbody></table>}</details>)}</div>
        <p className="muted small">Estimates: what each run cost, split by what its conversation shows.{d.missing > 0 && ` ${d.missing} ${d.missing === 1 ? 'run is' : 'runs are'} not in it, because Claude Code has no conversation of ${d.missing === 1 ? 'it' : 'them'}. That includes runs on Codex.`}</p></>}</section>;
}
const SPANS: [string, () => number][] = [['Today', () => new Date().setHours(0, 0, 0, 0)], ['7 days', () => Date.now() - 7 * 864e5], ['30 days', () => Date.now() - 30 * 864e5], ['All time', () => 0]];
/** What the AI on this PC did instead of the owner's plan. */
function TokensSaved({ v, set, span }: { v: Usage['saved']; set: SettingsData | null; span: string }) {
  const all = v.input + v.output, l = set?.local, plan = set ? PLAN[set.ai.scripter.provider] : 'your plan';
  return <section aria-labelledby="ts-h"><h2 id="ts-h">Tokens saved</h2>
    {all > 0 ? <><p className="big">{num(all)} tokens</p><p className="muted">The AI on this PC worked on {v.tasks} {v.tasks === 1 ? 'task' : 'tasks'} without using your plan. It read {num(v.input)} and wrote {num(v.output)}.{v.worth !== null && v.worth >= 0.01 && ` At what your own Scripters usually cost, that is about ${price(v.worth)}.`}</p></>
      : <p className="muted">{!l?.on ? <>Nothing yet. An AI on your own graphics card can do the scripting, and what it saves is counted here. <a href="#agents">Set it up on the Agents page</a></> : `Nothing ${span}. ${l.from ? `The AI on this PC takes the scripting when your ${plan} usage reaches ${l.from}%.` : 'The AI on this PC takes the next scripting task.'}`}</p>}
    {v.lost.tasks > 0 && <p className="muted small">Not counted: {num(v.lost.tokens)} tokens on {v.lost.tasks} {v.lost.tasks === 1 ? 'task' : 'tasks'} that your own account had to take over.</p>}</section>;
}
function UsagePage({ games, accounts }: { games: Game[]; accounts: Accounts }) {
  const [days, setDays] = useState(1), [game, setGame] = useState(''), u = useLoad<Usage>(() => api(`/usage?since=${SPANS[days][1]()}&game=${game}`), `${days}/${game}`), set = useLoad<SettingsData>(() => api('/settings'), 'settings');
  useStream((k) => { if (k === 'usage' || k === 'open') u.reload(); if (k === 'settings') set.reload(); });
  const d = u.data, all = set.data ? PROVIDERS.flatMap((p) => set.data!.models[p]) : [], named = (r: UsageRow) => ({ ...r, model: r.model ? all.find((m) => m.id === r.model)?.name ?? r.model : r.provider === 'codex' || r.provider === 'gemini' ? PROGRAM[r.provider] : '' }), key = accounts.claude.payPerUse;
  return <div className="scroll"><div className="settings usage-page"><h1>Usage</h1><PlanLimits accounts={accounts} />
    <section><h2>What this app used</h2><div className="filters"><div className="seg" role="group" aria-label="Period">{SPANS.map(([l], i) => <button key={l} aria-pressed={days === i} onClick={() => setDays(i)}>{l}</button>)}</div>
        <select aria-label="Game" value={game} onChange={(e) => setGame(e.target.value)}><option value="">All games</option>{games.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></div>
      {u.error && <p className="error">{u.error}</p>}
      {d && (d.total.runs && !d.total.cost && d.total.unpriced ? <><p className="big">{num(d.total.input + d.total.output)} tokens</p><p className="muted">{num(d.total.input)} read and {num(d.total.output)} written. Codex and Gemini give no price for them.</p></> : d.total.runs ? <><p className="big">About {price(d.total.cost)}</p><p className="muted">{key ? 'An estimate of what Anthropic bills for this.' : 'What this would cost at API prices. You do not pay it on a plan, but it shows what uses the most.'}{d.total.unpriced > 0 && ' Codex and Gemini give no price, so only their tokens are counted.'}</p></> : <p className="muted">Nothing used in this period. A run is added when it ends.</p>)}</section>
    {d && <TokensSaved v={d.saved} set={set.data} span={['today', 'in the last 7 days', 'in the last 30 days', 'yet'][days]} />}
    {d && d.total.runs > 0 && <><TokenPart days={days} game={game} model={(id) => all.find((m) => m.id === id)?.name ?? id} sample={exampleOn()} />
      <UsageTable title="By agent" first="Agent" rows={d.agents.map(named)} unpriced={d.total.unpriced > 0} />
      {d.tasks.length > 0 && <UsageTable title="Work that used the most" first="Work" rows={d.tasks} unpriced={d.total.unpriced > 0} link={game ? (r) => `#agents/${r.id}` : undefined} />}
      {!game && d.games.length > 1 && <UsageTable title="By game" first="Game" rows={d.games} unpriced={d.total.unpriced > 0} />}</>}
  </div></div>;
}

// ------------------------------------------------------------------ library
type LibItem = GameItem & { glb?: string; /** Its first picture shows just the 3D model. */ still?: boolean; /** Who made it, when it came from somebody else. */ by?: string; /** The owner picked its thumbnail. */ chosen?: boolean };
const cover = (item: string, picture: string) => api('/library/cover', { item, picture: decodeURIComponent(picture.split('/').pop()!) });
type Lib = { styles: Style[]; models: SavedModel[]; studies: Study[] };
const LIBS = [['game', 'This game'], ['saved', 'Saved'], ['friends', 'Shared with me'], ['public', 'Public']] as const;
const plain = (t: string) => t.replace(/[*`#]+/g, '').replace(/^\s*[-•]\s+/gm, '').replace(/\s+/g, ' ').trim();
/** Every word has to be there, in any order. */
const fits = (find: string, ...texts: (string | undefined)[]) => { const t = texts.join(' ').toLowerCase(); return find.toLowerCase().split(/\s+/).every((w) => t.includes(w)); };
const fitsShared = (find: string) => (x: Shared) => fits(find, x.name, x.about, x.by, ...(x.tags ?? []), ...(x.to ?? []).map((p) => p.name));
/** Three pages of the same kind of card: what is in this game, what the owner kept for every game, and what others shared. */
function LibraryPage({ page, item, s, online, ask }: { ask: (text: string) => void; page: string | null; item: string | null; s: State | null; /** There is a sharing service. */ online: boolean }) {
  const libs = LIBS.filter(([x]) => online || (x !== 'friends' && x !== 'public')), at = libs.find(([x]) => x === page)?.[0] ?? (s ? 'game' : 'saved'), [find, setFind] = useState(''), picks = usePicks(at === 'game' ? `game ${s?.game.id}` : at); // what is typed stays while going from page to page
  const none = find.trim() && <p className="muted">Nothing here matches "{find.trim()}". Look in {libs.filter(([x]) => x !== at).map(([x, l], i) => <Fragment key={x}>{i > 0 && ', '}<a href={`#library/${x}`}>{l}</a></Fragment>)}.</p>;
  return <div className="scroll library">{!item && <header><div className="lib-head"><h1>Library</h1><input className="find" type="search" aria-label="Search the library" placeholder="Search the library" value={find} onChange={(e) => setFind(e.target.value)} /></div><nav className="tabs" aria-label="Library pages">{libs.map(([x, l]) => <a key={x} href={`#library/${x}`} aria-current={x === at ? 'page' : undefined}>{l}</a>)}</nav></header>}
    {at === 'game' ? s ? <GameLibrary key={s.game.id} s={s} open={item} {...{ find, none, picks, ask }} /> : <div className="empty"><p>Start a game first. Its models show up here.</p></div> : at === 'saved' ? <SavedLibrary s={looking() ? null : s} open={item} {...{ find, none, picks, online }} /> : at === 'friends' ? <FriendsLibrary key={item} open={item} {...{ find, none, picks }} /> : <PublicLibrary open={item} {...{ find, none, picks }} />}</div>;
}
/** A part of a library page under a heading that folds it away. It stays the way you left it. */
function Fold({ id, title, count, show, picks, list = [], children }: { picks?: Picks; /** What a click on "Select all" ticks. */ list?: Pick[]; id: string; title: string; count?: number; /** Open whatever was chosen, while searching. */ show?: boolean; children: ReactNode }) {
  const key = `fold-${id}`, [shut, setShut] = useState(() => localStorage.getItem(key) === '1'), open = show || !shut;
  return <section className="fold"><div className="fold-head"><h2><button aria-expanded={open} disabled={show} onClick={() => { localStorage.setItem(key, shut ? '0' : '1'); setShut(!shut); }}><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>{title}{count !== undefined && <span className="muted">{count}</span>}</button></h2>{open && picks && <TickAll picks={picks} list={list} of={title} />}</div>{open && children}</section>;
}
/** A model nobody drew yet: the app makes a picture of it as soon as its card is on screen. Until then it shows another one, if there is any. */
function Drawn({ x }: { x: LibItem }) {
  const box = useRef<HTMLDivElement & HTMLImageElement>(null), near = useRef(false), [src, setSrc] = useState(''), [no, setNo] = useState(false), { key, glb } = x;
  useEffect(() => {
    if (!key || !glb) return; let on = true;
    const o = new IntersectionObserver(([e]) => { near.current = e.isIntersecting; if (near.current) import('./picture.ts').then((m) => m.pictureOf(key, glb, () => on && near.current)).then((p) => { if (on && p) { setSrc(p); o.disconnect(); } }).catch(() => { if (on) { setNo(true); o.disconnect(); } }); }, { rootMargin: '300px' });
    o.observe(box.current!); return () => { on = false; o.disconnect(); };
  }, [key, glb]);
  return src ? <img src={src} alt="" /> : x.pictures[0] ? <img src={x.pictures[0]} alt="" loading="lazy" ref={box} /> : <div className="noshot" ref={box}>{!key || !glb ? 'No picture yet' : no ? 'No picture could be made' : 'Making a picture…'}</div>;
}
type Search = { find: string; /** Shown when nothing matches. */ none: ReactNode; picks: Picks };
const asPick = ({ id, name }: { id: string; name: string }): Pick => ({ id, name });
function Grid({ items, base, empty, act, find, none, picks }: Search & { items: LibItem[]; base: string; empty: ReactNode; act?: (x: LibItem) => ReactNode }) {
  const hit = items.filter((x) => fits(find, x.name, x.about, x.by, ...(x.tags ?? [])));
  if (!items.length) return none ? <>{none}</> : <div className="empty">{empty}</div>;
  return <>{([['model', 'Models'], ['style', 'Design choices']] as const).map(([kind, title]) => { const l = hit.filter((x) => x.kind === kind); return l.length > 0 && <Fold key={kind} id={`${base}-${kind}`} title={title} count={l.length} show={!!find.trim()} picks={picks} list={l.map(asPick)}><div className="cards">{l.map((x) => <div key={x.id} className={`card ${picks.now.on.has(x.id) ? 'on' : ''}`}><Tick picks={picks} p={asPick(x)} /><a href={`#library/${base}/${encodeURIComponent(x.id)}`}>
      {x.pictures[0] && !(x.draw && !x.chosen) ? <img src={x.pictures[0]} alt="" loading="lazy" /> : kind === 'model' ? <Drawn x={x} /> : <div className="excerpt" aria-hidden="true">{plain(x.guide.replace(/^#+ .*$/gm, '')).trim().slice(0, 260)}</div>}
      <div className="card-body"><h3>{x.name}</h3>{x.about && <p className="line">{plain(x.about)}</p>}</div></a>{act && <div className="card-act">{act(x)}</div>}</div>)}</div></Fold>; })}
    {!hit.length && none}</>;
}
/** One thing, opened from its card. */
function LibraryItem({ x, base, children, how, choose }: { x: LibItem; base: string; children: ReactNode; how: string; /** Makes a picture the thumbnail. */ choose?: (picture: string) => Promise<unknown> }) {
  const a = useAct(), [big, setBig] = useState(0), pic = x.pictures[big] ?? x.pictures[0], [look, set3d] = useState<boolean | null>(null), threeD = look ?? (!!x.glb && (x.pictures.length < 2 || !!x.still || (!!x.draw && !x.chosen))); // a picture of the 3D model says less than the model
  return <article className="lib-item"><Back to={`library/${base}`} name={LIBS.find(([k]) => k === base)![1]} />
    <header><div><p className="status">{x.kind === 'model' ? '3D model' : 'Design choice'}</p><h1>{x.name}</h1></div>{children}</header>
    <div className={pic || x.glb ? 'lib-main' : ''}>{(pic || x.glb) && <div className="lib-look"><div className="lib-big">{x.glb && threeD ? <Suspense fallback={<p className="viewer-msg">Loading…</p>}><Viewer url={x.glb} /></Suspense> : <BigPic src={pic} all={x.pictures} alt={`${x.name}, picture ${big + 1}`} />}</div>
        {x.pictures.length + (x.glb ? 1 : 0) > 1 && <div className="thumbs">{x.glb && <button aria-pressed={threeD} onClick={() => set3d(true)}>3D view</button>}{x.pictures.map((p, i) => <button key={p} aria-label={`Picture ${i + 1}`} aria-pressed={!threeD && i === big} onClick={() => { set3d(false); setBig(i); }}><img src={p} alt="" /></button>)}</div>}
        {choose && x.pictures.length > 1 && (threeD && x.glb ? <p className="muted small">To choose the thumbnail, click one of the pictures.</p> : big === 0 ? <p className="muted small">This picture is the thumbnail.</p> : <div className="row"><button disabled={a.busy} onClick={() => a.act(async () => { await choose(pic); setBig(0); })}>Use as thumbnail</button></div>)}{a.note}</div>}
      <div className="lib-about"><h2>Description</h2>{x.about ? <Rich text={x.about} /> : <p className="muted">No description yet.</p>}
        {!!x.tags?.length && <><h2>Tags</h2><ul className="tags">{x.tags.map((t) => <li key={t}>{t}</li>)}</ul></>}
        {x.kind === 'style' && <p className="muted small">Followed by the {x.roles.map((r) => ROLE[r]).join(' and the ')}{x.careful ? ', who thinks much longer on this work' : ''}.</p>}</div></div>
    {x.guide && <section className="guide"><h2>{how}</h2><Rich text={x.guide} /></section>}</article>;
}
function GameLibrary({ s, open, find, none, picks, ask }: Search & { ask: (text: string) => void; s: State; open: string | null }) {
  const v = looking(), copying = useCopying(), id = s.game.id, lib = useLoad<GameItem[]>(() => api(`/games/${id}/library`), id), a = useAct(), stamp = `${s.tasks.filter((t) => t.status === 'approved').length}/${s.decisions.map((d) => d.id)}`;
  useEffect(() => { lib.reload(); }, [stamp]); useStream((k) => { if (k === 'library' || k === 'open') lib.reload(); });
  useEffect(() => { if (lib.data?.find((i) => i.id === open)?.draw) lib.reload(); }, [open]); // its card may have drawn it a moment ago
  if (lib.error && !(v && lib.data)) return <p className="error">{lib.error}</p>; if (!lib.data) return v && <p className="muted">Getting the list from {v.name}'s PC. The first time can take a minute…</p>;
  const items: LibItem[] = lib.data.map((x) => x.kind === 'model' ? { ...x, glb: glbOf(`/games/${id}/models/${encodeURIComponent(x.id.slice(6))}.glb`), still: x.pictures[0]?.startsWith('/shots/model-') } : x), x = items.find((i) => i.id === open), ticked = items.filter((i) => picks.now.on.has(i.id));
  const keep = (i: LibItem, main = false) => i.saved ? <a href={`#library/saved/${i.saved}`}>{v ? 'In your library' : 'Saved'}</a> : copying && v && copying.friend === v.friend && copying.game === v.game && copying.item === i.id ? <button className={main ? 'primary' : ''} disabled>Copying, {mb(copying.done)} of {mb(copying.of)}</button> : <button className={main ? 'primary' : ''} aria-label={v ? `Copy ${i.name} to my library` : `Save ${i.name}`} disabled={a.busy} onClick={() => a.act(async () => { await api(`/games/${id}/library/save`, { item: i.id }); await lib.reload(); })}>{v ? 'Copy to my library' : <>Save{main && ' for any game'}</>}</button>;
  if (open && !x) return <div className="empty"><p>This is no longer in the game.</p><Back to="library/game" name="This game" /></div>;
  if (x) return <LibraryItem key={x.id} x={x} base="game" how="How it was made"><div className="stack-end">{keep(x, true)}{v && <button onClick={() => ask(`Add the model "${x.name}" (${x.id}) from ${v.name}'s game ${v.gameName} to our game.`)}>Ask my orchestrator to use it</button>}{a.note}</div></LibraryItem>;
  return <><p className="muted">{v ? `Copy a model and it is yours to use in any game, from Saved. ${v.name} made these or had them made, so ask first if you plan to publish one.` : `The models you approved for ${s.game.name}. Save the ones you want to use in other games.`}</p>{a.note}<Grid {...{ items, find, none, picks }} base="game" act={(i) => keep(i)} empty={<><h2>Nothing here yet</h2><p>{v ? `${v.gameName} has no approved models yet.` : 'Models show up here once you approve them in Review.'}</p></>} />{v && <TheirSounds game={id} find={find} ask={ask} />}
    <PickBar picks={picks} count={ticked.length} none={v ? 'In your library already.' : 'Saved already.'} acts={[{ label: v ? 'Copy to my library' : 'Save', main: true, of: ticked.filter((i) => !i.saved).map(asPick), doing: 'Saving', done: (n) => `Saved ${n}. You find ${n > 1 ? 'them' : 'it'} under Saved.`, each: (item) => api(`/games/${id}/library/save`, { item }) }]} /></>;
}
function SavedLibrary({ s, open, find, none, picks, online }: Search & { s: State | null; open: string | null; online: boolean }) {
  const lib = useLoad<Lib>(() => api('/styles'), 'styles'), [adding, setAdding] = useState<'' | 'learn' | 'write'>(''); useStream((k) => { if (k === 'library' || k === 'open') lib.reload(); });
  if (lib.error) return <p className="error">{lib.error}</p>; if (!lib.data) return null; const { models, styles, studies } = lib.data;
  const items: LibItem[] = [...models.map((m): LibItem => ({ id: `model-${m.id}`, kind: 'model', name: m.name, about: m.about, guide: m.how, pictures: m.pictures.map((p) => pic(`/models/${m.id}/${p}`)), roles: [], careful: false, saved: null, tags: m.tags, key: m.key, glb: glbOf(`/models/${m.id}.glb`), draw: !m.drawn && !(m.share && m.pictures.length), chosen: !!m.cover, still: !!m.drawn && m.pictures[0] === m.drawn })),
    ...styles.map((x): LibItem => ({ id: `style-${x.id}`, kind: 'style', name: x.name, about: x.about, guide: x.guide, pictures: x.pictures.map((p) => `/styles/${x.id}/${p}`), roles: x.roles, careful: x.careful, saved: null, by: x.by }))];
  const ticked = items.filter((x) => picks.now.on.has(x.id));
  const show = (id?: string) => { setAdding(''); goTo(id ? `library/saved/style-${id}` : 'library/saved'); };
  if (open) {
    const x = items.find((i) => i.id === open), m = models.find((k) => `model-${k.id}` === open), st = styles.find((k) => `style-${k.id}` === open);
    return x ? <SavedItem key={x.id} {...{ x, m, st, s }} reload={lib.reload} /> : <div className="empty"><p>This is no longer in your library.</p><Back to="library/saved" name="Saved" /></div>;
  }
  if (adding) return adding === 'learn' ? <LearnForm here={s?.game.id} done={() => show()} /> : <StyleForm done={show} />;
  return <><div className="lib-top"><p className="muted">Yours to use in any game. The orchestrator knows about all of these and picks one when it fits.</p><div className="row"><button onClick={() => setAdding('learn')}>Learn from a project</button><button onClick={() => setAdding('write')}>Write a design choice</button></div></div>
    {studies.map((x) => <div key={x.id} className="study"><p className="status"><span className={`dot ${x.error ? 'failed' : 'running'}`} />{x.error ? 'Could not learn this' : 'Learning'}</p><strong>{x.about}</strong><p className={x.error ? 'error small' : 'muted small'}>{x.error ?? x.line}</p><button onClick={() => api(`/styles/study/${x.id}/end`, {}).catch(() => {})}>{x.error ? 'Clear' : 'Stop'}</button></div>)}
    <Grid {...{ items, find, none, picks }} base="saved" empty={<><h2>Nothing saved yet</h2><p>Save a model from This game, let an agent learn how something is made in a project you already have, or write it down yourself.</p></>} />
    <PickBar picks={picks} count={ticked.length} none="" more={online ? 'Share' : undefined} panel={(close) => <ShareMany items={ticked} picks={picks} close={close} />} acts={[
      ...s ? [{ label: `Add to ${s.game.name}`, main: true, of: ticked.filter((x) => x.kind === 'model').map(asPick), doing: 'Adding', done: (n: number) => `Added ${n} to ${s.game.name}.`, all: async (ids: string[]) => { const { failed } = await api<{ failed: Record<string, string> }>(`/games/${s.game.id}/library/use-many`, { items: ids.map((i) => i.slice(6)) }); return Object.fromEntries(Object.entries(failed).map(([i, why]) => [`model-${i}`, why])); } }] : [],
      { label: 'Remove', danger: true, sure: 'These leave your library. Your games stay as they are:', of: ticked.map(asPick), doing: 'Removing', done: (n) => `Removed ${n}.`, each: (i) => api(i.startsWith('model-') ? '/models/remove' : '/styles/remove', { id: i.slice(6) }) }]} /></>;
}
function SavedItem({ x, m, st, s, reload }: { reload: () => Promise<void>; x: LibItem; m?: SavedModel; st?: Style; s: State | null }) {
  const [mode, setMode] = useState<'' | 'edit' | 'remove' | 'share'>(''), [added, setAdded] = useState(''), [v, setV] = useState({ name: x.name, about: x.about, how: x.guide, tags: (x.tags ?? []).join(', ') }), a = useAct(), at = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (mode !== 'share') return; const off = (e: PointerEvent) => { if (!at.current?.contains(e.target as Node)) setMode(''); }, key = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { setMode(''); at.current?.querySelector<HTMLElement>('[aria-expanded]')?.focus(); } };
    addEventListener('pointerdown', off); addEventListener('keydown', key); return () => { removeEventListener('pointerdown', off); removeEventListener('keydown', key); };
  }, [mode]);
  // Whoever sees it on the public page needs a picture too, so it is there before it can be shared.
  const bare = !!m && !!x.draw, [none, setNone] = useState(false); useEffect(() => { if (bare) import('./picture.ts').then((p) => p.pictureOf(x.key!, x.glb!, () => true)).then(reload).catch(() => {}).finally(() => setNone(true)); }, [bare]);
  if (mode === 'edit' && st) return <StyleForm s={st} done={() => setMode('')} />;
  if (mode === 'edit') return <form className="new-game wide" onSubmit={(e) => { e.preventDefault(); a.act(async () => { await api('/models', { id: m!.id, ...v, tags: v.tags.split(',') }); setMode(''); }); }}><h1>Edit model</h1>
    <div className="field"><label htmlFor="mn">Name</label><input id="mn" value={v.name} maxLength={80} onChange={(e) => setV({ ...v, name: e.target.value })} /></div><div className="field"><label htmlFor="ma">Description</label><textarea id="ma" rows={6} maxLength={2000} value={v.about} onChange={(e) => setV({ ...v, about: e.target.value })} /></div><div className="field"><label htmlFor="mt">Tags</label><input id="mt" value={v.tags} maxLength={400} placeholder="car, sedan, red, vehicle" onChange={(e) => setV({ ...v, tags: e.target.value })} /><p className="muted small">Words to find it by, with commas between them. Up to 12.</p></div><div className="field"><label htmlFor="mh">How it is made</label><textarea id="mh" rows={14} maxLength={20000} value={v.how} onChange={(e) => setV({ ...v, how: e.target.value })} /></div>
    {a.note}<div className="row"><button className="primary" disabled={a.busy || !v.name.trim()}>Save</button><button type="button" onClick={() => setMode('')}>Cancel</button></div></form>;
  return <LibraryItem x={x} base="saved" how="How it is made" choose={(p) => cover(x.id, p)}><div className="stack-end">
    {mode === 'remove' ? <><div className="row"><button className="danger" disabled={a.busy} onClick={() => a.act(async () => { const next = goLater(); await api(m ? '/models/remove' : '/styles/remove', { id: (m ?? st)!.id }); next('library/saved'); })}>Remove from library</button><button onClick={() => setMode('')}>Keep it</button></div><p className="muted small">Your games stay as they are.</p></>
      : <div className="share-at" ref={at}><div className="row">{m && s && <button className="primary" disabled={a.busy || !!added} onClick={() => a.act(async () => { setAdded((await api(`/games/${s.game.id}/library/use`, { item: m.id })).file); })}>{added ? 'Added' : `Add to ${s.game.name}`}</button>}<button onClick={() => { setV({ name: x.name, about: x.about, how: x.guide, tags: (x.tags ?? []).join(', ') }); setMode('edit'); }}>Edit</button><button aria-expanded={mode === 'share'} onClick={() => setMode(mode === 'share' ? '' : 'share')}>Share</button><button className="danger-quiet" onClick={() => setMode('remove')}>Remove</button></div>{mode === 'share' && <SharePanel x={x} wait={bare && !none} close={() => setMode('')} />}</div>}
    {m && (!mode || mode === 'share') && (m.editable.length ? <div className="row"><span className="muted">Saved with its editable {m.editable.map((e) => e === 'blend' ? 'Blender' : 'Vertex Forge').join(' and ')} file.</span><button className="quiet" disabled={a.busy} onClick={() => a.act(() => api('/models/show', { id: m.id }))}>Show the file</button></div> : <p className="muted">Only the finished model was saved. Its editable file was not in the game.</p>)}
    {added && <p className="ok">It is in {s?.game.name} now, called {added}.</p>}{st && (!mode || mode === 'share') && <p className="muted small">To use it, tell the orchestrator to follow "{x.name}".</p>}{a.note}</div></LibraryItem>;
}
const mb = (n: number) => n < 1e5 ? `${Math.max(1, Math.round(n / 1e3))} KB` : `${(n / 1e6).toFixed(1)} MB`;
const SHARED: Record<Shared['status'], [string, string]> = { pending: ['Waiting for approval', 'review'], approved: ['Approved', 'approved'], direct: ['Shared with friends', 'approved'], denied: ['Denied', 'denied'], removed: ['Removed', 'denied'] };
const useShares = () => { const l = useLoad<Shares>(() => api('/shares'), 'shares'); useStream((k) => { if (k === 'shares' || k === 'open') l.reload(); }); return l; };
const libItem = (x: Shared): LibItem => ({ id: x.id, kind: x.kind, name: x.name, about: x.about, guide: x.guide, pictures: x.files.filter((f) => /^picture/.test(f.name)).map((f) => `/shared/${x.id}/${f.name}`), roles: x.roles ?? [], careful: !!x.careful, saved: null, tags: x.tags, ...(x.kind === 'model' && { glb: `/shared/${x.id}/model.glb`, key: x.files.find((f) => f.name === 'model.glb')?.sha256.slice(0, 20) }) });
const ShareStatus = ({ x }: { x: Shared }) => <p className="status"><span className={`dot ${SHARED[x.status][1]}`} />{SHARED[x.status][0]}</p>;
/** Why an admin said no, for the one who shared it. */
const Reason = ({ x }: { x: Shared }) => x.note ? <div className="reason"><strong>{x.status === 'approved' ? 'Note from the admin' : 'Reason'}</strong><p>{x.note}</p></div> : null;
function TakeBack({ x, done }: { x: Shared; done?: () => void }) {
  const [sure, setSure] = useState(false), a = useAct();
  return <><div className="row">{sure ? <><button className="danger" disabled={a.busy} onClick={() => a.act(async () => { await api('/shares/take-back', { id: x.id }); done?.(); })}>Take it back</button><button onClick={() => setSure(false)}>Leave it shared</button></> : <button className="danger-quiet" onClick={() => setSure(true)}>Take back</button>}</div>{a.note}</>;
}
/** Sharing one saved thing: what goes along, then how it went. */
function SharePanel({ x: it, wait, close }: { /** Its picture is still being made. */ wait: boolean; x: LibItem; close: () => void }) {
  const item = it.id, l = useShares(), a = useAct(), parcel = useLoad<Parcel>(() => api(`/shares/parcel?item=${encodeURIComponent(item)}`), `${item} ${it.pictures.length}`), [again, setAgain] = useState(false), [to, setTo] = useState<'all' | 'friend'>('all');
  if (l.error || parcel.error) return <div className="share-box"><p className="error">{parcel.error || l.error}</p><button onClick={close}>Close</button></div>; if (!l.data || !parcel.data) return null;
  const { sending, mine, signedIn } = l.data, p = parcel.data, these = mine.filter((x) => x.ref?.replace(/@\d+$/, '') === item), last = these.find((x) => !x.direct), sent = these.find((x) => x.status === 'direct'), now = sending?.item === item ? sending : null;
  const personal = p.personal.length > 0 && <div className="reason"><strong>Check the text first</strong><p>It mentions {p.personal.map((x, i) => <span key={x}>{i > 0 && ', '}<code>{x}</code></span>)}. Use Edit to take out what others should not see.</p></div>;
  const body = () => {
    if (!signedIn) return <><p>Sign in with GitHub or Discord first, so people can see who made it.</p><div className="row"><a className="btn primary" href="#settings/accounts">Open Settings</a><button onClick={close}>Cancel</button></div></>;
    if (now?.error) return <><p className="error" role="alert">It was not shared. {now.error}</p><div className="row"><button onClick={() => a.act(() => api('/shares/clear', {}))}>OK</button></div></>;
    if (now) return <><p role="status">{now.person ? `Sending to ${now.person}:` : 'Sending'} {mb(now.sent)} of {mb(now.total)}</p><progress max={now.total} value={now.sent} aria-label="Sent" /></>;
    if (to === 'friend') return <><p>Only they can see it, with your name, and they may use and change it. Nobody checks it first. Only share what you made yourself or are allowed to give away.</p><FriendForm item={item} size={p.bytes} wait={wait} handled={l.data!.friends} last={sent} />{personal}<button onClick={close}>Close</button></>;
    if (last && !again) return <><ShareStatus x={last} /><Reason x={last} />{last.status === 'denied' || last.status === 'removed' ? <div className="row"><button className="primary" onClick={() => setAgain(true)}>Share again</button><button onClick={close}>Close</button></div> : <><p className="muted">{last.status === 'pending' ? 'Only you and the admins can see it.' : 'An admin approved it.'}</p><TakeBack x={last} /><button onClick={close}>Close</button></>}</>;
    return <><p>An admin looks at it first. If it is approved, everyone can see it with your name, and use and change it. Only share what you made yourself or are allowed to give away.</p>
      {it.pictures.length > 0 && <div className="field"><span className="lbl">{it.pictures.length > 1 ? 'Choose the thumbnail' : 'Thumbnail'}</span><div className="thumbs">{[...it.pictures].sort().map((p, i) => <button key={p} aria-label={`Picture ${i + 1}`} aria-pressed={p === it.pictures[0]} disabled={a.busy} onClick={() => p !== it.pictures[0] && a.act(() => cover(item, p))}><img src={p} alt="" /></button>)}</div></div>}
      <ul className="parcel">{p.files.map((f) => <li key={f.label}><span>{f.label}</span><span className="muted">{mb(f.size)}</span></li>)}<li><span>Name, description and how it is made</span><span className="muted">Text</span></li></ul>
      {p.files.some((f) => f.label.startsWith('Editable')) && <p className="muted small">An editable file can contain names of folders on your PC.</p>}
      {personal}
      <div className="row"><button className="primary" disabled={a.busy || wait} onClick={() => a.act(async () => { await api('/shares', { item }); setAgain(false); })}>{wait ? 'Making its picture…' : `Share ${mb(p.bytes)}`}</button><button onClick={close}>Cancel</button></div></>;
  };
  return <section className="share-box" aria-label="Share"><h2>Share</h2>{signedIn && !now && <div className="seg" role="group" aria-label="Share with"><button aria-pressed={to === 'all'} onClick={() => setTo('all')}>Everyone</button><button aria-pressed={to === 'friend'} onClick={() => setTo('friend')}>A friend</button></div>}{it.by && <p className="muted small">You got this from {it.by}.</p>}{body()}{a.note}</section>;
}
/** Sharing several saved things, one after the other. What cannot go is said before anything is sent. */
function ShareMany({ items, picks, close }: { items: LibItem[]; picks: Picks; close: () => void }) {
  const l = useShares(), [to, setTo] = useState<'all' | 'friend'>('all'), key = items.map((x) => x.id).join(' ');
  const sizes = useLoad<Record<string, { p?: Parcel; why?: string }>>(async () => { const r: Record<string, { p?: Parcel; why?: string }> = {}; for (const x of items) try { r[x.id] = { p: await api<Parcel>(`/shares/parcel?item=${encodeURIComponent(x.id)}`) }; } catch (e: any) { r[x.id] = { why: e.message }; } return r; }, key);
  if (l.error) return <><p className="error">{l.error}</p><div className="row"><button onClick={close}>Close</button></div></>; if (!l.data || !sizes.data) return <p className="muted" role="status">Looking at what would be sent…</p>;
  const { signedIn, friends, mine } = l.data, d = sizes.data, of = (x: Shared) => x.ref?.replace(/@\d+$/, ''), able = items.filter((x) => d[x.id]?.p), stuck = items.filter((x) => d[x.id]?.why), personal = able.filter((x) => d[x.id].p!.personal.length);
  const bytes = (list: LibItem[]) => mb(list.reduce((n, x) => n + d[x.id].p!.bytes, 0)), names = (list: LibItem[]) => list.map((x) => x.name).join(', ');
  if (!signedIn) return <><p>Sign in with GitHub or Discord first, so people can see who made it.</p><div className="row"><a className="btn primary" href="#settings/accounts">Open Settings</a><button onClick={close}>Cancel</button></div></>;
  const there = able.filter((x) => mine.some((m) => !m.direct && of(m) === x.id && (m.status === 'pending' || m.status === 'approved'))), all = able.filter((x) => !there.includes(x));
  const send = (list: LibItem[], person?: Person) => { close(); picks.run({ label: 'Share', of: list.map(asPick), doing: person ? `Sending to ${person.name}:` : 'Sending', done: (n) => person ? `${person.name} has ${n} more now.` : `Shared ${n}. An admin looks at ${n > 1 ? 'them' : 'it'} next.`, each: async (item) => {
    const x = list.find((i) => i.id === item)!; if (x.glb && x.key && x.draw) await import('./picture.ts').then((m) => m.pictureOf(x.key!, x.glb!, () => true)).catch(() => {}); // whoever sees it needs a picture too
    await api('/shares', { item, wait: true, ...(person && { person: { id: person.id, name: person.name } }) }); } }); };
  return <><div className="row"><h2>Share {items.length}</h2><div className="seg" role="group" aria-label="Share with"><button aria-pressed={to === 'all'} onClick={() => setTo('all')}>Everyone</button><button aria-pressed={to === 'friend'} onClick={() => setTo('friend')}>A friend</button></div></div>
    <p>{to === 'all' ? 'An admin looks at each one first. What is approved, everyone can see with your name, and use and change.' : 'Only they can see them, with your name, and they may use and change them. Nobody checks them first.'} Only share what you made yourself or are allowed to give away. Each goes with the thumbnail it has now.</p>
    {[...new Set(stuck.map((x) => d[x.id].why!))].map((why) => <p key={why} className="error">{names(stuck.filter((x) => d[x.id].why === why))}: {why}</p>)}
    {to === 'all' && there.length > 0 && <p className="muted">Shared already, so not sent again: {names(there)}.</p>}
    {personal.length > 0 && <div className="reason"><strong>Check the text first</strong><p>{personal.map((x, i) => <span key={x.id}>{i > 0 && ', '}{x.name} mentions {d[x.id].p!.personal.map((t, j) => <span key={t}>{j > 0 && ', '}<code>{t}</code></span>)}</span>)}. Open it and use Edit to take out what others should not see.</p></div>}
    {able.some((x) => d[x.id].p!.files.some((f) => f.label.startsWith('Editable'))) && <p className="muted small">An editable file can contain names of folders on your PC.</p>}
    {to === 'friend' ? friends ? <FindFriend act={(p) => { const list = able.filter((x) => !mine.some((m) => m.status === 'direct' && of(m) === x.id && m.to?.some((t) => t.id === p.id))); return list.length ? <button className="primary" onClick={() => send(list, p)}>Share {list.length} ({bytes(list)})</button> : <span className="muted">{able.length ? 'Has them' : 'Nothing to send'}</span>; }} /> : <p>Sharing with friends is not online yet.</p> : null}
    <div className="row">{to === 'all' && all.length > 0 && <button className="primary" onClick={() => send(all)}>Share {all.length} ({bytes(all)})</button>}<button onClick={close}>Cancel</button></div></>;
}
/** An admin's look at something somebody shared. */
function Verdict({ x }: { x: Shared }) {
  const up = x.status !== 'pending', [deny, setDeny] = useState(false), [note, setNote] = useState(''), a = useAct(), say = (verdict: 'approve' | 'deny' | 'keep') => a.act(async () => { await api('/shares/decide', { id: x.id, verdict, note: verdict === 'deny' ? note : '' }); if (location.hash === `#library/public/${x.id}`) goTo('library/public'); });
  if (deny) return <form className="share-box" onSubmit={(e) => { e.preventDefault(); say('deny'); }}><div className="field"><label htmlFor="why">{up ? 'Why are you taking it down?' : 'Why not?'}</label><textarea id="why" rows={4} maxLength={500} autoFocus value={note} placeholder={up ? 'It copies somebody else\'s model' : 'The wheels are missing in the 3D view'} onChange={(e) => setNote(e.target.value)} /></div><p className="muted small">{x.by} will see this reason. The files are deleted from the sharing service.{up && ' Copies people already saved stay with them.'}</p><div className="row"><button className="danger" disabled={a.busy || !note.trim()}>{up ? 'Take down' : 'Deny'}</button><button type="button" onClick={() => setDeny(false)}>Cancel</button></div>{a.note}</form>;
  return <><div className="row">{!up && <button className="primary" disabled={a.busy} onClick={() => say('approve')}>Approve</button>}<button className="danger-quiet" disabled={a.busy} onClick={() => setDeny(true)}>{up ? 'Take down…' : 'Deny…'}</button>{!!x.reports?.length && <button disabled={a.busy} onClick={() => say('keep')}>Nothing wrong</button>}</div>{x.kind === 'model' && <div className="row"><button className="quiet" disabled={a.busy} onClick={() => a.act(() => api('/shares/source', { id: x.id }))}>Show the editable file</button></div>}{a.note}</>;
}
const VIA = { github: 'GitHub', discord: 'Discord' };
/** Says what is wrong with something somebody shared, so that an admin looks at it. */
function Report({ x }: { x: Shared }) {
  const [open, setOpen] = useState(false), [note, setNote] = useState(''), [done, setDone] = useState(false), a = useAct();
  if (done) return <p className="muted small" role="status">Reported. An admin will look at it.</p>; if (!open) return <div><button className="quiet" onClick={() => setOpen(true)}>Report…</button></div>;
  return <form className="share-box" onSubmit={(e) => { e.preventDefault(); a.act(async () => { await api('/shares/report', { id: x.id, note }); setDone(true); }); }}><div className="field"><label htmlFor="rep">What is wrong with it?</label><textarea id="rep" rows={3} maxLength={500} autoFocus value={note} placeholder="It is a copy of my model" onChange={(e) => setNote(e.target.value)} /></div><p className="muted small">An admin sees this with your name. {x.direct !== undefined || !x.by ? '' : `${x.by} does not.`}</p><div className="row"><button className="danger" disabled={a.busy || !note.trim()}>Report</button><button type="button" onClick={() => setOpen(false)}>Cancel</button></div>{a.note}</form>;
}
/** Copies something shared into the owner's own library. */
function Keep({ x }: { x: Shared }) {
  const a = useAct(), [to, setTo] = useState(x.saved ?? '');
  return <>{to || x.saved ? <p className="ok">In your library. <a href={`#library/saved/${to || x.saved}`}>Open it</a></p> : <div className="row"><button className="primary" disabled={a.busy} onClick={() => a.act(async () => { setTo((await api('/shares/keep', { id: x.id })).saved); })}>{a.busy ? 'Saving…' : 'Save to my library'}</button><span className="muted small">{mb(x.bytes)}</span></div>}{a.note}</>;
}
const gone = (x: Shared) => x.status === 'denied' || x.status === 'removed';
/** With the thing itself, because the public page does not keep showing everything that was ticked on it. */
const sharedPicks = (l: Shared[]) => l.filter((x) => !gone(x)).map((x): Pick => ({ id: x.id, name: x.name, x }));
const cards = (base: 'public' | 'friends', picks: Picks, list: Shared[], line: (x: Shared) => ReactNode) => <div className="cards">{list.map((x) => { const it = libItem(x), away = gone(x), pic = away ? undefined : it.pictures[0]; return <div key={x.id} className={`card ${picks.now.on.has(x.id) ? 'on' : ''}`}>{!away && <Tick picks={picks} p={sharedPicks([x])[0]} />}<a href={`#library/${base}/${x.id}`}>{pic ? <img src={pic} alt="" loading="lazy" /> : it.glb && !away ? <Drawn x={it} /> : x.kind === 'style' && !away && x.guide ? <div className="excerpt" aria-hidden="true">{plain(x.guide.replace(/^#+ .*$/gm, '')).trim().slice(0, 260)}</div> : <div className="noshot">{x.kind === 'model' ? '3D model' : 'Design choice'}</div>}<div className="card-body"><h3>{x.name}</h3>{line(x)}</div></a></div>; })}</div>;
const By = ({ x }: { x: Shared }) => <p className="line">By {x.by}</p>;
const SAVING = { doing: 'Saving', done: (n: number) => `Saved ${n} to your library.`, each: (id: string) => api('/shares/keep', { id }) };
/** Everything admins approved, for everybody. More comes when asked. */
function usePublic(find: string) {
  const [asked, setAsked] = useState(find.trim()), [kind, setKind] = useState(''), [more, setMore] = useState<PublicPage[]>([]), a = useAct();
  useEffect(() => { const t = setTimeout(() => setAsked(find.trim()), 350); return () => clearTimeout(t); }, [find]);
  const get = (before: string) => api<PublicPage>(`/public?${new URLSearchParams({ find: asked, kind, before })}`), key = `${asked} ${kind}`, l = useLoad<PublicPage>(() => get(''), key); useEffect(() => setMore([]), [key]);
  useStream((k) => { if (k === 'shares' || k === 'open') { setMore([]); l.reload(); } });
  const last = more.at(-1) ?? l.data, list = [l.data, ...more].flatMap((p) => p?.items ?? []), items = [...new Map(list.map((x) => [x.id, x])).values()];
  return { kind, setKind, asked, l, items, a, next: last?.next ? () => a.act(async () => { const p = await get(last.next!); setMore((m) => [...m, p]); }) : null };
}
function PublicLibrary({ open, find, none, picks }: Search & { open: string | null }) {
  const l = useShares(), pub = usePublic(find), on = !!find.trim(), hit = fitsShared(find), failed = l.error && <div role="alert"><p className="error">{l.error}</p><p><button onClick={l.reload}>Try again</button></p></div>, { signedIn = false, admin = false, mine = [], waiting = [], approved = [], reported = [] } = l.data ?? {}, own = mine.filter((x) => !x.direct);
  if (open) {
    const w = [...reported, ...waiting, ...approved].find((x) => x.id === open), me = mine.find((m) => m.id === open), p = pub.items.find((i) => i.id === open), x = w ?? me ?? p; if (!x) return l.data && (pub.l.data || pub.l.error) ? <div className="empty"><p>This is no longer here.</p><Back to="library/public" name="Public" /></div> : <p className="muted">Loading…</p>;
    const it = libItem(x), gone = x.status === 'denied' || x.status === 'removed', others = !me && !gone && x.status !== 'pending';
    return <LibraryItem key={x.id} x={gone ? { ...it, pictures: [], glb: undefined } : it} base="public" how="How it is made"><div className="stack-end">{me && !w && <><ShareStatus x={me} /><Reason x={me} />{!gone && <TakeBack x={me} done={() => { if (location.hash === `#library/public/${me.id}`) goTo('library/public'); }} />}</>}
      {(w || (p && !me)) && <p className="muted">Shared by {x.by} ({VIA[x.way as 'github']}){x.status === 'direct' ? ' with friends only' : ''}</p>}{others && <Keep x={p ?? x} />}{w && <>{w.reports?.map((r, i) => <div key={i} className="reason"><strong>Reported by {r.by}</strong><p>{r.note}</p></div>)}<Verdict x={w} /></>}{others && !w && (signedIn ? <Report x={x} /> : <p className="muted small"><a href="#settings/accounts">Sign in</a> to report something.</p>)}</div></LibraryItem>;
  }
  const now = new Map([...pub.items, ...own, ...waiting, ...reported].map((x) => [x.id, x])), ticked = [...picks.now.on.values()].map((p) => now.get(p.id) ?? p.x as Shared), isMine = (x: Shared) => own.some((m) => m.id === x.id), F = (l: Shared[]) => ({ picks, list: sharedPicks(l) });
  return <>{failed}{admin && (!on || waiting.some(hit)) && <Fold id="public-waiting" title="Waiting for you" count={waiting.filter(hit).length} show={on} {...F(waiting.filter(hit))}>{waiting.length ? cards('public', picks, waiting.filter(hit), (x) => <By x={x} />) : <p className="muted">Nothing to approve.</p>}</Fold>}
    {admin && reported.some(hit) && <Fold id="public-reported" title="Reported" count={reported.filter(hit).length} show={on} {...F(reported.filter(hit))}>{cards('public', picks, reported.filter(hit), (x) => <p className="line">{x.reports?.[0]?.note}</p>)}</Fold>}
    {signedIn && (!on || own.some(hit)) && <Fold id="public-mine" title="Shared by you" count={own.filter(hit).length} show={on} {...F(own.filter(hit))}>{own.length ? cards('public', picks, own.filter(hit), (x) => <><ShareStatus x={x} />{x.note && <p className="line">{x.note}</p>}</>) : <p className="muted">Open something under Saved and choose Share.</p>}</Fold>}
    <section className="from-all"><div className="row pub-find"><h2>From everyone</h2><TickAll {...F(pub.items)} of="From everyone" /><select aria-label="Show" value={pub.kind} onChange={(e) => pub.setKind(e.target.value)}><option value="">Everything</option><option value="model">Models</option><option value="style">Design choices</option></select></div>
      {pub.l.error ? <div role="alert"><p className="error">{pub.l.error}</p><p><button onClick={pub.l.reload}>Try again</button></p></div> : !pub.l.data ? <p className="muted">Loading…</p> : pub.items.length ? cards('public', picks, pub.items, (x) => <By x={x} />) : on && ![waiting, reported, own].some((x) => x.some(hit)) && !pub.kind ? none : <p className="muted">{pub.asked || pub.kind ? 'Nothing from everyone matches.' : 'Nobody has shared anything yet. Yours can be the first.'}</p>}
      {pub.next && <div><button disabled={pub.a.busy} onClick={pub.next}>Show more</button></div>}{pub.a.note}{!signedIn && l.data && <p className="muted">You can look and save without an account. To share something of yours, <a href="#settings/accounts">sign in under Settings</a>.</p>}</section>
    <PickBar picks={picks} count={ticked.length} none="In your library already." acts={[{ label: 'Save to my library', main: true, of: sharedPicks(ticked.filter((x) => !isMine(x) && x.status !== 'pending' && !x.saved)), ...SAVING },
      { label: 'Approve', sure: 'Everyone can then see, use and change these:', of: sharedPicks(ticked.filter((x) => waiting.some((w) => w.id === x.id))), doing: 'Approving', done: (n) => `Approved ${n}.`, each: (id) => api('/shares/decide', { id, verdict: 'approve', note: '' }) },
      { label: 'Take back', danger: true, sure: 'Nobody can see these any more. Copies that people already saved stay with them:', of: sharedPicks(ticked.filter(isMine)), doing: 'Taking back', done: (n) => `Took back ${n}.`, each: (id) => api('/shares/take-back', { id }) }]} /></>;
}
/** What friends gave the owner, and what the owner gave friends. */
function FriendsLibrary({ open, find, none, picks }: Search & { open: string | null }) {
  const l = useShares(), a = useAct(), [sure, setSure] = useState<'' | 'drop' | 'block'>(''); if (l.error) return <div role="alert"><p className="error">{l.error}</p><p><button onClick={l.reload}>Try again</button></p></div>; if (!l.data) return <p className="muted">Loading…</p>;
  const { signedIn, friends, withMe, mine, blocked, handle } = l.data, given = mine.filter((x) => x.direct), on = !!find.trim(), hit = fitsShared(find), ins = withMe.filter(hit), outs = given.filter(hit), got = withMe.filter((x) => picks.now.on.has(x.id)), gave = given.filter((x) => !gone(x) && picks.now.on.has(x.id));
  if (!signedIn) return <div className="empty"><h2>Share with friends</h2><p>Sign in with GitHub or Discord. Friends can then send you models and design choices by typing your username, and you can send them yours.</p><p><a className="btn primary" href="#settings/accounts">Open Settings</a></p></div>;
  if (!friends) return <div className="empty"><p>Sharing with friends is not online yet.</p></div>;
  if (open) {
    const got = withMe.find((x) => x.id === open), x = got ?? given.find((g) => g.id === open); if (!x) return <div className="empty"><p>This is no longer here.</p><Back to="library/friends" name="Shared with me" /></div>; const it = libItem(x), gone = x.status === 'removed', go = (block: boolean) => a.act(async () => { const next = goLater(); await api('/shares/let-go', { id: x.id, block }); setSure(''); next('library/friends'); });
    return <LibraryItem key={x.id} x={gone ? { ...it, pictures: [], glb: undefined } : it} base="friends" how="How it is made"><div className="stack-end">{got ? <><p className="muted">From {x.by} ({VIA[x.way as 'github']}). Nobody checked it, so only keep things from people you know.</p><Keep x={x} />
      {sure ? <><p className="small">{sure === 'block' ? `Everything from ${x.by} leaves this page, and they cannot send you more. They are not told.` : 'It leaves this page. A copy in your library stays.'}</p><div className="row"><button className="danger" disabled={a.busy} onClick={() => go(sure === 'block')}>{sure === 'block' ? `Block ${x.by}` : 'Remove'}</button><button onClick={() => setSure('')}>Cancel</button></div></> : <div className="row"><button className="danger-quiet" onClick={() => setSure('drop')}>Remove</button><button className="danger-quiet" onClick={() => setSure('block')}>Block {x.by}…</button></div>}{a.note}<Report x={x} /></> : gone ? <><ShareStatus x={x} /><Reason x={x} /></> : <Friends x={x} />}</div></LibraryItem>;
  }
  return <><p className="muted">{handle ? <>Friends can send you things by typing <strong>{handle}</strong> when they share.</> : <>Friends cannot find you yet. <a href="#settings/accounts">Sign out and in again</a> once, so your username is known.</>}</p>
    {on && !ins.length && !outs.length && none}{(!on || ins.length > 0) && <Fold id="friends-in" title="Shared with me" count={ins.length} show={on} picks={picks} list={sharedPicks(ins)}>{withMe.length ? cards('friends', picks, ins, (x) => <p className="line">From {x.by}</p>) : <p className="muted">Nothing yet.</p>}</Fold>}
    {(!on || outs.length > 0) && <Fold id="friends-out" title="Shared by me" count={outs.length} show={on} picks={picks} list={sharedPicks(outs)}>{given.length ? cards('friends', picks, outs, (x) => x.status === 'removed' ? <ShareStatus x={x} /> : <p className="line">With {x.to?.map((p) => p.name).join(', ')}</p>) : <p className="muted">Open something under Saved, choose Share, then A friend.</p>}</Fold>}
    {blocked.length > 0 && !on && <Fold id="friends-blocked" title="Blocked" count={blocked.length}><ul className="plain">{blocked.map((p) => <li key={p.id} className="row"><span>{p.name} ({VIA[p.way]})</span><button className="quiet" disabled={a.busy} onClick={() => a.act(() => api('/shares/unblock', { person: p.id }))}>Unblock</button></li>)}</ul></Fold>}{a.note}
    <PickBar picks={picks} count={got.length + gave.length} none="" acts={[{ label: 'Save to my library', main: true, of: sharedPicks(got.filter((x) => !x.saved)), ...SAVING },
      { label: 'Remove', danger: true, sure: 'These leave this page. Copies in your library stay:', of: sharedPicks(got), doing: 'Removing', done: (n) => `Removed ${n}.`, each: (id) => api('/shares/let-go', { id, block: false }) },
      { label: 'Stop sharing', danger: true, sure: 'Your friends no longer see these. Copies they saved already stay with them:', of: sharedPicks(gave), doing: 'Ending', done: (n) => `Stopped sharing ${n}.`, each: (id) => api('/shares/take-back', { id }) }]} /></>;
}
/** Who has it, and an end to that. */
function Friends({ x }: { x: Shared }) {
  const a = useAct(); return <><ul className="plain">{x.to?.map((p) => <li key={p.id} className="row"><span>{p.name} <span className="muted small">{p.handle && p.handle !== p.name ? `${p.handle}, ` : ''}{VIA[p.way]}</span></span><button className="quiet" disabled={a.busy} aria-label={`Stop sharing with ${p.name}`} onClick={() => a.act(() => api('/shares/stop', { id: x.id, person: p.id }))}>Stop</button></li>)}</ul><p className="muted small">Copies they saved already stay with them.</p>{a.note}</>;
}
/** Sending one saved thing to one person, found by the name they sign in with. */
function FriendForm({ item, size, wait, handled, last }: { item: string; size: number; wait: boolean; handled: boolean; last?: Shared }) {
  const a = useAct(), [sent, setSent] = useState('');
  if (!handled) return <p>Sharing with friends is not online yet.</p>;
  return <>{sent && <p className="ok" role="status">{sent}</p>}<FindFriend asks={() => setSent('')} act={(p, done) => last?.to?.some((t) => t.id === p.id) ? <span className="muted">Has it</span> : <button className="primary" disabled={a.busy || wait} onClick={() => a.act(async () => { await api('/shares', { item, person: { id: p.id, name: p.name } }); done(); if (last) setSent(`${p.name} has it now.`); })}>{wait ? 'Making its picture…' : last ? 'Share' : `Share ${mb(size)}`}</button>} />
    {last && !!last.to?.length && <><span className="lbl">Shared with</span><Friends x={last} /></>}{a.note}</>;
}
/** Looks a person up by username. */
function FindFriend({ asks, act }: { asks?: () => void; /** The button next to a person that was found. */ act: (p: Person, done: () => void) => ReactNode }) {
  const a = useAct(), [name, setName] = useState(''), [found, setFound] = useState<{ asked: string; people: Person[] } | null>(null), done = () => { setFound(null); setName(''); };
  return <><form className="field" onSubmit={(e) => { e.preventDefault(); a.act(async () => { asks?.(); const asked = name.trim(); setFound({ asked, people: await api<Person[]>(`/shares/people?${new URLSearchParams({ name: asked })}`) }); }); }}><label htmlFor="fr">Their GitHub or Discord username</label><div className="pick"><input id="fr" value={name} maxLength={60} spellCheck={false} autoComplete="off" onChange={(e) => { setName(e.target.value); setFound(null); }} /><button disabled={a.busy || !name.trim()}>Find</button></div></form>
    {found && (found.people.length ? <ul className="plain">{found.people.map((p) => <li key={p.id} className="row"><span><strong>{p.name}</strong> <span className="muted small">{p.handle && p.handle !== p.name ? `${p.handle}, ` : ''}{VIA[p.way]}</span></span>{act(p, done)}</li>)}</ul> : <p className="muted">Nobody called "{found.asked}" has signed in to Brick Foreman. Ask them to sign in under Settings, Accounts, and check the spelling. On Discord it is the username, not the name shown in chats.</p>)}{a.note}</>;
}
function LearnForm({ here, done }: { here?: number; done: () => void }) {
  const [folder, setFolder] = useState(''), [about, setAbout] = useState(''), a = useAct(), games = useLoad<Game[]>(() => api('/games'), 'learn'), [from, setFrom] = useState<'game' | 'folder'>('game'), [pick, setPick] = useState<number | null>(null);
  if (!games.data && !games.error) return null;
  const list = games.data ?? [], inApp = from === 'game' && list.length > 0, game = pick ?? list.find((g) => g.id === here)?.id ?? list[0]?.id;
  return <div><form className="new-game" onSubmit={(e) => { e.preventDefault(); a.act(async () => { await api('/styles/study', inApp ? { game, about } : { folder, about }); done(); }); }}><h1>Learn from a project</h1>
    <p className="muted">{inApp ? 'An agent reads the game’s files, how each approved piece was made and what you settled, then writes down how it is done.' : 'An agent reads the project, and any notes Claude Code saved about it, then writes down how it is done.'} It cannot change anything there. This takes a few minutes and uses your plan.</p>
    {list.length > 0 && <div className="row start-pick" role="group" aria-label="Learn from"><button type="button" aria-pressed={inApp} onClick={() => setFrom('game')}>One of my games here</button><button type="button" aria-pressed={!inApp} onClick={() => setFrom('folder')}>A folder on this PC</button></div>}
    {inApp ? <div className="field"><label htmlFor="lg">Game</label><select id="lg" value={game} onChange={(e) => setPick(Number(e.target.value))}>{list.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></div>
    : <div className="field"><label htmlFor="lf">Project folder</label><div className="pick"><input id="lf" value={folder} spellCheck={false} placeholder="D:\Roblox Games\My Game" onChange={(e) => setFolder(e.target.value)} />{window.desktop && <button type="button" onClick={async () => { const f = await window.desktop!.pickFolder(folder, 'learn'); if (f) setFolder(f); }}>Browse…</button>}</div></div>}
    <div className="field"><label htmlFor="la">What should it learn?</label><textarea id="la" rows={3} value={about} placeholder="How the cars are made" onChange={(e) => setAbout(e.target.value)} /></div>
    {a.note}<div className="row"><button className="primary" disabled={a.busy || !inApp && !folder.trim() || !about.trim()}>Start learning</button><button type="button" onClick={done}>Cancel</button></div></form></div>;
}
function StyleForm({ s, done }: { s?: Style; done: (id?: string) => void }) {
  const [v, setV] = useState({ name: s?.name ?? '', about: s?.about ?? '', guide: s?.guide ?? '', roles: s?.roles ?? ['modeler' as const], careful: s?.careful ?? false }), [pics, setPics] = useState<string[]>([]), a = useAct();
  const role = (r: 'modeler' | 'scripter') => <label className="check"><input type="checkbox" checked={v.roles.includes(r)} onChange={(e) => setV({ ...v, roles: e.target.checked ? [...v.roles, r] : v.roles.filter((x) => x !== r) })} /> {ROLE[r]}</label>;
  return <div><form className="new-game wide" onSubmit={(e) => { e.preventDefault(); a.act(async () => { const r = await api<Style>('/styles', { ...v, id: s?.id, pictures: pics }); done(r.id); }); }}><h1>{s ? 'Edit design choice' : 'New design choice'}</h1>
    <div className="field"><label htmlFor="sn">Name</label><input id="sn" value={v.name} maxLength={80} placeholder="Low-poly cars" onChange={(e) => setV({ ...v, name: e.target.value })} /></div>
    <div className="field"><label htmlFor="sa">When to use it</label><input id="sa" value={v.about} maxLength={300} placeholder="For every drivable vehicle" onChange={(e) => setV({ ...v, about: e.target.value })} /></div>
    <div className="field"><label htmlFor="sg">How it is made</label><textarea id="sg" rows={16} value={v.guide} placeholder="Sizes, proportions, colors, materials, how it is built up, and what to avoid" onChange={(e) => setV({ ...v, guide: e.target.value })} /></div>
    <div className="field"><span className="lbl">Who follows it</span><div className="row">{role('modeler')}{role('scripter')}</div></div>
    <label className="check"><input type="checkbox" checked={v.careful} onChange={(e) => setV({ ...v, careful: e.target.checked })} /> Think much longer on work in this style (better for complicated models, uses more of your plan)</label>
    {window.desktop && <div className="row"><button type="button" onClick={async () => { const p = await window.desktop!.pickPictures(); if (p.length) setPics([...pics, ...p]); }}>Add pictures…</button>{pics.length > 0 && <span className="muted">{pics.length} to add</span>}</div>}
    {a.note}<div className="row"><button className="primary" disabled={a.busy || !v.name.trim() || !v.guide.trim() || !v.roles.length}>Save</button><button type="button" onClick={() => done(s?.id)}>Cancel</button></div></form></div>;
}
declare global { interface Window { desktop?: { pickFolder(start: string, why?: 'learn' | 'program' | 'import' | 'backup' | 'local'): Promise<string | null>; pickPictures(): Promise<string[]>; saveKey(key: string, which?: 'roblox'): Promise<string>; update(): Promise<Update | null>; checkUpdate(): Promise<void>; installUpdate(): Promise<void>; onUpdate(f: (now: Update) => void): () => void; removeKey(which?: 'roblox'): Promise<void> } } }
/** Starting a game: a new one, or one that already exists. */
function StartGame(p: { first: boolean; start: string; onDone: (g?: Game) => void }) {
  const [how, setHow] = useState<'new' | 'import' | null>(null), run = useLoad<{ now: Progress | null }>(() => api('/import'), 'import'); useStream((k) => { if (k === 'import' || k === 'open') run.reload(); });
  const going = !!run.data?.now && run.data.now.step !== 'done'; useEffect(() => { if (going) setHow((h) => h ?? 'import'); }, [going]); // stays there when it is done
  if (!run.data) return null; const at = how ?? (run.data.now && run.data.now.step !== 'done' ? 'import' : 'new');
  return <div className="scroll"><nav className="tabs start-tabs" aria-label="How to start"><button aria-pressed={at === 'new'} onClick={() => setHow('new')}>New game</button><button aria-pressed={at === 'import'} onClick={() => setHow('import')}>Import a game</button></nav>
    {at === 'new' ? <><NewGame {...p} /><PutBack onDone={p.onDone} /></> : run.data.now ? <ImportRun p={run.data.now} onDone={p.onDone} /> : <ImportGame first={p.first} onDone={p.onDone} />}</div>;
}
const dayOf = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const size = (n: number) => n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : mb(n);
function ImportGame({ first, onDone }: { first: boolean; onDone: (g?: Game) => void }) {
  const [from, setFrom] = useState<'folder' | 'session'>('folder'), [folder, setFolder] = useState(''), [session, setSession] = useState<SessionInfo | null>(null), [look, setLook] = useState<Look | null>(null), [name, setName] = useState(''), [talk, setTalk] = useState(true), [find, setFind] = useState(''), a = useAct();
  const list = useLoad<SessionInfo[]>(from === 'session' ? () => api('/import/sessions') : null, from), turn = useRef(0);
  const check = (f: string, s: SessionInfo | null) => { const n = ++turn.current; setLook(null); setSession(s); return a.act(async () => { const l = await api<Look>('/import/look', { folder: f, session: s?.id }); if (n === turn.current) { setLook(l); setName(l.name); } }); };
  const switchTo = (x: 'folder' | 'session') => { turn.current++; setFrom(x); setLook(null); setSession(null); }, hits = (list.data ?? []).filter((x) => `${x.title} ${x.folder}`.toLowerCase().includes(find.trim().toLowerCase()));
  if (look) return <form className="new-game wide" onSubmit={(e) => { e.preventDefault(); a.act(() => api('/import', { folder: look.folder, name, session: session?.id, talk })); }}><h1>Import {look.name}</h1><p className="path">{look.folder}</p>
    {look.problem ? <p className="error" role="alert">{look.problem}</p> : <>
      <p>{look.scripts.toLocaleString()} script{look.scripts === 1 ? '' : 's'}, {look.models.toLocaleString()} model{look.models === 1 ? '' : 's'}, {look.files.toLocaleString()} files in all ({size(look.bytes)}).</p>
      <div className="field"><label htmlFor="in">Name</label><input id="in" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></div>
      <section className="import-part"><h2>What happens</h2><ol><li>The whole folder is copied to a backup, and every copy is compared with the original. It goes to <span className="path">{look.backup}</span></li><li>The app then works in your folder. {look.adds.length ? 'It adds:' : 'It adds nothing.'}{look.adds.length > 0 && <ul>{look.adds.map((x) => <li key={x}>{x}</li>)}</ul>}</li><li>None of your files are changed now. Later, only work you approve changes them.</li></ol></section>
      {look.notes.length > 0 && <section className="import-part"><h2>Good to know</h2><ul>{look.notes.map((x) => <li key={x}>{x}</li>)}</ul></section>}
      {session && <section className="import-part"><h2>From the session "{session.title}"</h2>{look.said.length ? <><label className="check"><input type="checkbox" checked={talk} onChange={(e) => setTalk(e.target.checked)} /> Bring the last {look.said.length} messages, so the orchestrator knows what you were doing</label>
        <details><summary>Read them first</summary><div className="said">{look.said.map((x, i) => <div key={i}><strong>{x.role === 'user' ? 'You' : session.from === 'codex' ? 'Codex' : 'Claude'}</strong><Rich text={x.text} /></div>)}</div></details><p className="muted small">The session itself stays as it is in {session.from === 'codex' ? 'Codex' : 'Claude Code'}.</p></> : <p className="muted">It has no messages to bring along.</p>}</section>}</>}
    {a.note}<div className="row">{!look.problem && <button className="primary" disabled={a.busy || !slug(name)}>Back up and import</button>}<button type="button" onClick={() => setLook(null)}>Back</button></div></form>;
  return <form className="new-game wide" onSubmit={(e) => { e.preventDefault(); check(folder, null); }}><h1>Import a game</h1><p className="muted">For a game you already have on this PC. Your folder is backed up before anything is added to it.</p>
    <div className="row start-pick" role="group" aria-label="Import from"><button type="button" aria-pressed={from === 'folder'} onClick={() => switchTo('folder')}>From a folder</button><button type="button" aria-pressed={from === 'session'} onClick={() => switchTo('session')}>From a Claude Code or Codex session</button></div>
    {from === 'folder' ? <div className="field"><label htmlFor="if">Game folder</label><div className="pick"><input id="if" value={folder} spellCheck={false} placeholder="D:\Roblox Games\My Game" onChange={(e) => setFolder(e.target.value)} />{window.desktop && <button type="button" onClick={() => a.act(async () => { const f = await window.desktop!.pickFolder(folder, 'import'); if (f) setFolder(f); })}>Browse…</button>}</div></div>
      : list.error ? <p className="error">{list.error}</p> : !list.data ? <p className="muted">Looking for sessions…</p> : !list.data.length ? <p className="muted">There are no Claude Code or Codex sessions that worked in a Roblox game folder.</p>
      : <>{list.data.length > 6 && <input className="find" type="search" aria-label="Find a session" placeholder="Find" value={find} onChange={(e) => setFind(e.target.value)} />}<ul className="session-list">{hits.map((x) => <li key={x.id}><button type="button" disabled={a.busy} aria-pressed={session?.id === x.id} onClick={() => check(x.folder, x)}><strong>{x.title}</strong><span className="muted">{x.folder}</span><span className="muted">{x.from === 'codex' ? 'Codex' : 'Claude Code'}, {dayOf(x.used)}</span></button></li>)}</ul><p className="muted small">Only sessions whose folder has a Roblox game in it are listed.</p></>}
    {a.busy && <p role="status" className="muted">Looking through the folder. A big one takes a minute or more.</p>}{a.note}
    <div className="row">{from === 'folder' && <button className="primary" disabled={a.busy || !folder.trim()}>Look at it</button>}{!first && <button type="button" onClick={() => onDone()}>Cancel</button>}</div></form>;
}
const STEPS: Record<Progress['step'], string> = { looking: 'Looking through the folder', backup: 'Copying the backup', checking: 'Comparing the backup with the original', adding: 'Adding it to the app', done: 'Imported', failed: 'It was not imported' };
function ImportRun({ p, onDone }: { p: Progress; onDone: (g?: Game) => void }) {
  const a = useAct(), clear = () => api('/import/clear', {});
  const on = !['done', 'failed'].includes(p.step), counted = on && p.total > 0, nth = ['looking', 'backup', 'checking', 'adding'].indexOf(p.step) + 1;
  return <div className="new-game wide"><h1>Import {p.game}</h1><div className="import-now"><p role="status">{on && <span className="muted">Step {nth} of 4: </span>}<strong>{STEPS[p.step]}</strong></p>
    {on && <p className="import-doing" title={p.doing}>{p.doing || 'Listing every file'}</p>}
    {on && <progress {...(counted ? { max: p.total, value: Math.min(p.done, p.total) } : {})} aria-label={STEPS[p.step]} />}
    {counted && <p className="muted small">{p.unit === 'files' ? `${p.done.toLocaleString()} of ${p.total.toLocaleString()} files` : `${size(p.done)} of ${size(p.total)}`}, {Math.floor(Math.min(1, p.done / p.total) * 100)}%</p>}</div>
    {p.step === 'failed' && <><p className="error" role="alert">{p.error}</p><p className="muted">Your folder is as it was.{p.backup && <> The backup is in <span className="path">{p.backup}</span></>}</p></>}
    {p.step === 'done' && <p className="muted">The backup is in <span className="path">{p.backup}</span></p>}{a.note}
    <div className="row">{p.step === 'done' && <button disabled={a.busy} onClick={() => a.act(clear)}>Import another</button>}{p.step === 'done' ? <button className="primary" disabled={a.busy} onClick={() => a.act(async () => { const g = await api<Game[]>('/games'); await clear(); onDone(g.find((x) => x.id === p.gameId)); })}>Open the game</button> : p.step === 'failed' ? <button disabled={a.busy} onClick={() => a.act(clear)}>Back</button> : p.step !== 'adding' && <button disabled={a.busy} onClick={() => a.act(() => api('/import/stop', {}))}>Stop</button>}</div></div>;
}
function NewGame({ first, start, onDone }: { first: boolean; start: string; onDone: (g?: Game) => void }) {
  const [name, setName] = useState(''), [about, setAbout] = useState(start), [picked, setPicked] = useState<string | null>(null), a = useAct();
  const usual = useLoad<{ folder: string }>(() => api('/games-folder'), 'folder'), folder = picked ?? usual.data?.folder ?? '', dir = slug(name);
  const browse = () => a.act(async () => { const f = await window.desktop!.pickFolder(folder); if (f) setPicked(f); });
  return <form className="new-game" onSubmit={(e) => { e.preventDefault(); a.act(async () => onDone(await api('/games', { name, folder, description: about }))); }}>
    <h1>{first ? 'Start your first game' : 'New game'}</h1>
    <div className="field"><label htmlFor="name">Name</label><input id="name" autoFocus value={name} maxLength={60} placeholder="A working title is fine" onChange={(e) => setName(e.target.value)} /></div>
    <div className="field"><label htmlFor="about">What is the game about?</label><textarea id="about" rows={6} value={about} placeholder="What players do, how it should feel, games it is a bit like" onChange={(e) => setAbout(e.target.value)} />
      <p className="muted small">This is the first thing the orchestrator reads, and it starts planning right away. Leave it empty to talk it through first{first && <>, or <a href="#trends">see what's trending</a></>}.</p></div>
    <div className="field"><label htmlFor="folder">Save in</label><div className="pick"><input id="folder" value={folder} spellCheck={false} onChange={(e) => setPicked(e.target.value)} />{window.desktop && <button type="button" onClick={browse}>Browse…</button>}</div>
      {dir && folder && <p className="muted small">The game gets its own folder: <span className="path">{folder.replace(/[\\/]+$/, '')}\{dir}</span></p>}</div>
    {a.note}
    <div className="row"><button className="primary" disabled={a.busy || !dir || !folder.trim()}>{about.trim() ? 'Create and start planning' : 'Create game'}</button>{!first && <button type="button" onClick={() => onDone()}>Cancel</button>}</div>
  </form>;
}

// ------------------------------------------------------------------ orchestrator
/** A running clock: time already worked, plus the time since it started this time. */
function Clock({ since, before = 0 }: { since: number | null; before?: number }) {
  const [, tick] = useState(0);
  useEffect(() => { if (since === null) return; const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t); }, [since]);
  return <span className="clock">{span(before + (since === null ? 0 : Date.now() - since))}</span>;
}
/** What the orchestrator wants to sell to players, with every price, before it is made. */
function SellRows({ rows }: { rows: SellRow[] }) {
  const robux = (n?: number | null) => n ? `${num(n)} Robux` : 'No price';
  return <ul className="sell-rows">{rows.map(({ send: x, was, icon }, i) => <li key={i}>{icon && <img src={icon} alt="Its icon" />}<div><strong>{was && x.name ? `${was.name} → ${x.name}` : x.name ?? was?.name}</strong>
    <p className="muted small">{x.kind === 'pass' ? 'Pass, bought once' : 'Product, can be bought again and again'}{was && ', already on Roblox'}</p>{x.about !== undefined && <p>{x.about || 'The description is removed.'}</p>}</div>
    <div className="cost"><strong>{was && x.price ? `${robux(was.price)} → ${robux(x.price)}` : robux(x.price ?? was?.price)}</strong><p className="small">{x.onSale === undefined ? was?.onSale ? 'Stays for sale' : 'Stays not for sale' : x.onSale ? 'For sale right away' : was ? 'Taken off sale' : 'Not for sale yet'}</p></div></li>)}</ul>;
}
/** The orchestrator's clean-up of what is settled: old and new side by side, each change on its own. */
function CleanUpCard({ q, plan }: { q: Question; plan: RulePlan }) {
  const a = useAct(), [off, setOff] = useState<number[]>([]), [keep, setKeep] = useState<Record<string, number>>({}), [own, setOwn] = useState(''), n = plan.edits.length - off.length + Object.keys(keep).length;
  return <section className="question tidy" aria-label="Clean-up of what is settled"><p className="from">The orchestrator asks</p><h3>{q.question}</h3><p className="muted small">Nothing changes until you accept. Untick what should stay as it is.</p>
    {plan.edits.length > 0 && <ul className="tidy-list">{plan.edits.map((e, i) => <li key={i} className={off.includes(i) ? 'off' : ''}><label><input type="checkbox" checked={!off.includes(i)} disabled={a.busy} onChange={() => setOff((o) => o.includes(i) ? o.filter((x) => x !== i) : [...o, i])} /><strong>{e.text === null ? 'Remove' : e.old.length > 1 ? 'Merge' : 'Reword'}</strong> <span>{e.why}</span></label>
      <div className="tidy-pair"><div><small>Now</small>{e.old.map((r) => <p key={r.id}>{r.text}</p>)}</div><div><small>After</small>{e.text === null ? <p className="muted">Gone</p> : <p>{e.text}</p>}</div></div></li>)}</ul>}
    {plan.clashes.map((c, i) => <fieldset key={i} disabled={a.busy}><legend>These contradict each other</legend><p>{c.about}</p>{c.rules.map((r) => <label key={r.id}><input type="radio" name={`clash-${q.id}-${i}`} checked={keep[i] === r.id} onChange={() => setKeep((k) => ({ ...k, [i]: r.id }))} /><span>Keep only: {r.text}</span></label>)}<label><input type="radio" name={`clash-${q.id}-${i}`} checked={keep[i] === undefined} onChange={() => setKeep((k) => { const { [i]: _, ...rest } = k; return rest; })} /><span>Leave them for now</span></label></fieldset>)}
    <div className="row"><button className="primary" disabled={a.busy || !n} onClick={() => a.act(() => api(`/questions/${q.id}/rules`, { take: plan.edits.map((_, i) => i).filter((i) => !off.includes(i)), keep }))}>Make {n} {n === 1 ? 'change' : 'changes'}</button><button disabled={a.busy} onClick={() => a.act(() => api(`/questions/${q.id}/close`, {}))}>Keep everything as it is</button></div>
    <form className="row" onSubmit={(e) => { e.preventDefault(); if (own.trim()) a.act(() => api(`/questions/${q.id}`, { answer: own })); }}><input aria-label="Your own answer" placeholder="Or say what to change" value={own} onChange={(e) => setOwn(e.target.value)} /><button disabled={a.busy || !own.trim()}>Answer</button></form>{a.note}</section>;
}
function DeleteRule({ game, rule, close }: { game: number; rule: { id: number; text: string }; close: () => void }) {
  const a = useAct(), box = useRef<HTMLDialogElement>(null); useEffect(() => { box.current?.showModal(); }, []);
  return <dialog ref={box} className="ask-box" aria-labelledby="dr-h" onCancel={(e) => { e.preventDefault(); if (!a.busy) close(); }}><h2 id="dr-h">Delete this rule?</h2><blockquote>{rule.text}</blockquote>
    <p>The orchestrator, agents and Reviewer stop following it. Those already working are told right away. This cannot be undone.</p>
    <div className="row"><button className="danger" disabled={a.busy} onClick={() => a.act(async () => { await api(`/games/${game}/rules/delete`, rule); close(); })}>Delete rule</button><button disabled={a.busy} onClick={close}>Cancel</button></div>{a.note}</dialog>;
}
/** What was settled, which the owner can delete from. */
function Settled({ s, ask }: { s: State; ask: (t: string) => void }) {
  const a = useAct(), [gone, setGone] = useState<{ id: number; text: string } | null>(null), c = s.cleaned;
  return <><h2>Settled about the game</h2>
    {c && <p className="small tidy-back">Cleaned up {dayName(c.at).toLowerCase()}, {c.changes} {c.changes === 1 ? 'change' : 'changes'}. <button className="quiet" disabled={a.busy} onClick={() => a.act(() => api(`/games/${s.game.id}/rules/back`, { id: c.id }))}>Put the earlier list back</button></p>}{a.note}
    {s.decisions.length ? <ul className="decisions">{s.decisions.map((d) => <li key={d.id}><span>{d.text}</span>{!looking() && <button className="quiet" aria-label={`Delete rule: ${d.text}`} title="Delete this rule" onClick={() => setGone({ id: d.id, text: d.text })}><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg></button>}</li>)}</ul> : <p className="muted">{looking() ? 'Nothing yet.' : 'Decisions you make in the chat are kept here, and every agent sees them.'}</p>}
    {s.decisions.length > 2 && !looking() && <button onClick={() => ask('Go through what is settled about the game and clean it up.')}>Ask for a clean-up</button>}
    {gone && <DeleteRule game={s.game.id} rule={gone} close={() => setGone(null)} />}</>;
}
/** Changes to notes: the text that goes, and the text that comes. */
function NoteRows({ rows }: { rows: { path: string; find: string; replace: string }[] }) {
  return <ul className="tidy-list notes">{rows.map((r, i) => <li key={i}><strong>{r.path.split('/').pop()}</strong><div className="tidy-pair"><div><small>Now</small><p>{r.find}</p></div><div><small>After</small>{r.replace ? <p>{r.replace}</p> : <p className="muted">Gone</p>}</div></div></li>)}</ul>;
}
/** What would change in the data the published game saved. */
function DataRows({ data }: { data: SavedRows }) {
  return <><ul className="tidy-list notes">{data.rows.map((r, i) => <li key={i}>{r.at && <strong>{r.at}</strong>}<div className="tidy-pair"><div><small>Now</small>{r.now === null ? <p className="muted">Not there</p> : <p>{r.now}</p>}</div><div><small>After</small>{r.then === null ? <p className="muted">Gone</p> : <p>{r.then}</p>}</div></div></li>)}</ul>{data.more > 0 && <p className="muted small">And {data.more} more.</p>}</>;
}
function QuestionCard({ q, from }: { q: Question; from: string }) {
  const plan: RulePlan | undefined = q.action ? JSON.parse(q.action).rules : undefined; return plan ? <CleanUpCard q={q} plan={plan} /> : <PlainCard q={q} from={from} />;
}
function PlainCard({ q, from }: { q: Question; from: string }) {
  const [own, setOwn] = useState(''), a = useAct(), options: { label: string; detail?: string }[] = JSON.parse(q.options), { sell, notes, data }: { sell?: SellRow[]; data?: SavedRows; notes?: Parameters<typeof NoteRows>[0]['rows'] } = q.action ? JSON.parse(q.action) : {};
  const send = (answer: string) => a.act(() => api(`/questions/${q.id}`, { answer }));
  return <section className="question" aria-label={`Question from ${from}`}>
    <button className="x" disabled={a.busy} aria-label="Close without answering" title={q.task_id === null ? 'Close without answering' : 'Close without answering. The agent decides by itself.'} onClick={() => a.act(() => api(`/questions/${q.id}/close`, {}))}><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg></button>
    <p className="from">{from} asks</p><h3>{q.question}</h3>{sell && <SellRows rows={sell} />}{notes && <NoteRows rows={notes} />}{data && <DataRows data={data} />}
    {options.length > 0 && <div className="options">{options.map((o) => <button key={o.label} disabled={a.busy} onClick={() => send(o.label)}><strong>{o.label}</strong>{o.detail && <span>{o.detail}</span>}</button>)}</div>}
    <form className="row" onSubmit={(e) => { e.preventDefault(); if (own.trim()) send(own); }}><input aria-label="Your own answer" placeholder={sell || notes || data ? 'Or say what to change' : options.length ? 'Or type your own answer' : 'Your answer'} value={own} onChange={(e) => setOwn(e.target.value)} /><button disabled={a.busy || !own.trim()}>Answer</button></form>{a.note}
  </section>;
}
const asker = (s: State, q: Question) => q.task_id === null ? 'The orchestrator' : `The ${s.tasks.find((t) => t.id === q.task_id)?.agent ?? 'agent'} (${s.tasks.find((t) => t.id === q.task_id)?.title})`;

/** Pictures pasted from the Snipping Tool, or dropped on a box. Pasted text goes into the box as usual. */
function pasting(gameId: number, a: ReturnType<typeof useAct>, pics: string[], setPics: (f: (p: string[]) => string[]) => void, input: { current: HTMLTextAreaElement | null }) {
  const add = (e: { preventDefault(): void }, data: DataTransfer) => {
    const files = [...data.files].filter((f) => f.type.startsWith('image/')); if (!files.length) return; e.preventDefault();
    a.act(async () => { if (pics.length + files.length > 8) throw new Error('Send up to 8 pictures at a time.'); for (const f of files) { const name = await sendPicture(gameId, f); setPics((p) => [...p, name]); } }).finally(() => input.current?.focus());
  };
  return { on: { onPaste: (e: React.ClipboardEvent) => add(e, e.clipboardData), onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }, onDrop: (e: React.DragEvent) => add(e, e.dataTransfer) },
    shown: pics.length > 0 && <div className="chat-pics">{pics.map((p, i) => <div key={p}><img src={`/pasted/${gameId}/${p}`} alt={`Picture ${i + 1} to send`} /><button type="button" aria-label={`Remove picture ${i + 1}`} title="Remove" onClick={() => setPics((l) => l.filter((x) => x !== p))}>×</button></div>)}</div> };
}
const dayName = (t: number) => { const d = new Date(t), now = new Date(), ago = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 864e5); return ago === 0 ? 'Today' : ago === 1 ? 'Yesterday' : d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', ...(d.getFullYear() !== now.getFullYear() && { year: 'numeric' }) }); };
function Chat({ s, stream, asks, draft, setDraft, pics, setPics }: { pics: string[]; setPics: (f: (p: string[]) => string[]) => void; s: State; stream: string; asks: Question[]; draft: string; setDraft: (t: string) => void }) {
  const v = looking(), a = useAct(), log = useRef<HTMLDivElement>(null), stick = useRef(true), input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (stick.current && log.current) log.current.scrollTop = log.current.scrollHeight; }, [s.messages.length, stream, asks.length]);
  useEffect(() => { input.current?.focus(); }, []);
  const send = () => { if ((draft.trim() || pics.length) && !a.busy) { stick.current = true; a.act(async () => { await api(`/games/${s.game.id}/chat`, { text: draft, pictures: pics }); setDraft(''); setPics(() => []); }); } };
  const paste = pasting(s.game.id, a, pics, setPics, input), bar = useBar('plan');
  const active = inOrder(s.tasks.filter((t) => !['approved', 'undone', 'denied', 'unneeded'].includes(t.status)), s.tasks);
  return <div className={`chat-page ${bar.className}`} style={bar.style}>
    <section className="chat" aria-label="Chat with the orchestrator">
      <div className="log" ref={log} onScroll={(e) => { const x = e.currentTarget; stick.current = x.scrollHeight - x.scrollTop - x.clientHeight < 60; }}>
        {v && !s.messages.length ? <div className="empty"><h1>{s.noChat ? `${v.name} keeps this chat private` : 'Nothing was said yet'}</h1>{s.noChat && <p>They can show it to you in their Settings, under Friends. What is in progress and what is settled is on this page too.</p>}</div> : !s.messages.length && <div className="empty"><h1>What are we making?</h1><p>Describe the game, or just the feeling you want. The orchestrator asks about anything unclear, then hands the work to its agents. You approve everything before it goes into the game.</p><p>No idea yet? <a href="#trends">See what's trending</a>.</p></div>}
        {s.messages.map((m, i) => <Fragment key={m.id}>{(!i || dayName(s.messages[i - 1].created) !== dayName(m.created)) && <p className="day"><span>{dayName(m.created)}</span></p>}<div className={`msg ${m.role}`}><p className="said-at">{m.role === 'assistant' ? <strong>Orchestrator</strong> : v && m.role === 'user' && <strong>{v.name}</strong>}<time dateTime={new Date(m.created).toISOString()} title={new Date(m.created).toLocaleString()}>{new Date(m.created).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time></p>{m.pictures && m.pictures !== '[]' && <div className="chat-pics">{(JSON.parse(m.pictures) as string[]).map((p, _, all) => <BigPic key={p} src={pic(`/pasted/${s.game.id}/${p}`)} all={all.map((x) => pic(`/pasted/${s.game.id}/${x}`))} alt={m.role === 'user' ? v ? `Picture ${v.name} sent` : 'Picture you sent' : m.text} />)}</div>}{m.text && <Rich text={m.text} />}{m.role === 'assistant' && m.pictures && m.pictures !== '[]' && !!m.page && <button className="quiet" onClick={() => go('roblox')}>Use it on the Roblox page</button>}</div></Fragment>)}
        {stream && <div className="msg assistant"><p className="said-at"><strong>Orchestrator</strong></p><Rich text={stream} /></div>}
        {s.leadBusy && <p className="thinking"><span className="dot running" />{stream ? 'The orchestrator is writing' : s.leadLine ? s.leadLine.text : 'The orchestrator is thinking'}{!v && <Clock since={!stream && s.leadLine ? s.leadLine.since : s.leadSince} />}</p>}
        {s.unread > 0 && <div className="unread" role="status"><p>The orchestrator has not read your last {s.unread === 1 ? 'message' : `${s.unread} messages`} yet. {s.unread === 1 ? 'It goes' : 'They go'} along with the next one you send.</p><button disabled={a.busy} onClick={() => a.act(() => api(`/games/${s.game.id}/chat/unread`, {}))}>Send {s.unread === 1 ? 'it' : 'them'} now</button></div>}
        {asks.map((q) => <QuestionCard key={q.id} q={q} from={asker(s, q)} />)}
      </div>
      {v ? <div className="composer"><textarea disabled aria-label="Message to the orchestrator" rows={2} placeholder={`Only ${v.name} can write to this orchestrator.`} /><div className="row"><button className="primary" disabled>Send</button><a href={`#friends/${v.friend}`}>Write to {v.name}</a></div></div> : <div className="composer" {...paste.on}>{a.note}
        {paste.shown}
        <textarea ref={input} aria-label="Message to the orchestrator" rows={Math.min(8, Math.max(2, draft.split('\n').length))} placeholder="Tell the orchestrator what you want. You can paste pictures too." value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={enterSends(send)} />
        <div className="row"><button className="primary" disabled={a.busy || !(draft.trim() || pics.length)} onClick={send}>{a.busy ? 'Sending…' : 'Send'}</button>{s.leadBusy && <button onClick={() => api(`/games/${s.game.id}/chat/stop`, {}).catch(() => {})}>Stop</button>}</div></div>}
    </section>
    <aside className="plan bar">
      <h2>In progress</h2>
      {active.length ? <ul className="mini">{active.map((t) => <li key={t.id}><a href={t.status === 'review' && !t.busy ? `#review/${t.id}` : `#agents/${t.id}`}><span className={`dot ${t.status}`} /><span><strong>{t.title}</strong><small>{statusOf(t)}{t.busy && <>, <Clock since={t.since} before={t.run_ms} /></>}{t.status === 'queued' && !t.busy && t.line ? `: ${t.line}` : ''}</small></span></a></li>)}</ul> : <p className="muted">Nothing yet.</p>}
      {!v && <ReminderList game={s.game.id} />}
      <Settled s={s} ask={(t) => { setDraft(draft.trim() ? `${draft}\n${t}` : t); input.current?.focus(); }} />
    </aside>{bar.edge}
  </div>;
}

// ------------------------------------------------------------------ agents
/** Who has a Roblox Studio window now, whatever game it is for, and who waits for room. */
function StudioBar({ s }: { s: State }) {
  const a = useAct(), { using, waiting } = s.studio, of = (x: { task: number; title: string; game: number; gameName: string }) => x.game === s.game.id ? <a href={`#agents/${x.task}`}>{x.title}</a> : <>{x.title} ({x.gameName})</>;
  const close = (task?: number) => a.act(() => api('/studio/free', { task }));
  return <section className="studio-bar" aria-label="Roblox Studio"><span className={`dot ${using.length ? 'running' : 'approved'}`} /><div><p role="status"><strong>Studio</strong> {using.length ? `${using.length} ${using.length === 1 ? 'agent is' : 'agents are'} testing` : 'Not in use'}</p>
    {!using.length && <p className="muted small">Agents test their work in Roblox Studio, each in a window of its own behind your other windows.</p>}
    {using.length > 0 && <ul className="small">{using.map((u) => <li key={u.task}><span>{u.who}, <Clock since={u.since} />: {of(u)}{u.until && <span className="muted"> (booked until {new Date(u.until).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })})</span>}</span><button className="quiet" disabled={a.busy} aria-label={`Close the Studio window of ${u.title}`} title="The agent finishes without testing" onClick={() => close(u.task)}>Close</button></li>)}</ul>}
    {waiting.length > 0 && <><p className="muted small">Waiting for room:</p><ol className="small">{waiting.map((w) => <li key={w.task}>{w.who}, <Clock since={w.since} />: {of(w)}</li>)}</ol></>}{a.note}</div>
    {using.length > 1 && <button disabled={a.busy} title="Closes all test windows. The agents finish without testing." onClick={() => close()}>Close all</button>}</section>;
}
function Agents({ s, asks, openId, talk, ask, set }: { set: SettingsData | null; talk: TalkPage | null; ask: (text: string) => void; s: State; asks: Question[]; openId: number | null }) {
  const v = looking(), bar = useBar('drawer', false);
  const open = s.tasks.find((t) => t.id === openId), active = inOrder(s.tasks.filter((t) => !['approved', 'undone', 'denied', 'unneeded'].includes(t.status)), s.tasks), done = s.tasks.filter((t) => ['approved', 'undone', 'denied', 'unneeded'].includes(t.status)).reverse();
  const lead = s.messages.findLast((m) => m.role === 'assistant');
  return <div className={`agents-page ${open ? `split ${bar.className}` : ''}`} style={bar.style}><div className="scroll">
    <h1>Agents</h1>
    <a className="lead-row" href="#chat"><span className={`dot ${s.leadBusy ? 'running' : asks.some((q) => q.task_id === null) ? 'waiting' : ''}`} /><strong>Orchestrator</strong><span className="line">{s.leadBusy ? <>{s.leadLine?.text ?? 'Thinking and planning'}{!v && <>, <Clock since={s.leadLine?.since ?? s.leadSince} /></>}</> : asks.some((q) => q.task_id === null) ? 'Waiting for your answer' : lead ? `Last said: ${lead.text}` : v ? 'Not working now' : 'Waiting for you to say what to make'}</span></a>
    {!v && <><StudioBar s={s} />{set && <LocalBox set={set} page />}<PauseAll s={s} /><PowerSwitch /></>}
    {!active.length && v ? <p className="muted">No agents at work in {s.game.name} right now.</p> : !active.length && <p className="muted">No agents at work in this game. Ask the orchestrator for something to build. Up to {s.maxAgents} work at the same time. <a href="#settings/agents">Change</a></p>}
    <div className="cards">{active.map((t) => { const w = waitsFor(t, s.tasks); return <a key={t.id} href={`#agents/${t.id}`} className={`card ${t.id === openId ? 'on' : ''}`} aria-current={t.id === openId || undefined}>
      {(t.role === 'modeler' || t.shot) && (t.shot ? <img src={pic(`/shots/${t.shot}`)} alt={`Latest view of ${t.title}`} /> : <div className="noshot">No picture yet</div>)}
      <div className="card-body"><p className="status"><span className={`dot ${deskOf(s, t.id)?.dot ?? t.status}`} />{deskOf(s, t.id)?.text ?? statusOf(t)}</p><h3>{t.title}</h3>
        <p className="line">{t.line || (t.status !== 'queued' ? '' : w.length ? `Starts when ${w.map((x) => `"${x.title}"`).join(' and ')} is approved` : 'Waiting for a free agent')}</p>
        <p className="meta">{t.agent}{(t.run_ms > 0 || t.since) && <>, <Clock since={t.since} before={t.run_ms} /></>}</p></div></a>; })}</div>
    {s.idle.length > 0 && <section className="idle" aria-labelledby="idle"><h2 id="idle">Idle</h2><ul className="cards">{s.idle.map((x) => <li key={x.key} className="card"><div className="card-body"><p className="status"><span className="dot" />Idle</p><h3>{x.name}</h3>{x.about && <p className="line">{x.about}</p>}<p className="meta">{x.runsOn}</p></div></li>)}</ul></section>}
    {done.length > 0 && <><h2>Finished</h2><ul className="mini wide">{done.map((t) => <li key={t.id}><a href={`#agents/${t.id}`}><span className={`dot ${t.status}`} /><span><strong>{t.title}</strong><small>{endOf(t)}{(t.status === 'denied' && t.line !== 'Denied') || t.status === 'unneeded' ? `: ${t.line}` : ''}</small></span></a></li>)}</ul></>}
  </div>{open && <Drawer key={open.id} talk={talk} ask={ask} s={s} t={open} asks={asks.filter((q) => q.task_id === open.id)} />}{open && bar.edge}</div>;
}
/** Takes approved work out of the game again, or puts it back. */
function Undo({ t }: { t: LiveTask }) {
  const a = useAct(), [info, setInfo] = useState<{ later: string[]; models: string[]; placed: boolean } | null>(null), [note, setNote] = useState('');
  if (t.status === 'undone') return <div className="undo"><div className="row"><button disabled={a.busy} onClick={() => a.act(() => api(`/tasks/${t.id}/put-back`, {}))}>{a.busy ? 'Putting it back…' : 'Put it back'}</button></div>{a.note}</div>;
  if (t.status !== 'approved') return null;
  if (!info) return <div className="undo"><div className="row"><button disabled={a.busy} onClick={() => a.act(async () => setInfo(await api(`/tasks/${t.id}/undo`)))}>Undo this…</button></div>{a.note}</div>;
  return <div className="undo"><p><strong>Take "{t.title}" out of the game?</strong> The files go back to how they were without it, and a connected Studio place follows. You can put it back later.</p>
    {info.later.length > 0 && <p>Newer approved work is in the same files or builds on it, so check {info.later.length === 1 ? 'this' : 'these'} afterwards: {info.later.join(', ')}.</p>}
    {info.models.length > 0 && <p>Studio keeps models you already added there. Delete {info.models.length > 4 ? `the ${info.models.length} models` : info.models.join(', ')} in Studio yourself if you do not want {info.models.length === 1 ? 'it' : 'them'} any more.</p>}
    <textarea aria-label="Why you are undoing this" rows={2} maxLength={2000} placeholder="Why? The orchestrator gets to read this (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
    <div className="row"><button className="danger" disabled={a.busy} onClick={() => a.act(async () => { await api(`/tasks/${t.id}/undo`, { note }); setInfo(null); setNote(''); })}>{a.busy ? 'Undoing…' : 'Undo it'}</button><button disabled={a.busy} onClick={() => { setInfo(null); }}>Keep it</button></div>{a.note}</div>;
}
/** A picture that opens big in the app itself: a link of its own would go to the browser, which cannot show what belongs to the app. `all`: the ones it belongs to, to go through. */
function BigPic({ src, alt, all = [src], label }: { src: string; alt: string; all?: string[]; /** What the button is called, when it is not the picture. */ label?: string }) {
  const [at, setAt] = useState<number | null>(null), box = useRef<HTMLDialogElement>(null), n = all.length, step = (by: number) => setAt((x) => x === null ? x : (x + by + n) % n); useEffect(() => { if (at !== null && !box.current?.open) box.current?.showModal(); }, [at]);
  return <><button type="button" className="big-pic" title="Make it bigger" aria-label={label ?? `Make it bigger: ${alt}`} onClick={() => setAt(Math.max(0, all.indexOf(src)))}><img src={src} alt={alt} loading="lazy" /></button>
    {at !== null && createPortal(<dialog ref={box} className="ba-big" aria-label={alt} onClose={() => setAt(null)} onKeyDown={(e) => { if (n > 1 && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { e.preventDefault(); step(e.key === 'ArrowRight' ? 1 : -1); } }}>
      <header>{n > 1 && <div className="seg" role="group" aria-label="Go through the pictures"><button type="button" onClick={() => step(-1)}>Back</button><button type="button" onClick={() => step(1)}>Next</button></div>}<strong>{n > 1 ? `${at + 1} of ${n}` : alt}</strong><button type="button" onClick={() => box.current?.close()}>Close</button></header>
      <div className="ba-view still"><img src={all[at]} alt={alt} /></div></dialog>, document.body)}</>;
}
interface Pic { label: string; src: string }
/** A short recording from Studio. Those of finished work are removed after a month; the still picture stays. */
function Video({ src, poster, name, seconds, sound }: { src: string; poster: string; name: string; seconds?: number; /** It is meant to be heard. */ sound?: boolean }) {
  const [gone, setGone] = useState(false);
  return <figure className="video">{gone ? <img src={poster} alt={name} /> : <video src={src} poster={poster} controls muted={!sound} preload="metadata" aria-label={name} onError={() => setGone(true)} />}<figcaption>{name}{gone ? '. The video is no longer kept, this is a picture from it.' : seconds ? `, ${Math.round(seconds)} seconds` : ''}</figcaption></figure>;
}
/** The agent's pictures of its work: pairs from before and after, single ones, and picture files that came with the code. */
function Pictures({ r, files }: { r: Review; files: ReviewFile[] }) {
  const all = JSON.parse(r.pictures || '[]') as { name: string; before?: string; after?: string; shot?: string; video?: string; seconds?: number; trailer?: boolean; on?: string }[], [big, setBig] = useState<{ i: number; k: number } | null>(null), box = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (big && !box.current?.open) box.current?.showModal(); }, [big]);
  const titled = (x: { name: string; on?: string }) => x.on && !x.name.toLowerCase().includes(x.on.split(',')[0].replace('small ', '')) ? `${x.name} (${x.on})` : x.name, videos = all.filter((x) => x.video);
  const pairs: { name: string; pics: Pic[] }[] = all.filter((x) => !x.shot).map((x) => ({ name: titled(x), pics: [{ label: 'Before', src: pic(`/shots/${x.before}`) }, { label: 'After', src: pic(`/shots/${x.after}`) }] }));
  const single = [...all.filter((x) => x.shot && !x.video).map((x) => ({ name: titled(x), pics: [{ label: '', src: pic(`/shots/${x.shot}`) }] })), ...files.map((x) => ({ name: x.path.split('/').pop()!.replace(/\.\w+$/, '').replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2'), pics: [{ label: '', src: pic(`/api/reviews/${r.id}/blob?path=${encodeURIComponent(x.path)}`) }] }))];
  const list = [...pairs, ...single], flat = list.flatMap((x, i) => x.pics.map((_, k) => ({ i, k }))), p = big && list[big.i]; if (!list.length && !videos.length) return null;
  const step = (n: number) => setBig((x) => x && flat[(flat.findIndex((y) => y.i === x.i && y.k === x.k) + n + flat.length) % flat.length]);
  const figure = (x: (typeof list)[number], i: number) => <figure key={i}><div>{x.pics.map((y, k) => <button key={k} title="Make it bigger" onClick={() => setBig({ i, k })}><img src={y.src} alt={y.label ? `${x.name}, ${y.label.toLowerCase()}` : x.name} loading="lazy" />{y.label && <span>{y.label}</span>}</button>)}</div><figcaption>{x.name}</figcaption></figure>;
  return <section className="ba" aria-label="Pictures of the work">{videos.map((x) => <Video key={x.video} src={pic(`/shots/${x.video}`)} poster={pic(`/shots/${x.shot}`)} name={titled(x)} seconds={x.seconds} sound={x.trailer} />)}{pairs.map(figure)}{single.length > 0 && <div className="shots">{single.map((x, i) => figure(x, pairs.length + i))}</div>}
    {p && <dialog ref={box} className="ba-big" aria-label={p.name} onClose={() => setBig(null)} onClick={(e) => { if (e.target === e.currentTarget) box.current?.close(); }} onKeyDown={(e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); step(e.key === 'ArrowRight' ? 1 : -1); } }}>
      <header>{p.pics.length > 1 && <div className="seg" role="group" aria-label="Which picture">{p.pics.map((y, k) => <button key={k} aria-pressed={big.k === k} onClick={() => setBig({ ...big, k })}>{y.label}</button>)}</div>}<strong>{p.name}</strong><button onClick={() => box.current?.close()}>Close</button></header>
      <button className="ba-view" title={p.pics.length > 1 ? 'Click to switch between before and after' : flat.length > 1 ? 'Click for the next picture' : undefined} onClick={() => p.pics.length > 1 ? setBig({ ...big, k: 1 - big.k }) : step(1)}>{p.pics.map((y, k) => <img key={y.src} src={y.src} alt={big.k === k ? (y.label ? `${p.name}, ${y.label.toLowerCase()}` : p.name) : ''} hidden={big.k !== k} />)}</button></dialog>}</section>;
}
/** Opens one version in Studio before it is approved. */
function TryIt({ game, r, placed }: { game: Game; r: Review; placed: boolean }) {
  const a = useAct(), clear = useAct(), [got, setGot] = useState<Tried | null>(null), st = useLoad<StudioState>(() => api('/studio'), 'studio');
  const players = useLoad<{ name: string; about: string; fresh: boolean; brief: boolean }[]>(() => api(`/reviews/${r.id}/test-players`), `${r.id}`), [as, setAs] = useState(''), who = players.data?.find((p) => p.name === as);
  useStream((k) => { if (k === 'studio' || k === 'open') st.reload(); });
  return <div>{!!players.data?.length && <div className="try-as"><label htmlFor="try-as">Play as</label><select id="try-as" value={who ? as : ''} onChange={(e) => setAs(e.target.value)}><option value="">Your own test progress</option>{players.data.map((p) => <option key={p.name} value={p.name}>{p.name}{p.fresh ? ' (made for this)' : ''}</option>)}</select>
      <p className="muted small">{who ? `${who.about.replace(/[.\s]+$/, '')}. Starts like this each time you press the button below.${who.brief ? ' Only for this check: it goes away when you approve.' : ''}` : 'Goes on where your last test stopped. The first time, you are a new player.'}</p></div>}
    <button disabled={a.busy} onClick={() => a.act(async () => { setGot(null); setGot(await api(`/games/${game.id}/place`, { reviewId: r.id, player: who?.name })); })}>{a.busy ? 'Building…' : 'Try this version in Studio'}</button>
    <p className="muted small">Press Play (F5) in Studio. Things made by a script only appear while the game runs. Datastores are replaced by test data, so saving and loading work and real players' data is never touched.{placed && ' A placed model you have not added in Studio yet looks right until you press Play; then it is a plain block.'}</p>{a.note}
    {got?.map === 'copy' && <p className="small" role="status">Opens a copy of your place, saved {when(got.saved!)}, with this version's scripts in it.{whichMap(got)} Wait until Studio's Output says "Ready".{!got.online && !got.why && ' For a newer map, download a copy of your place over that file again.'}</p>}
    {got?.map === 'none' && got.why && <p className="small" role="status">This test has no map, because your place on Roblox could not be fetched: {got.why}</p>}
    {got?.map === 'none' && !got.why && <p className="small" role="status">The map is not in this game's files, so this test has none. To try it in your real map, open your place in Studio, choose <strong>File</strong>, <strong>Download a Copy</strong>, and save it as <span className="path">{got.file}</span>. Then try again.</p>}
    {!who && st.data?.testData.includes(game.id) && <p className="small">This game has test data from earlier tests. <button className="link" disabled={clear.busy} onClick={() => clear.act(() => api(`/games/${game.id}/test-data/clear`, {}))}>Start with empty data</button></p>}{clear.note}</div>;
}
/** Has the owner's own orchestrator look at work in a friend's game, and plan the same. */
function AskForThis({ t, ask }: { t: LiveTask; ask: (text: string) => void }) { const v = looking()!; return <button onClick={() => ask(`Look at "${t.title}" in ${v.name}'s game ${v.gameName} and how it is made there. Plan the same for our game, made to fit it.`)}>Ask my orchestrator for this</button>; }
function Drawer({ s, t, asks, talk, ask }: { talk: TalkPage | null; ask: (text: string) => void; s: State; t: LiveTask; asks: Question[] }) {
  const ev = useLoad<AgentEvent[]>(() => api(`/tasks/${t.id}/events`), t.id), [text, setText] = useState(''), a = useAct(), log = useRef<HTMLDivElement>(null), stick = useRef(true);
  const v = looking(), brief = useLoad<{ brief: string }>(v ? () => api(`/tasks/${t.id}/brief`) : null, `brief ${t.id}`), made = v && s.reviews.some((r) => r.task_id === t.id);
  useStream((k, x) => { if (!v && (k === 'open' || (k === 'event' && x.taskId === t.id))) ev.reload(); });
  useEffect(() => { if (!v || !t.busy) return; const i = setInterval(() => { if (!document.hidden) void ev.reload(); }, 6000); return () => clearInterval(i); }, [t.busy]);
  useEffect(() => { if (stick.current && log.current) log.current.scrollTop = log.current.scrollHeight; }, [ev.data, asks.length]);
  const send = () => { if (text.trim()) a.act(async () => { await api(`/tasks/${t.id}/message`, { text }); setText(''); }); };
  const finished = ['approved', 'undone', 'denied', 'unneeded'].includes(t.status), inReview = t.status === 'review' && !t.busy;
  return <aside className="drawer" aria-label={t.title}>
    <header><div><p className="status"><span className={`dot ${deskOf(s, t.id)?.dot ?? t.status}`} />{deskOf(s, t.id)?.text ?? statusOf(t)}, {t.agent}{(t.run_ms > 0 || t.since) && <>, <Clock since={t.since} before={t.run_ms} /></>}</p><h2>{t.title}</h2>{!t.busy && ['queued', 'checking'].includes(t.status) && t.line && <p className="muted small">{t.line}</p>}</div><a className="btn" href="#agents">Close</a></header>
    <div className="log" ref={log} onScroll={(e) => { const x = e.currentTarget; stick.current = x.scrollHeight - x.scrollTop - x.clientHeight < 60; }}>
      <details><summary>The brief</summary><Rich text={brief.data?.brief ?? t.brief} /></details>{v && !ev.data && <p className="muted">{ev.error || `Asking ${v.name}'s PC…`}</p>}
      {(JSON.parse(t.styles) as string[]).map((x) => <p key={x} className="muted small">Following the design choice <a href={`#library/saved/style-${x}`}>{x}</a></p>)}
      {ev.data?.map((e) => <div key={e.id} className={`ev ${e.kind}`}><time>{new Date(e.created).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time><div>{e.image ? <BigPic src={pic(`/shots/${e.image}`)} alt={e.text} /> : ['text', 'owner', 'orchestrator', 'reviewer', 'mate', 'diary'].includes(e.kind) ? <Rich text={e.text} /> : e.text}</div></div>)}
      {asks.map((q) => <QuestionCard key={q.id} q={q} from={asker(s, q)} />)}{!v && <Remarks talk={talk} game={s.game.id} task={t.id} title={t.title} />}
    </div>
    {v ? <footer><Remarks talk={talk} task={t.id} title={t.title} /><div className="row">{made && <a className="btn primary" href={`#review/${t.id}`}>See what it made</a>}<AskForThis t={t} ask={ask} /></div></footer> : <footer>{a.note}
      {inReview && <a className="btn primary" href={`#review/${t.id}`}>Review it</a>}<Undo t={t} />
      {t.status === 'unneeded' && <p><strong>{t.plays ? 'Finished playing. The diary is above.' : 'Already done, nothing to approve.'}</strong> {t.line}</p>}
      {!finished && !inReview && <><textarea aria-label="Message to this agent" rows={2} placeholder="Message this agent" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={enterSends(send)} /><div className="row"><button disabled={a.busy || !text.trim()} onClick={send}>Send</button>
        {(t.busy || ['queued', 'waiting', 'checking'].includes(t.status)) && <button disabled={a.busy} onClick={() => a.act(() => api(`/tasks/${t.id}/stop`, {}))}>{t.status === 'checking' ? 'Skip the check' : 'Stop'}</button>}
        {['stopped', 'failed'].includes(t.status) && !t.busy && <button className="primary" disabled={a.busy} onClick={() => a.act(() => api(`/tasks/${t.id}/resume`, {}))}>Resume</button>}</div></>}
      {t.cost + t.check_cost > 0 && <p className="muted small" title="What this run would cost at API prices. On a Claude plan it counts towards your plan's limits instead.">About ${(t.cost + t.check_cost).toFixed(2)} at API prices{t.check_cost > 0 && `, $${t.check_cost.toFixed(2)} of it for the Reviewer`}</p>}
    </footer>}</aside>;
}

// ------------------------------------------------------------------ review
function ReviewPage({ s, queue, openId, talk, ask }: { talk: TalkPage | null; ask: (text: string) => void; s: State; queue: LiveTask[]; openId: number | null }) {
  const bar = useBar('queue');
  const seen = s.tasks.filter((t) => s.reviews.some((r) => r.task_id === t.id) && !queue.includes(t)).reverse();
  const t = s.tasks.find((x) => x.id === openId && s.reviews.some((r) => r.task_id === x.id)) ?? queue[0];
  const item = (x: LiveTask) => <li key={x.id}><a href={`#review/${x.id}`} aria-current={x.id === t?.id || undefined}><span className={`dot ${x.busy ? 'running' : x.status}`} /><span><strong>{x.title}</strong><small>{x.agent}, {x.busy && x.status === 'running' ? 'being changed' : STATUS[x.status].toLowerCase()}</small></span></a></li>;
  return <div className={`review-page ${bar.className}`} style={bar.style}><aside className="queue bar"><h1>Review</h1>{queue.length ? <ul className="mini">{queue.map(item)}</ul> : <p className="muted">{looking() ? 'Nothing is waiting for a review.' : 'Nothing is waiting for you.'}</p>}{seen.length > 0 && <><h2>Everything else</h2><ul className="mini">{seen.map(item)}</ul></>}</aside>
    {t ? <ReviewItem key={t.id} s={s} t={t} talk={talk} askOwn={ask} /> : <div className="empty"><p>{looking() ? `Finished work in ${s.game.name} shows up here.` : 'Finished work from your agents shows up here. You can approve it, deny it, or ask for a change.'}</p></div>}{bar.edge}</div>;
}
/** Pictures a browser shows in an img, where an svg cannot run anything. */
const PIC = /\.(png|jpe?g|svg)$/i, isMap = (p: string) => /^Assets\/MapChanges\/[^/]+\.luau$/i.test(p);
const BY_LEAD = 'The orchestrator asked: ';
const NotePics = ({ r, game }: { r: Review; game: number }) => { const l = JSON.parse(r.note_pics || '[]') as string[]; return l.length ? <div className="chat-pics">{l.map((p) => <BigPic key={p} src={pic(`/pasted/${game}/${p}`)} all={l.map((x) => pic(`/pasted/${game}/${x}`))} alt="Picture you added" />)}</div> : null; };
/** What the owner asked for before this version, so they can check that it was done. */
function Asked({ list, game }: { list: Review[]; game: number }) {
  if (!list.length) return null; const [last, ...older] = list, lead = (r: Review) => !!r.note?.startsWith(BY_LEAD);
  const v = looking(), words = (r: Review) => <>{r.note?.trim() && <Rich text={lead(r) ? r.note.slice(BY_LEAD.length) : r.note} />}<NotePics r={r} game={game} /></>;
  return <section className="asked"><h3>{lead(last) ? 'What the orchestrator asked to change last time' : `What ${v ? v.name : 'you'} asked to change last time`}</h3>{words(last)}
    {older.length > 0 && <details className="more"><summary>Before that ({older.length})</summary>{older.map((r) => <div key={r.id}><p className="muted small">Version {r.version}{lead(r) && ', by the orchestrator'}</p>{words(r)}</div>)}</details>}</section>;
}
function ReviewItem({ s, t, talk, askOwn }: { talk: TalkPage | null; /** Puts words into the chat of the owner's own game. */ askOwn: (text: string) => void; s: State; t: LiveTask }) {
  const bar = useBar('facts'), [picks, setPicks] = useState<Record<number, Record<string, number>>>({});
  const versions = s.reviews.filter((r) => r.task_id === t.id), [picked, setPicked] = useState<number | null>(null);
  const v = looking(), stub = versions.find((x) => x.id === picked) ?? versions.at(-1)!, full = useLoad<Review>(v ? () => api(`/reviews/${stub.id}/version`) : null, `${stub.id} ${stub.status}`), r = full.data ?? stub; // of a friend's version only the number is known at first
  const files = useLoad<ReviewFile[]>(() => api(`/reviews/${r.id}/files`), `${r.id} ${r.sha}`);
  const [path, setPath] = useState<string | null>(null), [note, setNote] = useState(''), [ask, setAsk] = useState<'' | 'deny'>(''), a = useAct(), keep = useAct(), noteBox = useRef<HTMLTextAreaElement>(null), [pics, setPics] = useState<string[]>([]), paste = pasting(s.game.id, a, pics, setPics, noteBox);
  const [allFiles, setAll] = useState(false), pictures = !!files.data?.length && files.data.every((x) => PIC.test(x.path)), tabbed = t.role === 'scripter' && !pictures, [tab, setTab] = useState<'about' | 'world' | 'code'>('about'), placed = !v && !!files.data?.some((x) => x.path === PLACEMENTS && x.status !== 'D'), tabs = ['about', ...(placed ? ['world'] : []), 'code'] as (typeof tab)[]; // a model or picture is looked at next to its text, code is not
  const open = !v && r.status === 'pending' && t.status === 'review' && !t.busy;
  const rank = (f: ReviewFile) => f.status === 'D' ? 9 : /\.glb$/i.test(f.path) ? 0 : PIC.test(f.path) ? 1 : f.diff !== null || f.ask ? 2 : 5;
  const list = useMemo(() => files.data?.toSorted((x, y) => rank(x) - rank(y)) ?? [], [files.data]), f = list.find((x) => x.path === path) ?? list[0];
  const extra = list.filter((x) => /textures\//i.test(x.path)), shown = allFiles || extra.length === list.length ? list : list.filter((x) => !extra.includes(x));
  const decide = (action: 'approve' | 'deny' | 'change') => a.act(async () => { const next = goLater(); await api(`/reviews/${r.id}/decide`, { action, note, ...(action === 'change' && { pictures: pics }), ...(action === 'approve' && picks[r.id] && { sounds: picks[r.id] }) }); setNote(''); setPics([]); setAsk(''); setPicked(null); if (action !== 'change') next('review'); });
  const change = () => { if (note.trim() || pics.length) decide('change'); else noteBox.current?.focus(); };
  const src = f && pic(`/api/reviews/${r.id}/blob?path=${encodeURIComponent(f.path)}`);
  const verdict: Record<Review['status'], string> = { pending: v ? '' : t.status === 'checking' ? 'The Reviewer is checking this version. It shows up for you when that is done.' : t.busy ? 'The agent is still working on it.' : '', approved: `${v?.name ?? 'You'} approved this version.`, undone: `${v?.name ?? 'You'} approved this version and undid it later. It is not in the game.`, denied: `${v?.name ?? 'You'} denied this version.`, changes: r.sent_back ? 'The Reviewer sent this version back.' : r.note?.startsWith(BY_LEAD) ? 'Sent back for a change.' : `${v?.name ?? 'You'} asked for a change.`, replaced: 'A newer version replaced this one.' };
  return <article className="review">
    <header><div><h2>{t.title}</h2><p className="muted">{t.agent}</p></div>{versions.length > 1 && <div className="seg" role="group" aria-label="Version">{versions.map((v) => <button key={v.id} aria-pressed={v.id === r.id} onClick={() => setPicked(v.id)}>Version {v.version}</button>)}</div>}</header>
    {tabbed && <div className="tabs review-tabs" role="tablist" aria-label="What to look at" onKeyDown={(e) => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; const to = tabs[(tabs.indexOf(tab) + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]; setTab(to); document.getElementById(`tab-${to}`)?.focus(); }}>
      {tabs.map((x) => <button key={x} id={`tab-${x}`} role="tab" aria-selected={tab === x} aria-controls={`panel-${x}`} tabIndex={tab === x ? 0 : -1} onClick={() => setTab(x)}>{x === 'about' ? 'Summary' : x === 'world' ? 'Placement' : `Code${list.length ? ` (${list.length} ${list.length === 1 ? 'file' : 'files'})` : ''}`}</button>)}</div>}
    <div className={`review-body ${tabbed ? 'tabbed' : bar.className}`} style={bar.style}>{(!tabbed || tab === 'code') && <div className="stage" {...(tabbed && { id: 'panel-code', role: 'tabpanel', 'aria-labelledby': 'tab-code' })}>
      {files.error && <p className="error">{files.error}</p>}
      {list.length > 1 && <ul className="files" aria-label="Changed files">{shown.map((x) => <li key={x.path}><button aria-pressed={x === f} onClick={() => setPath(x.path)}><i className={x.status}>{x.status === 'A' ? 'New' : x.status === 'D' ? 'Removed' : 'Changed'}</i>{x.path}</button></li>)}{shown.length < list.length && <li><button onClick={() => setAll(true)}>Show {extra.length} texture files</button></li>}</ul>}
      <div className="preview">{f && (f.status === 'D' ? <p className="empty">This file is removed.</p> : /\.glb$/i.test(f.path) ? <Suspense fallback={<p className="viewer-msg">Loading…</p>}><Viewer url={src!} /></Suspense> : f.path === PLACEMENTS && !tabbed ? <Suspense fallback={<p className="viewer-msg">Loading…</p>}><World review={r.id} /></Suspense> : PIC.test(f.path) ? <img src={src} alt={f.path} /> : f.ask ? <TheirDiff key={f.path} review={r.id} path={f.path} /> : f.diff !== null ? <Diff text={f.diff} /> : <p className="empty">{/\.(vforge|blend)$/i.test(f.path) ? `The editable ${/blend$/i.test(f.path) ? 'Blender' : 'Vertex Forge'} file. There is no preview for it here.` : 'There is no preview for this kind of file.'}</p>)}</div>
    </div>}
    {tabbed && tab === 'world' && <div className="stage" id="panel-world" role="tabpanel" aria-labelledby="tab-world"><div className="preview"><Suspense fallback={<p className="viewer-msg">Loading…</p>}><World review={r.id} /></Suspense></div></div>}
    {(!tabbed || tab === 'about') && <div className="facts bar" {...(tabbed && { id: 'panel-about', role: 'tabpanel', 'aria-labelledby': 'tab-about', tabIndex: 0 })}>{!v && <Remarks talk={talk} game={s.game.id} task={t.id} title={t.title} use={open ? (x) => { setNote((n) => n.trim() ? `${n}\n${x}` : x); noteBox.current?.focus(); } : undefined} />}{v && !full.data ? <p className="muted">{full.error || `Asking ${v.name}'s PC…`}</p> : <><Asked list={v ? r.asked ? [{ ...r, note: r.asked }] : [] : requests(versions, r.id)} game={s.game.id} />{r.sounds && <Sounds key={`sounds ${r.id}`} review={r.id} picks={picks[r.id] ?? {}} pick={open ? (name, v) => setPicks((x) => ({ ...x, [r.id]: { ...x[r.id], [name]: v } })) : undefined} />}<Pictures key={r.id} r={r} files={tabbed ? list.filter((x) => x.status !== 'D' && PIC.test(x.path) && !extra.includes(x)) : []} />{open && s.together.filter((x) => x.review === r.id).map((x) => <p key={x.title} className="small">"{x.title}" waits for you too and changed the same {x.files.length === 1 ? 'file' : 'files'}: {x.files.slice(0, 4).map((f) => f.split('/').pop()).join(', ')}{x.files.length > 4 && ` and ${x.files.length - 4} more`}. When you approve one, the app combines the other with it and has it checked again before it comes back here.</p>)}<h3>What you get</h3><Rich text={r.summary} />{r.details && <details className="more"><summary>More detail</summary><Rich text={r.details} /></details>}{r.report && <><h3>What the Reviewer found</h3><Rich text={r.report} /></>}<h3>How to check it</h3><Rich text={r.how_to_check} />
      {JSON.parse(r.checks).length > 0 && <><h3>Checked by the app</h3><ul>{JSON.parse(r.checks).map((c: string) => <li key={c}>{c.split(/(https:\/\/create\.roblox\.com\/store\/asset\/\d+)/).map((x, i) => i % 2 ? <a key={i} href={x} target="_blank" rel="noreferrer">See it on Roblox</a> : x)}</li>)}</ul></>}
      </>}{tabbed && open && <TryIt game={s.game} r={r} placed={placed} />}{tabbed && !v && list.some((x) => x.status !== 'D' && isMap(x.path)) && <p className="small">This changes your map. {open ? '"Try this version in Studio" shows it in a separate copy. ' : ''}{r.status === 'approved' ? 'It is approved. ' : 'After you approve it, '}{r.status === 'approved' ? 'Your' : 'your'} own place changes only when you click Put it in, in the Brick Foreman panel in Studio.</p>}
      {!v && <div><button disabled={keep.busy} onClick={() => keep.act(async () => { const next = goLater(), s = await api<Style>(`/reviews/${r.id}/style`, {}); next(`library/saved/style-${s.id}`); })}>Save as design choice</button><p className="muted small">Keeps how this was made, so your agents can do it again in any game.</p>{keep.note}</div>}
      {verdict[r.status] && <p className="verdict"><strong>{verdict[r.status]}</strong>{r.note && !r.sent_back && <> {r.note}</>}</p>}<NotePics r={r} game={s.game.id} />{r.sent_back > 0 && r.note && <Rich text={r.note} />}{!v && r.status === t.status && <Undo t={t} />}
    </div>}{!tabbed && bar.edge}</div>
    {v && <footer className="decide"><Remarks talk={talk} task={t.id} title={t.title} /><div className="row"><AskForThis t={t} ask={askOwn} /><span className="muted">Only {v.name} can approve, change or deny this.</span></div></footer>}
    {open && <footer className="decide" {...(ask !== 'deny' && paste.on)}>{a.note}{ask !== 'deny' && paste.shown}
      <textarea ref={noteBox} aria-label="Note for the agent" rows={2} placeholder={ask === 'deny' ? 'Why not? This helps the agents avoid it next time (optional)' : 'What should change? You can paste pictures too. (needed for "Request change")'} value={note} onChange={(e) => setNote(e.target.value)} />
      {ask === 'deny' ? <div className="row"><button className="danger" disabled={a.busy} onClick={() => decide('deny')}>Deny and put this work aside</button><button onClick={() => setAsk('')}>Back</button><span className="muted">The game stays as it is.</span></div>
        : <div className="row"><button className="approve" disabled={a.busy} onClick={() => decide('approve')}>Approve</button><button disabled={a.busy} onClick={change}>Request change</button><button className="danger-quiet" disabled={a.busy} onClick={() => { setAsk('deny'); noteBox.current?.focus(); }}>Deny</button></div>}
    </footer>}
  </article>;
}

// ------------------------------------------------------------------ trending
const HOUR = 3_600_000, RANGES = [{ name: '24 hours', hours: 24, step: 1 }, { name: '7 days', hours: 168, step: 2 }, { name: '30 days', hours: 720, step: 6 }];
function Spark({ h, id }: { h: History; id: number }) {
  const v = h.players[id] ?? [], n = v.filter((x): x is number => x !== null); if (n.length < 2) return null;
  const a = h.hours[0], b = h.hours.at(-1)!, lo = Math.min(...n), hi = Math.max(...n), x = (i: number) => 2 + (h.hours[i] - a) / (b - a || 1) * 92, y = (p: number) => 22 - (hi === lo ? 0.5 : (p - lo) / (hi - lo)) * 18;
  return <svg className="spark" viewBox="0 0 96 26" role="img" aria-label={`From ${num(n[0])} to ${num(n.at(-1)!)} players`}>{pieces(h.hours, v, 4).map((s) => s.length > 1 && <polyline key={s[0]} points={s.map((i) => `${x(i).toFixed(1)},${y(v[i]!).toFixed(1)}`).join(' ')} />)}</svg>;
}
function PlayersGraph({ id }: { id: number }) {
  const [range, setRange] = useState(1), r = RANGES[range], d = useLoad<History>(() => api(`/trends/history?ids=${id}&hours=${r.hours}&step=${r.step}`), `${id} ${range}`), h = d.data, v = h?.players[id] ?? [], enough = v.filter((x) => x !== null).length > 1;
  const at = (hour: number, full = false) => new Date(hour * HOUR).toLocaleString([], full ? { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' } : range === 0 ? { hour: 'numeric' } : { month: 'short', day: 'numeric' });
  return <section className="players"><div className="players-head"><h3>Players over time</h3><div className="seg" role="group" aria-label="How far back">{RANGES.map((x, i) => <button key={x.name} aria-pressed={i === range} onClick={() => setRange(i)}>{x.name}</button>)}</div></div>
    {d.error ? <p className="error small">{d.error}</p> : !h ? <p className="muted small">Loading…</p> : enough ? <Plot at={h.hours} values={v} step={r.step} say={(n, short) => short ? shortNum(n) : num(n)} when={at} about={`Players over ${r.name}`} unit="playing" /> : <p className="muted small">There are not enough numbers for this game yet. They are recorded while it is in Roblox's charts{h.since ? `, since ${at(h.since, true)}` : ''}.</p>}
    {h && !h.online && enough && <p className="muted small">These are only the times this app looked at the charts, so there can be gaps.</p>}</section>;
}

// ------------------------------------------------------------------ numbers of the live game
/** What Roblox can only count when the game itself reports it. */
function ReportMore({ n, ask }: { n: Numbers | null; ask: (text: string) => void }) {
  const ok = (what: string) => !n?.missing.includes(what), lacks = [!n?.funnels.length && ok("the steps the game reports") && 'at which step new players stop', !n?.money?.length && ok("the game's own money") && "what they earn and spend of the game's own money", !n?.events?.length && ok('the events the game reports') && 'what they do most'].filter((x): x is string => !!x); if (!lacks.length) return null;
  return <section className="report-more"><h2>Let the game report more</h2><p>Roblox cannot see {lacks.length > 1 ? `${lacks.slice(0, -1).join(', ')} or ${lacks.at(-1)}` : lacks[0]} unless your game reports it. An agent can build that in, free of charge. It starts with the next version you publish, and shows up here and in the Creator Hub about a day later.</p>
    <div><button onClick={() => ask(`Make our game report to Roblox ${lacks.join(', ')}, so I see it on the Numbers page and in the Creator Hub. Look at the game first, and show me a short list of the steps, the money and the events you would report before an agent builds it in.`)}>Ask the orchestrator</button></div></section>;
}
/** What new players did before and after an update. Roblox counts whole days in UTC, so the days do too. */
function DidItHelp({ id, again }: { id: number; again: number }) {
  const [pick, setPick] = useState(''), [own, setOwn] = useState(false), d = useLoad<UpdatePage>(() => api(`/games/${id}/numbers/update?${pick && `day=${pick}`}${again ? '&fresh=1' : ''}`), `${id} ${pick} ${again}`), kept = useRef<Extract<UpdatePage, { needs: null }> | null>(null);
  if (d.data && d.data.needs === null) kept.current = d.data; const list = kept.current, p = d.data?.needs === null ? d.data : null, e = p?.effect, chosen = pick || String(list?.day ?? '');
  const date = (day: number) => new Date(day * 24 * HOUR).toLocaleDateString([], { timeZone: 'UTC', month: 'short', day: 'numeric' }), span = (from: number, days: number) => days > 1 ? `${date(from)} to ${date(from + days - 1)}` : date(from), iso = (day: string) => day ? new Date(Number(day) * 24 * HOUR).toISOString().slice(0, 10) : '', manual = own || (!!list && !list.updates.length);
  if (!list && !d.error) return d.data ? null : <section><h2>Did an update help?</h2><p className="muted small" role="status">Asking Roblox. This can take a minute…</p></section>;
  return <section className="helped"><h2>Did an update help?</h2>
    {list && <div className="row">{list.updates.length > 0 && <label>Update <select value={own ? 'own' : chosen} onChange={(x) => { if (x.target.value === 'own') setOwn(true); else { setOwn(false); setPick(x.target.value); } }}>{list.updates.map((u) => <option key={u.day} value={u.day}>{new Date(u.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}{u.times > 1 ? ` (last of ${u.times} that day)` : ''}</option>)}{!own && chosen && !list.updates.some((u) => String(u.day) === chosen) && <option value={chosen}>{date(Number(chosen))}</option>}<option value="own">Another day…</option></select></label>}
      {manual && <label>{list.updates.length ? 'Day' : 'Day of the update'} <input type="date" value={iso(chosen)} max={new Date().toISOString().slice(0, 10)} onChange={(x) => { const t = Date.parse(x.target.value); if (t) setPick(String(t / (24 * HOUR))); }} /></label>}</div>}
    {list && !list.updates.length && <p className="muted small">{list.listed ? 'Roblox lists no update of the last eight weeks.' : 'Roblox did not say when your updates went out.'} Choose the day yourself.</p>}
    {d.error ? <div className="row"><p className="error small" role="alert">{d.error}</p><button onClick={() => void d.reload()}>Try again</button></div> : !p ? <p className="muted small" role="status">Asking Roblox. This can take a minute…</p> : p.day === null ? null : !e ? <p>Players have not had this update for a full day yet. Roblox counts whole days, so look again in a day or two.</p>
      : <><p className="muted small">New players of {span(e.before, e.days)}, before it, and of {span(e.after, e.days)}, after it. The day of the update is left out, and days are in UTC, like Roblox counts them.{e.others.length > 0 && ` Other updates went out in that time too, on ${e.others.map(date).join(', ')}, so they count in this.`}</p>
        {e.groups.length ? <div className="numbers-two">{e.groups.map((g) => <BeforeAfter key={g.name} g={g} />)}</div> : <p>Roblox has no new players for these days.</p>}
        {e.groups.length > 0 && <p className="muted small">Who came in the last days had less time to get far, so late steps can still go up.</p>}</>}
  </section>;
}
function BeforeAfter({ g }: { g: Compared }) {
  const cell = (x: Compared['steps'][number]['before']) => <td className="n">{x ? <>{share(x.share)}<small className="muted">{num(x.players)}</small></> : <span className="muted">None</span>}</td>;
  return <div className="before-after"><h3>{g.name}</h3>{!g.enough ? <p className="small">Too few new players to tell: {num(g.joined[0])} before and {num(g.joined[1])} after. It takes at least 30 each, better a few hundred.</p> : g.most ? <p className="small"><strong>Clearest change: {g.most.after > g.most.before ? 'better' : 'worse'} at "{g.most.label}".</strong> Of those who got to the step before, {share(g.most.before)} went on before the update and {share(g.most.after)} after it.</p> : g.steps.some((s) => s.change === 'better' || s.change === 'worse') ? null : <p className="small">No clear change. The differences are small enough to be chance.</p>}
    <table className="bars"><thead><tr><th scope="col">Step</th><th scope="col" className="n">Before</th><th scope="col" className="n">After</th><th scope="col" className="n">Change</th></tr></thead><tbody>{g.steps.map((s) => { const points = s.before && s.after ? Math.round(s.after.share * 100) - Math.round(s.before.share * 100) : 0; return <tr key={s.label}><th scope="row">{s.label}</th>{cell(s.before)}{cell(s.after)}<td className={`n ${s.change === 'better' ? 'up' : s.change === 'worse' ? 'down' : 'muted'}`}>{s.change === 'better' || s.change === 'worse' ? <>{s.change === 'better' ? '▲' : '▼'} {Math.abs(points) || '<1'}<small>points {s.change}</small></> : s.change === 'same' ? <small>Not clear</small> : ''}</td></tr>; })}</tbody></table></div>;
}
function NumbersPageView({ id, ask }: { id: number; ask: (text: string) => void }) {
  const [again, setAgain] = useState(0), asked = useRef(0), d = useLoad<NumbersPage>(() => { const fresh = asked.current !== again; asked.current = again; return api(`/games/${id}/numbers${fresh ? '?fresh=1' : ''}`); }, `${id} ${again}`), more = d.data?.needs === null && !!d.data.more, [pick, setPick] = useState<LineId>('players'), n = d.data?.numbers, needs = d.data?.needs, l = n?.lines.find((x) => x.id === pick) ?? n?.lines[0], hours = useMemo(() => n ? Array.from({ length: l?.days.length ?? 0 }, (_, i) => (n.from + i) * 24) : [], [n, l]);
  useEffect(() => { if (!more) return; const t = setTimeout(() => void d.reload(), 5000); return () => clearTimeout(t); }, [d.data]);
  const key = <KeyLink>API Keys in the Creator Hub</KeyLink>, day = (h: number, full = false) => new Date(h * HOUR).toLocaleDateString([], { timeZone: 'UTC', month: 'short', day: 'numeric', ...(full && { weekday: 'short' }) }), retry = <button onClick={() => setAgain(again + 1)}>Check again</button>;
  let stay = 1; const left = n?.leaving.map((x) => { stay -= x.share; return { label: x.label, part: x.share, text: share(x.share), note: `${share(Math.max(0, stay))} still there` }; }) ?? [], top = Math.max(...(n?.leaving.map((x) => x.share) ?? [1]), 0.01), most = Math.max(...(n?.sells.map((x) => x.robux) ?? [1]), 1);
  return <div className="scroll numbers"><header className="sale-head"><div><h1>Numbers</h1><p className="muted">{n ? `How your published game is doing. Read from Roblox ${when(n.at)}; Roblox itself counts by the day.` : 'How your published game is doing, from Roblox.'}</p></div>{n && retry}</header>
    {d.error ? <p className="error" role="alert">{keyed(d.error)} {retry}</p> : !d.data ? <p className="working" role="status"><span className="dot running" /> Asking Roblox. This can take a minute…</p>
      : needs === 'link' ? <p>This game is not on Roblox yet. Put it there, or connect it, on the <a href="#roblox">Roblox page</a>.</p> : needs === 'key' ? <p>Save a Roblox API key on the <a href="#roblox">Roblox page</a> first.</p>
      : needs ? <div className="numbers-key"><h2>Your key may not read numbers yet</h2><ol><li>Open {key} and edit your key.</li><li>Under Access Permissions, add <strong>universe-analytics</strong>.</li><li>Choose this game in it, and tick <strong>universe.analytics:read</strong>.</li><li>Save the key. It stays the same, so you do not have to paste it here again.</li></ol><div className="row">{retry}</div></div>
      : n && !n.lines.length ? <p>Roblox has no numbers for this game yet. They show up once people have played the published game for a day or two.</p>
      : n && <><section><h2>What to fix first</h2>{n.few ? <p className="muted">There are too few players so far to draw conclusions. Once a few hundred have played, this says where to start.</p> : n.fix.length ? <><ol className="fixes">{n.fix.slice(0, 3).map((f) => <li key={f.id}><div><strong>{f.title}</strong><p>{f.why}</p></div><button onClick={() => ask(f.ask)} aria-label={`Ask the orchestrator: ${f.title}`}>Ask the orchestrator</button></li>)}</ol><p className="muted small">In the order players meet them. What counts as low is this app's rule of thumb, not Roblox's.{n.fix.length > 3 ? ` Later: ${n.fix.slice(3).map((f) => f.title.toLowerCase()).join(', ')}.` : ''}</p></> : <p className="ok">Nothing stands out. New things to do in the game will help more than fixes.</p>}</section>
        <section><h2>Last 28 days</h2><div className="tiles">{n.lines.map((x) => { const c = x.now !== null && x.before ? x.now / x.before - 1 : null, f = LINES[x.id]; return <button key={x.id} aria-pressed={x.id === l!.id} onClick={() => setPick(x.id)}><span>{f.name}</span><strong>{x.now === null ? 'None yet' : f.say(x.now)}</strong><small className="muted">{c === null ? 'Nothing to compare yet' : Math.abs(c) < 0.03 ? 'Same as the 28 days before' : `${c > 0 ? '▲' : '▼'} ${Math.round(Math.abs(c) * 100)}% ${c > 0 ? 'more' : 'less'} than before`}</small></button>; })}</div>
          <div className="numbers-graph"><h3>{LINES[l!.id].name}</h3><p className="muted small">{LINES[l!.id].about}</p>{l!.days.filter((x) => x !== null).length > 1 ? <Plot at={hours} values={l!.days} step={24} say={LINES[l!.id].say} when={day} about={LINES[l!.id].name} unit={LINES[l!.id].unit} column="Day" wide /> : <p className="muted small">There is only one day so far.</p>}</div></section>
        <DidItHelp id={id} again={again} />
        <div className="numbers-two">{left.length > 0 && <section><h2>When new players leave</h2><p className="muted small">How long the first visit of new players lasted.</p><Bars head={['Minutes', 'Left in that time']} rows={left.map((x) => ({ ...x, part: x.part / top }))} /></section>}
          {(n.money ?? []).map((m) => <section key={`money ${m.name}`}><h2>{m.name} in the game</h2><p className="muted small">What players earned and spent in 28 days.{m.wallet !== null && ` A player has ${num(Math.round(m.wallet))} on average.`}</p>{(['earned', 'spent'] as const).map((k) => m[k].length > 0 && <Bars key={k} head={[k === 'earned' ? 'Earned' : 'Spent', m.name]} rows={m[k].map((x) => ({ label: KINDS[x.label] ?? x.label, part: x.amount / Math.max(...m.earned.map((y) => y.amount), ...m.spent.map((y) => y.amount)), text: shortNum(x.amount) }))} />)}</section>)}
          {more && !n.events?.length && <section><h2>What players do</h2><p className="muted small" role="status">Still asking Roblox. It only answers so many questions a minute…</p></section>}
          {!!n.events?.length && <section><h2>What players do</h2><p className="muted small">Events your game reports, in 28 days.</p><Bars head={['Event', 'Times']} rows={n.events.map((e) => ({ label: e.name.replace(/([a-z])([A-Z])/g, '$1 $2'), part: e.times / n.events![0].times, text: shortNum(e.times), note: `${num(e.players)} players` }))} /></section>}
          {n.funnels.map((f) => <section key={f.name}><h2>{f.name}</h2><p className="muted small">How many players got to each step.</p><Bars head={['Step', 'Players']} rows={f.steps.map((s, i) => ({ label: s.label, part: s.players / (f.steps[0].players || 1), text: num(s.players), note: i ? `${share(Math.max(0, 1 - s.players / (f.steps[i - 1].players || 1)))} lost` : undefined }))} /></section>)}
          {n.sells.length > 0 && <section><h2>What sells</h2><p className="muted small">Robux players spent in 28 days.</p><Bars head={['Item', 'Robux']} rows={n.sells.map((x) => ({ label: x.name, part: x.robux / most, text: num(Math.round(x.robux)) }))} /></section>}
          {(n.page || n.crashes) && <section><h2>Also</h2>{n.page && <p>{num(n.page.seen)} people were shown the game on Roblox and {num(n.page.played)} played it, {share(n.page.played / n.page.seen)}.</p>}{n.crashes && <p>{num(n.crashes.count)} crashes in {num(n.crashes.visits)} visits, {share(n.crashes.count / n.crashes.visits)}.</p>}</section>}</div>
        {!more && <ReportMore n={n} ask={ask} />}
        {n.missing.length > 0 && <p className="muted small">Roblox did not give this just now: {n.missing.join(', ')}.</p>}</>}
    {!d.error && !!d.data && needs !== 'link' && !n?.lines.length && <ReportMore n={null} ask={ask} />}</div>;
}
function TrendsPage({ onUse }: { onUse: (text: string) => void }) {
  const bar = useBar('drawer', false), [force, setForce] = useState(0), t = useLoad<Trends>(() => api(`/trends${force ? '?refresh' : ''}`), 'trends');
  const [chart, setChart] = useState('top-trending'), [genre, setGenre] = useState(''), [find, setFind] = useState(''), [open, setOpen] = useState<TrendGame | null>(null), [picks, setPicks] = useState<TrendGame[]>([]);
  useEffect(() => { if (force) t.reload(); }, [force]);
  const c = t.data?.charts.find((x) => x.id === chart) ?? t.data?.charts[0];
  const past = useLoad<History>(c ? () => api(`/trends/history?ids=${c.games.slice(0, 100).map((g) => g.universeId).join(',')}&hours=168&step=4`) : null, `${c?.id} ${t.data?.fetched}`), week = past.data && past.data.hours.length > 1 ? past.data : null;
  const genres = useMemo(() => { const m = new Map<string, number>(); c?.games.forEach((g) => m.set(g.genre, (m.get(g.genre) ?? 0) + 1)); return [...m].sort((a, b) => b[1] - a[1]); }, [c]);
  const list = c?.games.map((g, i) => ({ g, rank: i + 1 })).filter(({ g }) => (!genre || g.genre === genre) && g.name.toLowerCase().includes(find.toLowerCase())) ?? [];
  const has = (g: TrendGame) => picks.some((p) => p.universeId === g.universeId), toggle = (g: TrendGame) => setPicks(has(g) ? picks.filter((p) => p.universeId !== g.universeId) : [...picks, g].slice(-6));
  const use = () => onUse(picks.length ? `Look at these Roblox games: ${picks.map((p) => `${p.name} (${p.universeId})`).join(', ')}. What makes them work, and what original game ideas could we make that use the same strengths?`
    : `Look at the "${c?.name}" chart on Roblox${genre ? `, ${genre} games,` : ''} and suggest three original game ideas we could realistically build.`);
  return <div className={`trends-page ${open ? `split ${bar.className}` : ''}`} style={bar.style}><div className="scroll">
    <header className="trends-head"><div><h1>Trending on Roblox</h1>{c && <p className="muted">{c.about}</p>}</div><button className="primary" disabled={!c} onClick={use}>{picks.length ? `Get ideas from ${picks.length} game${picks.length > 1 ? 's' : ''}` : 'Get ideas from this chart'}</button></header>
    {t.error && <p className="error">{t.error} <button onClick={() => t.reload()}>Try again</button></p>}{!t.data && !t.error && <p className="muted">Loading Roblox's charts…</p>}
    {t.data && c && <><div className="seg" role="group" aria-label="Chart">{t.data.charts.map((x) => <button key={x.id} aria-pressed={x.id === c.id} onClick={() => { setChart(x.id); setGenre(''); }}>{x.name}</button>)}</div>
      <div className="filters"><input type="search" aria-label="Find a game" placeholder="Find a game" value={find} onChange={(e) => setFind(e.target.value)} /><select aria-label="Genre" value={genre} onChange={(e) => setGenre(e.target.value)}><option value="">All genres</option>{genres.map(([g, n]) => <option key={g} value={g}>{g} ({n})</option>)}</select>
        <span className="muted">Updated {new Date(t.data.fetched).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span><button className="quiet" onClick={() => setForce(force + 1)}>Refresh</button></div>
      <table className="trend"><thead><tr><th scope="col"><span className="sr">Pick</span></th><th scope="col" className="n">#</th><th scope="col">Game</th><th scope="col">Genre</th><th scope="col" className="n">Playing now</th>{t.data.comparedTo && <th scope="col" className="n">Since {new Date(t.data.comparedTo).toLocaleDateString([], { weekday: 'short' })}</th>}{week && !open && <th scope="col">Last 7 days</th>}<th scope="col" className="n">Liked</th></tr></thead>
        <tbody>{list.map(({ g, rank }) => { const d = g.before ? g.players / g.before - 1 : null; return <tr key={g.universeId} className={open?.universeId === g.universeId ? 'on' : ''}><td><input type="checkbox" aria-label={`Use ${g.name} for ideas`} checked={has(g)} onChange={() => toggle(g)} /></td><td className="n rank">{rank}</td>
          <th scope="row"><button onClick={() => setOpen(g)}>{g.icon ? <img src={g.icon} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span className="noicon" />}<span>{g.name}</span></button></th><td>{g.genre}</td><td className="n">{num(g.players)}</td>{t.data!.comparedTo && <td className={`n ${d === null ? '' : d >= 0 ? 'up' : 'down'}`}>{d === null ? 'New' : `${d >= 0 ? '+' : '−'}${Math.abs(d * 100).toFixed(0)}%`}</td>}{week && !open && <td><Spark h={week} id={g.universeId} /></td>}<td className="n">{g.likes === null ? '' : `${Math.round(g.likes * 100)}%`}</td></tr>; })}</tbody></table>
      {!list.length && <p className="muted">No games match.</p>}{!t.data.comparedTo && <p className="muted small">Change over time shows up here once there are numbers from a day ago to compare with.</p>}</>}
  </div>{open && <TrendDetail key={open.universeId} g={open} picked={has(open)} toggle={() => toggle(open)} close={() => setOpen(null)} />}{open && bar.edge}</div>;
}
function TrendDetail({ g, picked, toggle, close }: { g: TrendGame; picked: boolean; toggle: () => void; close: () => void }) {
  const d = useLoad<any>(() => api(`/trends/${g.universeId}`), g.universeId), day = (x: string) => new Date(x).toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' });
  return <aside className="drawer" aria-label={g.name}><header><div><p className="status">{d.data?.genre || g.genre}</p><h2>{g.name}</h2></div><button onClick={close}>Close</button></header>
    <div className="log"><PlayersGraph id={g.universeId} />{d.error && <p className="error">{d.error}</p>}{!d.data && !d.error && <p className="muted">Loading…</p>}{d.data && <><dl><div><dt>Playing now</dt><dd>{num(d.data.players)}</dd></div><div><dt>Visits</dt><dd>{num(d.data.visits)}</dd></div><div><dt>Favorites</dt><dd>{num(d.data.favorites)}</dd></div><div><dt>Server size</dt><dd>{d.data.maxPlayers}</dd></div><div><dt>Made</dt><dd>{day(d.data.created)}</dd></div><div><dt>Last update</dt><dd>{day(d.data.updated)}</dd></div></dl><p className="muted">By {d.data.creator}</p><p className="desc">{d.data.description}</p></>}</div>
    <footer className="row"><button className="primary" onClick={toggle}>{picked ? 'Remove from ideas' : 'Use for ideas'}</button><a className="btn" href={`https://www.roblox.com/games/${g.placeId}`} target="_blank" rel="noreferrer">Open on Roblox</a></footer></aside>;
}
createRoot(document.getElementById('root')!).render(<StrictMode><Root /></StrictMode>);
