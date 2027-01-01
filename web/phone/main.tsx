// Brick Foreman on a phone: what waits for the owner, the chat, and what the agents are doing. Everything comes from the app on the PC over line.ts.
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { PhoneApp, PhoneCard, PhoneGame, PhoneMessage, PhonePicture, PhoneReview, PhoneTask } from '../../server/phoneapp.ts';
import { Rich } from '../src/rich.tsx';
import { Files, Heard, Models } from './deep.tsx';
import { connect, type Now } from './line.ts';
import { GameNumbers, OnRoblox, Usage } from './looking.tsx';
import { Feedback, Library, Trending } from './more.tsx';
import { usePictures } from './send.tsx';
import { load, Shown } from './pic.tsx';
import { can, isOn, renew, turnOff, turnOn } from './push.ts';
import './style.css';

type Games = { id: number; name: string; asks: number; ready: number }[];
type Ask = ReturnType<typeof connect>['ask'];
const WAY = { github: 'GitHub', discord: 'Discord' }, STATUS: Record<string, string> = { queued: 'Up next', running: 'Working', checking: 'Being checked', waiting: 'Needs your answer', review: 'Ready for review', approved: 'Approved', undone: 'Undone', denied: 'Denied', unneeded: 'Already done', stopped: 'Stopped', failed: 'Hit a problem' };
const time = (t: number) => { const d = new Date(t), today = new Date().toDateString() === d.toDateString(); return d.toLocaleString([], { ...(today ? {} : { month: 'short', day: 'numeric' }), hour: 'numeric', minute: '2-digit' }); };
const span = (ms: number) => { const m = Math.floor(ms / 60_000); return m < 1 ? 'under a minute' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
const phase = (t: PhoneTask) => STATUS[t.busy && t.status !== 'checking' ? 'running' : t.status] ?? t.status;

/** Runs something once, and shows what went wrong beside it. */
function useAct() {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), on = useRef(false);
  const act = async (f: () => Promise<unknown>) => { if (on.current) return false; on.current = true; setBusy(true); setError(''); try { await f(); return true; } catch (e: any) { setError(e.message); return false; } finally { on.current = false; setBusy(false); } };
  return { busy, act, note: error && <p className="error" role="alert">{error}</p> };
}

/** Loaded only when asked for: a video uses up mobile data. */
function Video({ ask, p }: { ask: Ask; p: PhonePicture }) {
  const [url, setUrl] = useState(''), a = useAct();
  return <figure>{url ? <video src={url} controls playsInline autoPlay muted /> : <div className="still">{p.shot && <Shown ask={ask} path={p.shot} alt="" />}<button className="primary" disabled={a.busy} onClick={() => a.act(async () => setUrl(await load(ask, p.video!)))}>{a.busy ? 'Loading video' : 'Play video'}</button></div>}{a.note}<figcaption>{p.name}</figcaption></figure>;
}

/** Notifications: a button in the menu, and once as a card on the first page. */
function Notes({ ask, card = false }: { ask: Ask; card?: boolean }) {
  const a = useAct(), [on, setOn] = useState(isOn), [hidden, setHidden] = useState(() => localStorage.getItem('no-notes') === '1'), way = can(), hide = () => { localStorage.setItem('no-notes', '1'); setHidden(true); };
  const how = way === 'home' ? 'For notifications on an iPhone, put this page on your home screen: open it in Safari, press Share, then Add to Home Screen. Open it from there and link it once more.' : way === 'blocked' ? 'Notifications are blocked. Allow them for this page in the settings of your phone.' : way === 'no' ? 'This browser cannot show notifications.' : '';
  const flip = () => a.act(async () => { await (on ? turnOff(ask) : turnOn(ask)); setOn(!on); });
  if (!card) return how ? <p className="muted small">{how}</p> : <><button disabled={a.busy} onClick={flip}>{on ? 'Turn off notifications' : 'Turn on notifications'}</button>{a.note}</>;
  if (on || hidden || way === 'no' || way === 'blocked') return null;
  return <section className="tip"><p>{how || 'Your phone can tell you when a question or finished work waits.'}</p>{a.note}<div className="row">{!how && <button className="primary" disabled={a.busy} onClick={flip}>Turn on</button>}<button disabled={a.busy} onClick={hide}>{how ? 'OK' : 'Not now'}</button></div></section>;
}
function Waits({ g, ask, again }: { g: PhoneGame; ask: Ask; again: () => void }) {
  const ready = g.tasks.filter((t) => t.review), stuck = g.tasks.filter((t) => !t.busy && ['failed', 'stopped'].includes(t.status));
  if (!g.cards.length && !ready.length && !stuck.length) return <><Notes ask={ask} card /><div className="empty"><h2>Nothing waits for you</h2><p>{g.tasks.some((t) => t.busy) ? 'Your agents are working. Questions and finished work show up here.' : 'Tell the orchestrator what to do next in the chat.'}</p></div></>;
  return <div className="list"><Notes ask={ask} card />
    {g.cards.length > 0 && <section><h2>Questions</h2>{g.cards.map((c) => <Card key={c.id} c={c} ask={ask} again={again} />)}</section>}
    {ready.length > 0 && <section><h2>Ready for review</h2>{ready.map((t) => <a key={t.id} className="item" href={`#review/${t.review}`}>{t.shot && <Shown ask={ask} path={t.shot} alt="" />}<span><strong>{t.title}</strong><small>{t.agent}</small></span></a>)}</section>}
    {stuck.length > 0 && <section><h2>Stopped</h2>{stuck.map((t) => <Work key={t.id} t={t} />)}</section>}
  </div>;
}
const drafts = new Map<string, string>();
/** What was typed stays, also when the page changes or something goes wrong. */
function useDraft(key: string) { const [v, set] = useState(drafts.get(key) ?? ''); return [v, (x: string) => { drafts.set(key, x); set(x); }] as const; }
function Card({ c, ask, again }: { c: PhoneCard; ask: Ask; again: () => void }) {
  const a = useAct(), [own, setOwn] = useDraft(`card ${c.id}`), send = (text: string) => a.act(async () => { await ask('answer', { card: c.id, text }); setOwn(''); again(); });
  return <article className="card"><p className="muted small">{c.from} asks</p><div className="said"><Rich text={c.question} /></div>
    {c.notes?.map((n, i) => <dl key={i}><dt>{n.path}, now</dt><dd className="old">{n.find}</dd><dt>Then</dt><dd className="new">{n.replace || 'Taken out'}</dd></dl>)}
    {c.pc ? <p className="onpc">This changes your live game or your rules, so you can only answer it on your PC.</p> : <>
      {c.options.length > 0 && <div className="options">{c.options.map((o) => <button key={o.label} disabled={a.busy} onClick={() => send(o.label)}><strong>{o.label}</strong>{o.detail && <span>{o.detail}</span>}</button>)}</div>}
      <form className="own" onSubmit={(e) => { e.preventDefault(); if (own.trim()) void send(own); }}><input aria-label="Your own answer" placeholder="Or type your own answer" value={own} onChange={(e) => setOwn(e.target.value)} /><button disabled={a.busy || !own.trim()}>Send</button></form></>}{a.note}</article>;
}
function Work({ t }: { t: PhoneTask }) {
  return <a className="item" href={t.review ? `#review/${t.review}` : `#task/${t.id}`}><span className={`dot ${t.busy ? 'running' : t.status}`} /><span><strong>{t.title}</strong><small>{phase(t)}, {t.agent}{t.since ? `, ${span(Date.now() - t.since + t.worked)}` : ''}</small>{(t.busy ? t.line : t.error) && <small className="step">{t.busy ? t.line : t.error}</small>}</span></a>;
}
/** Pages behind the menu. Settings and the Admin page stay on the PC. */
const IN_MENU = ['work', 'usage', 'numbers', 'roblox', 'feedback', 'library', 'trending'];
/** A pull with the finger, up or down. */
const pull = (then: () => void, way: 'up' | 'down') => { let from = 0; return { onTouchStart: (e: React.TouchEvent) => { from = e.touches[0].clientY; }, onTouchEnd: (e: React.TouchEvent) => { const by = e.changedTouches[0].clientY - from; if (way === 'up' ? by < -30 : by > 60) then(); } }; };
/** The menu that comes up from the bottom. The bar with the pages stays in sight below it. */
function Menu({ page, working, close, children }: { page: string; working: number; close: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null), down = useRef({ top: 0, ...pull(close, 'down') }); useEffect(() => { box.current!.focus({ preventScroll: true }); const f = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); }; addEventListener('keydown', f); return () => removeEventListener('keydown', f); }, []);
  return <div className="over" onClick={(e) => { if (e.target === e.currentTarget) close(); }}><div className="drawer" role="dialog" aria-label="Menu" tabIndex={-1} ref={box} onTouchStart={(e) => { down.current.top = box.current!.scrollTop; down.current.onTouchStart(e); }} onTouchEnd={(e) => { if (down.current.top <= 0) down.current.onTouchEnd(e); }}>
    <span className="grip" aria-hidden="true" /><div className="two-wide">{[['work', 'Agents', working ? `${working} working now` : 'Nobody works now'], ['usage', 'Usage', 'What is left'], ['numbers', 'Numbers', 'How your game does'], ['roblox', 'Roblox page', 'What players see'], ['feedback', 'Feedback', 'What players wrote'], ['library', 'Library', 'Models and styles'], ['trending', 'Trending', 'Played on Roblox']].map(([x, name, what]) => <a key={x} className="item" href={`#${x}`} onClick={close} aria-current={page === x ? 'page' : undefined}><span><strong>{name}</strong><small>{what}</small></span></a>)}</div>
    <h2>This phone</h2>{children}</div></div>;
}
/** An update, or everybody paused. It is about the app, so it stands above every page. */
function AppBar({ v, ask, set, later, setLater }: { v: PhoneApp; ask: Ask; set: (v: PhoneApp) => void; later: boolean; setLater: () => void }) {
  const a = useAct(), go = (what: string, body = {}) => a.act(async () => { const r = await ask<PhoneApp | null>(what, body); if (r) set(r); }), u = v.updating, n = u?.names.length ?? 0;
  if (u) return <section className="appbar" role="status" aria-label="Update"><p><strong>{u.closing ? 'Updating Brick Foreman.' : 'Getting ready to update.'}</strong> {u.closing ? 'This page connects again by itself.' : n ? `${n === 1 ? 'One is' : `${n} are`} still finishing a step, for up to 5 minutes.` : u.other ? `Waiting for ${u.other}.` : ''}</p>{a.note}{!u.closing && <div className="row">{n > 0 && <button disabled={a.busy} onClick={() => go('updateHurry')}>Don't wait</button>}<button disabled={a.busy} onClick={() => go('updateStop')}>Cancel</button></div>}</section>;
  return <>{v.ready && !later && <section className="appbar" role="status" aria-label="Update"><p><strong>{v.ready.name ? `Brick Foreman ${v.ready.name}` : 'A newer build of Brick Foreman'} is ready.</strong> Your agents pause for it and go on by themselves.</p>{a.note}<div className="row"><button disabled={a.busy} onClick={setLater}>Later</button><button className="primary" disabled={a.busy} onClick={() => go('updateNow')}>{a.busy ? 'Starting' : 'Update now'}</button></div></section>}
    {v.paused && <section className="appbar" role="status" aria-label="Paused"><p><strong>You paused all agents.</strong> {v.paused.finishing ? `${v.paused.finishing === 1 ? 'One is' : `${v.paused.finishing} are`} still finishing a step.` : 'The orchestrator still answers you.'}</p>{(!v.ready || later) && a.note}<div className="row"><button className="primary" disabled={a.busy} onClick={() => go('pauseAll', { on: false })}>Let them go on</button></div></section>}</>;
}
/** In every game at once, on the page of the agents. */
function PauseAll({ v, ask, set }: { v: PhoneApp; ask: Ask; set: (v: PhoneApp) => void }) {
  const a = useAct(); if (v.paused || v.updating) return null;
  return <div className="pauseall"><button disabled={a.busy} onClick={() => a.act(async () => { const r = await ask<PhoneApp | null>('pauseAll', { on: true }); if (r) set(r); })}>Pause all agents</button>{a.note}<p className="muted small">In every game. They finish their step first, and nobody starts until you let them go on.</p></div>;
}
function Tasks({ g, children }: { g: PhoneGame; children?: ReactNode }) {
  const over = ['approved', 'undone', 'denied', 'unneeded'], on = g.tasks.filter((t) => t.busy), next = g.tasks.filter((t) => !t.busy && !over.includes(t.status)), old = g.tasks.filter((t) => over.includes(t.status));
  if (!g.tasks.length) return <div className="empty"><h2>No tasks yet</h2><p>Tell the orchestrator in the chat what you want to make.</p>{children}</div>;
  return <div className="list">{children}{([['Working now', on], ['Waiting', next], ['Done', old]] as const).map(([name, l]) => l.length > 0 && <section key={name}><h2>{name}</h2>{l.map((t) => <Work key={t.id} t={t} />)}</section>)}</div>;
}

function Chat({ g, messages, ask, older, big }: { g: PhoneGame; messages: PhoneMessage[]; ask: Ask; older: () => Promise<unknown>; big: (u: string, alt: string) => void }) {
  const [text, setText] = useDraft(`chat ${g.id}`), pics = usePictures(ask, g.id, `chat ${g.id}`), a = useAct(), up = useAct(), box = useRef<HTMLDivElement>(null), stick = useRef(true), last = messages.at(-1)?.id;
  useEffect(() => { if (stick.current) box.current!.scrollTop = box.current!.scrollHeight; }, [last, g.writing, g.busy, g.line]);
  return <div className="chat"><div className="log" ref={box} onLoadCapture={() => { if (stick.current) box.current!.scrollTop = box.current!.scrollHeight; }} onScroll={(e) => { const x = e.currentTarget; stick.current = x.scrollHeight - x.scrollTop - x.clientHeight < 80; }}>
    {messages.length >= 40 && <button className="quiet" disabled={up.busy} onClick={() => { stick.current = false; const x = box.current!, from = x.scrollHeight - x.scrollTop; void up.act(older).then(() => requestAnimationFrame(() => { x.scrollTop = x.scrollHeight - from; })); }}>Show older messages</button>}{up.note}
    {!messages.length && <div className="empty"><h2>What are we making?</h2><p>Describe it to the orchestrator.</p></div>}
    {messages.map((m) => <div key={m.id} className={`msg ${m.role}`}><p className="when">{m.role === 'assistant' && <strong>Orchestrator </strong>}{time(m.created)}</p>{m.pictures.length > 0 && <div className="pics">{m.pictures.map((p, i) => <Shown key={p} ask={ask} path={p} alt={`Picture ${i + 1}`} big={big} />)}</div>}<div className="said"><Rich text={m.text} /></div></div>)}
    {g.writing && <div className="msg assistant"><p className="when"><strong>Orchestrator</strong></p><div className="said"><Rich text={g.writing} /></div></div>}
    {g.busy && <p className="thinking"><span className="dot running" />{g.writing ? 'Writing' : g.line ?? 'Thinking'}</p>}{g.unread > 0 && <p className="muted small">The orchestrator has not read your last {g.unread === 1 ? 'message' : `${g.unread} messages`} yet.</p>}</div>
    <form className="composer" onSubmit={(e) => { e.preventDefault(); if (!text.trim() && !pics.any) return; stick.current = true; void a.act(async () => { await ask('chat', { game: g.id, text, ...(pics.any && { pictures: pics.names }) }); setText(''); pics.clear(); }); }}>{a.note}{pics.shown}{pics.button}
      <textarea aria-label="Message to the orchestrator" placeholder="Message the orchestrator" rows={Math.min(6, Math.max(1, text.split('\n').length, Math.ceil(text.length / 38)))} value={text} onChange={(e) => setText(e.target.value)} />
      {g.busy && !text.trim() && !pics.any && !pics.busy ? <button type="button" disabled={a.busy} onClick={() => a.act(() => ask('hush', { game: g.id }))}>Stop</button> : <button className="primary" disabled={a.busy || pics.busy || (!text.trim() && !pics.any)}>{a.busy ? 'Sending' : 'Send'}</button>}</form></div>;
}

/** Loads something for a page of its own, and again when the PC says that something changed. */
function useLoaded<T>(ask: Ask, what: string, body: object, tick: unknown) {
  const [v, set] = useState<T | null>(null), [error, setError] = useState(''), key = JSON.stringify(body);
  useEffect(() => { set(null); setError(''); }, [key]); useEffect(() => { let on = true; ask<T>(what, body).then((x) => { if (on) { set(x); setError(''); } }, (e) => { if (on) setError(e.message); }); return () => { on = false; }; }, [key, tick]); return { v, error };
}
const Sheet = ({ title, sub, children, foot }: { title: string; sub: string; children: ReactNode; foot?: ReactNode }) => <div className="sheet"><header><button className="quiet" onClick={() => history.length > 1 ? history.back() : location.replace('#waiting')}>Back</button><div><h1>{title}</h1><p className="muted small">{sub}</p></div></header><div className="sheet-body">{children}</div>{foot}</div>;
function Review({ id, game, ask, tick, again, big }: { id: number; game: number; ask: Ask; tick: unknown; again: () => void; big: (u: string, alt: string) => void }) {
  const { v: r, error } = useLoaded<PhoneReview>(ask, 'review', { review: id }, tick), a = useAct(), [note, setNote] = useDraft(`review ${id}`), pics = usePictures(ask, game, `review ${id}`), [step, setStep] = useState<'' | 'change' | 'deny'>(''), [kept, keepPicks] = useDraft(`picks ${id}`), picks: Record<string, number> = kept ? JSON.parse(kept) : {};
  if (!r) return <Sheet title="Review" sub="">{error ? <p className="error">{error}</p> : <p className="muted">Loading</p>}</Sheet>;
  const decide = (action: 'approve' | 'change' | 'deny') => a.act(async () => { await ask('decide', { review: id, action, note: action === 'approve' ? '' : note, ...(action === 'change' && pics.any && { pictures: pics.names }), ...(action === 'approve' && kept && { sounds: picks }) }); setNote(''); keepPicks(''); pics.clear(); again(); location.replace('#waiting'); });
  const foot = r.open ? <div className="decide">{a.note}{step ? <>
      <label htmlFor="note">{step === 'change' ? 'What should change?' : 'Why not? This helps the agents next time. You can leave it empty.'}</label><textarea id="note" rows={3} autoFocus value={note} onChange={(e) => setNote(e.target.value)} />{step === 'change' && pics.shown}
      <div className="row"><button disabled={a.busy} onClick={() => setStep('')}>Back</button>{step === 'change' && pics.button}{step === 'change' ? <button className="primary" disabled={a.busy || pics.busy || (!note.trim() && !pics.any)} onClick={() => decide('change')}>Send to the agent</button> : <button className="danger" disabled={a.busy} onClick={() => decide('deny')}>Deny this work</button>}</div></>
    : <div className="row"><button className="approve" disabled={a.busy} onClick={() => decide('approve')}>{a.busy ? 'Approving' : 'Approve'}</button><button disabled={a.busy} onClick={() => setStep('change')}>Request change</button><button className="red" disabled={a.busy} onClick={() => setStep('deny')}>Deny</button></div>}</div> : undefined;
  return <Sheet title={r.title} sub={`${r.agent}, version ${r.version}`} foot={foot}>{error && <p className="error">{error}</p>}
    {!r.open && <p className="onpc">{{ approved: 'You approved this version.', denied: 'You denied this version.', changes: 'This version went back for a change.', undone: 'This version was undone.', replaced: 'A newer version replaced this one.' }[r.status] ?? 'This version is still being worked on.'}</p>}
    {r.asked && <><h2>What you asked for last time</h2><div className="said"><Rich text={r.asked} /></div></>}
    {r.pictures.filter((p) => p.video).map((p) => <Video key={p.video} ask={ask} p={p} />)}
    {r.pictures.filter((p) => !p.video).map((p, i) => <figure key={i}>{p.shot ? <Shown ask={ask} path={p.shot} alt={p.name} big={big} /> : <div className="two">{([['Before', p.before], ['After', p.after]] as const).map(([l, x]) => x && <div key={l}><Shown ask={ask} path={x} alt={`${p.name}, ${l.toLowerCase()}`} big={big} /><small>{l}</small></div>)}</div>}<figcaption>{p.name}</figcaption></figure>)}
    <Models ask={ask} list={r.models ?? []} />{r.sounds && <Heard ask={ask} review={id} picks={picks} pick={r.open ? (name, v) => keepPicks(JSON.stringify({ ...picks, [name]: v })) : undefined} />}
    <h2>What you get</h2><div className="said"><Rich text={r.summary} /></div>{r.details && <details><summary>More detail</summary><div className="said"><Rich text={r.details} /></div></details>}
    {r.check && <><h2>How to check it</h2><div className="said"><Rich text={r.check} /></div></>}
    {r.report && <><h2>What the Reviewer says</h2><div className="said"><Rich text={r.report} /></div></>}{r.checks.length > 0 && <><h2>Checked by the app</h2><ul>{r.checks.map((c) => <li key={c}>{c}</li>)}</ul></>}
    <Files ask={ask} review={id} files={r.files} />
    <p className="muted small">{r.models ? 'Trying it in Studio is' : '3D models, code and trying it in Studio are'} on your PC.</p></Sheet>;
}
function TaskPage({ t, game, ask, tick, again, big }: { t: PhoneTask | undefined; game: number; ask: Ask; tick: unknown; again: () => void; big: (u: string, alt: string) => void }) {
  const { v, error } = useLoaded<{ brief: string; events: { id: number; kind: string; text: string; image: string | null; /** Sent by the owner. */ pictures?: string[]; created: number }[] }>(ask, 'task', { task: t?.id ?? 0 }, tick), a = useAct(), [text, setText] = useDraft(`task ${t?.id}`), pics = usePictures(ask, game, `task ${t?.id}`);
  if (!t) return <Sheet title="Task" sub=""><p className="muted">This task is not in the list any more.</p></Sheet>;
  const open = !['approved', 'undone', 'denied', 'unneeded'].includes(t.status), waits = t.status === 'review' && !t.busy, can = open && !waits;
  return <Sheet title={t.title} sub={`${phase(t)}, ${t.agent}`} foot={can ? <form className="composer" onSubmit={(e) => { e.preventDefault(); void a.act(async () => { await ask('write', { task: t.id, text, ...(pics.any && { pictures: pics.names }) }); setText(''); pics.clear(); again(); }); }}>{a.note}{pics.shown}{pics.button}<textarea aria-label="Message to this agent" placeholder="Message this agent" rows={1} value={text} onChange={(e) => setText(e.target.value)} /><button className="primary" disabled={a.busy || pics.busy || (!text.trim() && !pics.any)}>Send</button></form> : undefined}>
    {t.review && <a className="button primary" href={`#review/${t.review}`}>Review it</a>}
    {can && <div className="row">{['stopped', 'failed'].includes(t.status) && !t.busy ? <button disabled={a.busy} onClick={() => a.act(async () => { await ask('resume', { task: t.id }); again(); })}>Let it go on</button> : <button disabled={a.busy} onClick={() => a.act(async () => { await ask('stop', { task: t.id }); again(); })}>Stop this agent</button>}</div>}
    {t.error && <p className="error">{t.error}</p>}{error && <p className="error">{error}</p>}
    {v && <><details><summary>What it was asked to do</summary><div className="said"><Rich text={v.brief} /></div></details><h2>What it did</h2><ol className="events">{v.events.toReversed().map((e) => <li key={e.id}><time>{time(e.created)}</time><div>{e.image && <Shown ask={ask} path={e.image} alt={e.text} big={big} />}{e.pictures?.map((p, i) => <Shown key={p} ask={ask} path={p} alt={`Picture ${i + 1} you sent`} big={big} />)}<span>{e.text}</span></div></li>)}</ol></>}</Sheet>;
}

const Gate = ({ title, children }: { title: string; children: ReactNode }) => <main className="gate"><img src="./icon.png" alt="" width="72" height="72" /><h1>{title}</h1>{children}</main>;
const WHY: Record<string, string> = { cancelled: 'The sign-in was cancelled.', banned: 'This account cannot be used here.', provider: 'Discord or GitHub did not answer properly just now. Try again in a moment.', notyet: 'This account cannot use the phone page yet. It is being tried out.' };

function App() {
  const [now, setNow] = useState<Now>({ at: 'starting' }), [games, setGames] = useState<Games>([]), [id, setId] = useState<number>(() => Number(localStorage.getItem('game')) || 0), [hash, setHash] = useState(location.hash.slice(1)), [why] = useState(WHY[location.hash.slice(1)] ?? '');
  const [g, setG] = useState<PhoneGame | null>(null), [messages, setMessages] = useState<PhoneMessage[]>([]), [tick, setTick] = useState(0), [big, setBig] = useState<{ url: string; alt: string } | null>(null), [menu, setMenu] = useState(false), [problem, setProblem] = useState(''), a = useAct(), [app, setApp] = useState<PhoneApp | null>(null), [later, setLater] = useState<string | null>(null);
  const told = useRef<(m: any) => void>(() => {}), line = useMemo(() => connect({ now: setNow, told: (m) => told.current(m) }), []), ask = line.ask, latest = useRef({ id: 0, last: 0, busy: false, again: false });
  useEffect(() => { const f = () => { setHash(location.hash.slice(1)); setBig(null); }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  const at = games.some((x) => x.id === id) ? id : games[0]?.id ?? 0;
  /** Only messages that are new travel. Never two requests at once. */
  const refresh = async () => {
    const l = latest.current; if (!l.id) return; if (l.busy) { l.again = true; return; } l.busy = true; const want = l.id;
    try { const v = await ask<PhoneGame>('game', { game: want, after: l.last }); if (want === l.id) { setG(v); setProblem(''); if (v.messages.length) { l.last = v.messages.at(-1)!.id; setMessages((m) => [...m, ...v.messages.filter((x) => !m.some((y) => y.id === x.id))]); } setTick((n) => n + 1); } } catch (e: any) { if (want === l.id) setProblem(e.message); }
    l.busy = false; if (l.again || l.id !== want) { l.again = false; void refresh(); }
  };
  told.current = (m) => { if (m.games) setGames(m.games); if (m.app) setApp(m.app); if (m.changed === latest.current.id) void refresh(); else if (m.changed) void ask<Games>('games').then(setGames, () => {}); if (m.writing === latest.current.id) setG((x) => x && { ...x, writing: m.text, busy: true }); };
  useEffect(() => { latest.current = { ...latest.current, id: at, last: 0 }; setG(null); setMessages([]); if (at) localStorage.setItem('game', String(at)); }, [at]);
  useEffect(() => { if (now.at === 'on') void refresh(); }, [now.at, at]);
  useEffect(() => { if (now.at === 'on') void ask<PhoneApp>('app').then(setApp, () => setApp(null)); }, [now.at]); // an older app on the PC does not know this
  const sign = (b: boolean) => void turnOff(now.at === 'on' ? ask : undefined).catch(() => {}).then(() => line.signOut(b));
  useEffect(() => { if (now.at === 'on') void renew(ask); }, [now.at]);
  // A notification opens its game and page: #go/2/review/12
  useEffect(() => { const f = (e: MessageEvent) => { if (typeof e.data?.go === 'string') location.hash = e.data.go; }; navigator.serviceWorker?.addEventListener('message', f); return () => navigator.serviceWorker?.removeEventListener('message', f); }, []);
  useEffect(() => { const m = hash.match(/^go\/(\d+)\/(waiting|review\/\d+)$/); if (m) { setId(Number(m[1])); history.replaceState(null, '', `#${m[2]}`); setHash(m[2]); } }, [hash]);

  if (!g || ['out', 'new', 'code', 'stranger'].includes(now.at)) {
    if (now.at === 'starting') return <Gate title="Brick Foreman"><p className="muted">Connecting to your PC</p></Gate>;
    if (now.at === 'out') return <Gate title="Brick Foreman on your phone">{why && <p className="error">{why}</p>}<p>Sign in with the same account as in Brick Foreman on your PC. You find it there under Settings, Accounts.</p>{(['discord', 'github'] as const).map((w) => <a key={w} className="button primary" href={`/signin/${w}?phone`}>Sign in with {WAY[w]}</a>)}</Gate>;
    if (now.at === 'new') return <Gate title="Link this phone">{now.why && <p className="onpc">{now.why}</p>}<ol><li>On your PC, open Settings, Phone.</li><li>Press "Link a phone" there.</li><li>Then press the button here. You get a code to type on your PC.</li></ol><button className="primary" disabled={a.busy} onClick={() => a.act(() => line.link())}>Link this phone</button>{a.note}<button className="quiet" onClick={() => sign(false)}>Sign out</button></Gate>;
    if (now.at === 'code') return <Gate title="Type this code on your PC"><p className="code" aria-label={now.code.split('').join(' ')}>{now.code.slice(0, 3)} {now.code.slice(3)}</p><p>Keep this page open until your PC says it is linked. Never give this code to anybody.</p></Gate>;
    if (now.at === 'stranger') return <Gate title="This is not the PC you linked"><p>Something answered that is not your PC, so the phone did not go on. If you set up your PC or the app again, link this phone once more. Otherwise, do not link it.</p><button onClick={() => sign(true)}>Forget the old link</button></Gate>;
    return <Gate title={now.at === 'nopc' ? 'Your PC is not connected' : now.at === 'on' ? games.length || problem ? 'Loading your game' : 'No games yet' : 'No connection'}><p>{now.at === 'nopc' ? 'Turn your PC on and open Brick Foreman. The phone has to be turned on there under Settings, Phone. This page connects by itself.' : now.at === 'on' ? problem || (games.length ? '' : 'Make your first game on your PC.') : 'Check the internet on your phone. This page tries again by itself.'}</p>{now.at !== 'on' && <button onClick={() => line.retry()}>Try again</button>}<button className="quiet" onClick={() => sign(false)}>Sign out</button></Gate>;
  }
  const [page, sub] = hash.split('/'), show = (url: string, alt: string) => setBig({ url, alt }), waiting = g.cards.length + g.tasks.filter((t) => t.review).length, working = g.tasks.filter((t) => t.busy).length, tab = page === 'chat' || IN_MENU.includes(page) ? page : 'waiting';
  return <div className="app">
    {now.at !== 'on' && <p className="lost" role="status">{app?.updating?.closing ? 'Brick Foreman is updating. This page connects again by itself.' : now.at === 'nopc' ? 'Your PC is not connected. What you see is from before.' : 'Connecting again'}</p>}{problem && now.at === 'on' && <p className="lost" role="status">{problem}</p>}
    {app && now.at === 'on' && <AppBar v={app} ask={ask} set={setApp} later={later === (app.ready?.name ?? null)} setLater={() => setLater(app.ready!.name)} />}
    {page === 'review' && sub ? <Review key={sub} id={Number(sub)} game={at} {...{ ask, tick }} again={refresh} big={show} /> : page === 'task' && sub ? <TaskPage key={sub} game={at} t={g.tasks.find((t) => t.id === Number(sub))} {...{ ask, tick }} again={refresh} big={show} /> : <>
      <header className="top">{games.length > 1 ? <select aria-label="Game" value={at} onChange={(e) => setId(Number(e.target.value))}>{games.map((x) => <option key={x.id} value={x.id}>{x.name}{x.id !== at && x.asks + x.ready ? ` (${x.asks + x.ready})` : ''}</option>)}</select> : <h1>{g.name}</h1>}</header>
      {g.paused && g.paused > Date.now() && <p className="lost">Your plan is used up. Agents go on at {time(g.paused)}.</p>}
      <main>{tab === 'chat' ? <Chat key={g.id} g={g} messages={messages} ask={ask} big={show} older={async () => { const old = await ask<PhoneMessage[]>('older', { game: g.id, before: messages[0].id }); setMessages((m) => [...old, ...m]); }} /> : tab === 'work' ? <Tasks g={g}>{app && <PauseAll v={app} ask={ask} set={setApp} />}</Tasks> : tab === 'usage' ? <Usage ask={ask} /> : tab === 'numbers' ? <GameNumbers key={g.id} ask={ask} game={g.id} /> : tab === 'roblox' ? <OnRoblox key={g.id} ask={ask} game={g.id} big={show} /> : tab === 'feedback' ? <Feedback key={g.id} ask={ask} game={g.id} /> : tab === 'library' ? <Library ask={ask} big={show} /> : tab === 'trending' ? <Trending ask={ask} /> : <Waits g={g} ask={ask} again={refresh} />}</main>
      <div className="bar">{menu && <Menu page={tab} working={working} close={() => setMenu(false)}><Notes ask={ask} /><button onClick={() => sign(false)}>Sign out</button><button className="red" onClick={() => { if (confirm('Unlink this phone? To use it again, you link it on your PC.')) sign(true); }}>Sign out and unlink this phone</button></Menu>}
      <nav aria-label="Pages" {...pull(() => setMenu(true), 'up')}>{([['waiting', 'Approvals', waiting], ['chat', 'Chat', 0]] as const).map(([x, name, n]) => <a key={x} href={`#${x}`} onClick={() => setMenu(false)} aria-current={x === tab ? 'page' : undefined}>{name}{n > 0 && <Fragment> <span className="badge ask">{n}</span></Fragment>}</a>)}<button className={IN_MENU.includes(tab) ? 'here' : ''} aria-expanded={menu} onClick={() => setMenu(!menu)}>Menu{working > 0 && <Fragment> <span className="badge" aria-label={`${working} ${working === 1 ? 'agent works' : 'agents work'}`}>{working}</span></Fragment>}</button></nav></div></>}
    {big && <div className="big" role="dialog" aria-label={big.alt}><button onClick={() => setBig(null)}>Close</button><div><img src={big.url} alt={big.alt} /></div></div>}
  </div>;
}
createRoot(document.getElementById('root')!).render(<App />);
