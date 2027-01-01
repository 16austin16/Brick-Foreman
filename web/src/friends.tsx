// Friends who linked their apps: who they are, what each may see, and a look at their games. Everything about a friend's game comes straight from their PC.
import { Component, lazy, Suspense, useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import type { FriendAssets, FriendGame, FriendModel, FriendReview, FriendTask, FriendWork } from '../../server/friendapp.ts';
import type { Copying } from '../../server/friendcopy.ts';
import type { Friend, FriendsInfo } from '../../server/friends.ts';
import type { HeardSound } from '../../server/sounds.ts';
import { useAct } from './act.tsx';
import { api, exampleOn, pic, span, STATUS, useLoad, useStream, type Game, type Person } from './api.ts';
import { Back, useBar } from './bars.tsx';
import { Diff } from './diff.tsx';
import { Rich } from './rich.tsx';
import { Play, SoundList } from './sound.tsx';
const Viewer = lazy(() => import('./Viewer.tsx'));

/** Something a friend's app sent must never take the rest of this page with it. */
class Guard extends Component<{ children: ReactNode }, { bad: boolean }> { state = { bad: false }; static getDerivedStateFromError() { return { bad: true }; } render() { return this.state.bad ? <div className="stack"><p className="error" role="alert">This could not be shown. Their app may have another version.</p><div className="row"><button onClick={() => this.setState({ bad: false })}>Try again</button></div></div> : this.props.children; } }
/** Pictures beside a model, out of the same folder. */
const beside = (id: number, glb: string) => (name: string) => at(id, glb.slice(0, glb.lastIndexOf('/') + 1) + (glb.startsWith('/model/') ? encodeURIComponent(name) : name));

type Page = FriendsInfo & { copying: Copying | null };
type Find = ComponentType<{ act: (p: Person, done: () => void) => ReactNode }>;
/** Puts words into the chat with the orchestrator. */
type AskFor = (text: string) => void;
const VIA = { github: 'GitHub', discord: 'Discord' }, mb = (n: number) => n < 1e5 ? '0.1 MB' : `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`, at = (id: number, path: string) => exampleOn() ? pic(path) : `/api/friends/${id}/file?${new URLSearchParams({ path })}`;
const plain = (s: string) => s.replace(/[*_`#>]+/g, '').replace(/\s+/g, ' ').trim(), list = (l: string[]) => l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`;
const look = <T,>(id: number, what: string, q: Record<string, string | number> = {}) => api<T>(`/friends/${id}/look?${new URLSearchParams({ what, ...Object.fromEntries(Object.entries(q).map(([k, v]) => [k, String(v)])) })}`);
/** Loads something from a friend's PC, and again every few seconds while this window is looked at. */
function useLook<T>(id: number, what: string, q: Record<string, string | number>, every = 0, on = true) {
  const l = useLoad<T>(on ? () => look<T>(id, what, q) : null, `${id} ${what} ${JSON.stringify(q)} ${on}`); useEffect(() => { if (!every || !on || exampleOn()) return; const t = setInterval(() => { if (!document.hidden) void l.reload(); }, every); return () => clearInterval(t); }, [id, what, every, on]); return l;
}
const Wait = ({ l, children = 'Asking their PC…' }: { l: { error: string; reload: () => unknown }; children?: ReactNode }) => l.error ? <div className="stack"><p className="error" role="alert">{l.error}</p><div className="row"><button onClick={() => l.reload()}>Try again</button></div></div> : <p className="muted">{children}</p>;
function Since({ t, from }: { t: { since: number | null; worked: number }; /** The clock of their PC when it answered. */ from: number }) { const [start] = useState(() => Date.now()), [, tick] = useState(0); useEffect(() => { if (t.since === null) return; const i = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(i); }, [t.since]); const off = useRef(start - from).current; return <span className="clock">{span(t.worked + (t.since === null ? 0 : Math.max(0, Date.now() - off - t.since)))}</span>; }

/** Which of the owner's games a friend may see. Nothing is ticked until the owner does it. */
function Ticks({ games, on, set }: { games: Game[]; on: number[]; set: (l: number[]) => void }) { return <div className="friend-ticks">{games.map((g) => <label key={g.id} className="check"><input type="checkbox" checked={on.includes(g.id)} onChange={(e) => set(e.target.checked ? [...on, g.id] : on.filter((x) => x !== g.id))} /><span>{g.name}</span></label>)}{!games.length && <p className="muted">You have no game yet.</p>}</div>; }
const SEES = 'They see what your agents are doing and made, also before you approve it, the models and sounds, the approved code and notes, and what is settled about the game. They cannot change anything, and never see your settings, accounts, keys, usage or what your players saved.';
function Answer({ name, games, yes, no, act, other }: { name: string; games: Game[]; yes: string; no: string; act: (games: number[]) => Promise<unknown>; other: () => Promise<unknown> }) {
  const [on, set] = useState<number[]>([]), a = useAct();
  return <div className="friend-answer"><p><strong>Which of your games may {name} look at?</strong></p><Ticks {...{ games, on, set }} /><p className="muted small">{SEES} You can change this at any time.</p><div className="row"><button className="primary" disabled={a.busy} onClick={() => a.act(() => act(on))}>{yes}</button><button disabled={a.busy} onClick={() => a.act(other)}>{no}</button>{!on.length && <span className="muted small">Nothing ticked: you can look at theirs, and they see nothing of yours.</span>}</div>{a.note}</div>;
}
const who = (f: { name: string; handle: string | null; way: 'github' | 'discord' }) => `${f.handle && f.handle !== f.name ? `${f.handle}, ` : ''}${VIA[f.way]}`;

export function FriendsPage({ id, rest, games, ask, Find }: { id: number | null; rest: string | null; games: Game[]; ask: AskFor; Find: Find }) {
  const l = useLoad<Page>(() => api('/friends'), 'friends'), [copying, setCopying] = useState<Copying | null>(null), a = useAct(), [to, setTo] = useState<Person | null>(null), p = l.data, waits = !!p?.friends.some((f) => f.state === 'asked');
  useStream((k, v) => { if (k === 'friends') { if (v && 'copying' in v) { setCopying(v.copying); if (v.copying) return; } void l.reload(); } if (k === 'open') void l.reload(); });
  useEffect(() => { if (exampleOn()) return; const t = setInterval(() => { if (!document.hidden) void l.reload(); }, waits ? 12_000 : 60_000); return () => clearInterval(t); }, [waits]);
  if (!p) return <div className="scroll">{l.error && <p className="error">{l.error}</p>}</div>; const f = id ? p.friends.find((x) => x.id === id && x.state === 'linked') : null, of = (s: Friend['state']) => p.friends.filter((x) => x.state === s), seen = (x: Friend) => games.filter((g) => x.games.includes(g.id)).map((g) => g.name);
  if (f) return <OneFriend key={f.id} {...{ f, rest, games, ask, copying }} reload={l.reload} />;
  return <div className="scroll friends"><h1>Friends</h1><p className="muted">Link with a friend who makes games with Brick Foreman too. You can look at each other's games, see what the agents are doing, and copy models. Ask your orchestrator for something from a friend's game, and it looks up how it is made there. Nobody can change anything in the other's game. This is being tried out.</p>
    {p.error && <p className="error" role="alert">{p.error}</p>}
    {!p.may && <p>Sign in under <a href="#settings/accounts">Settings, Accounts</a> first.</p>}
    {of('asks').map((x) => <section key={x.id} className="friend-box new"><h2>{x.name} wants to link with you</h2><p className="muted small">{who(x)}. Only say yes to somebody you know.</p><Answer name={x.name} games={games} yes="Yes, link" no="No" act={async (on) => { await api(`/friends/${x.id}/accept`, { games: on }); await l.reload(); }} other={async () => { await api(`/friends/${x.id}/remove`, {}); await l.reload(); }} /></section>)}
    {of('linked').length > 0 && <ul className="friend-list">{of('linked').map((x) => <li key={x.id}><a className="friend-box" href={`#friends/${x.id}`}><span className={`dot ${x.here ? 'approved' : ''}`} /><div><strong>{x.name}</strong><p className="muted small">{x.problem || (x.here ? 'Here now. Open to look at their games' : 'Their PC is off, or Brick Foreman is closed there')}</p></div><p className="muted small">{seen(x).length ? `Sees your ${list(seen(x))}` : 'Sees none of your games'}</p></a></li>)}</ul>}
    {of('asked').map((x) => <div key={x.id} className="friend-box wait"><span className="dot waiting" /><div><strong>{x.name}</strong><p className="muted small">Has not answered yet. They find it on their Friends page. {seen(x).length ? `Will see your ${list(seen(x))}.` : 'Will see none of your games.'}</p></div><button disabled={a.busy} onClick={() => a.act(async () => { await api(`/friends/${x.id}/remove`, {}); await l.reload(); })}>Take it back</button></div>)}{a.note}
    {p.may && <section className="friend-new"><h2>Link with a friend</h2>{to ? <><p>{to.name} <span className="muted small">{who(to)}</span></p><Answer name={to.name} games={games} yes={`Ask ${to.name}`} no="Cancel" act={async (on) => { await api('/friends', { person: to.id, games: on }); setTo(null); await l.reload(); }} other={async () => setTo(null)} /></> : <Find act={(x, done) => p.friends.some((y) => y.name === x.name && y.handle === x.handle && y.way === x.way) ? <span className="muted">In your list</span> : <button className="primary" onClick={() => { setTo(x); done(); }}>Choose</button>} />}</section>}
  </div>;
}

type Tab = 'agents' | 'assets' | 'chat' | 'sees';
function OneFriend({ f, rest, games, ask, copying, reload }: { f: Friend; rest: string | null; games: Game[]; ask: AskFor; copying: Copying | null; reload: () => Promise<void> }) {
  const [tabName, gameNo, ...more] = (rest ?? '').split('/'), tab = (['agents', 'assets', 'chat', 'sees'].includes(tabName) ? tabName : 'agents') as Tab, here = f.here || exampleOn(), theirs = useLook<FriendGame[]>(f.id, 'games', {}, 30_000, tab !== 'sees'); useEffect(() => { if (here) void theirs.reload(); }, [here]);
  const g = theirs.data?.find((x) => x.id === Number(gameNo)) ?? theirs.data?.[0], to = (t: string, game = g?.id ?? (Number(gameNo) || undefined)) => `#friends/${f.id}/${t}${game ? `/${game}` : ''}`, w = useLoad<FriendWork>(here && g && tab !== 'sees' ? () => look(f.id, 'game', { game: g.id }) : null, `${f.id} ${g?.id} ${here} ${tab === 'sees'}`);
  useEffect(() => { if (!g || !here || exampleOn() || tab === 'sees') return; const t = setInterval(() => { if (!document.hidden) void w.reload(); }, 6000); return () => clearInterval(t); }, [g?.id, here, tab]);
  useEffect(() => { if (w.error) void theirs.reload(); }, [w.error]); // a game that is not shown any more leaves the page at once
  const bar = useBar('drawer', false), open = tab === 'agents' && more[0] ? w.data?.tasks.find((t) => t.id === Number(more[0])) : undefined, item = tab === 'assets' && more[0] ? decodeURIComponent(more.join('/')) : null;
  return <div className={`agents-page ${open ? `split ${bar.className}` : ''}`} style={bar.style}><div className="scroll friends">
    <header className="friend-head"><Back to="friends" name="Friends" /><div className="row"><h1>{f.name}</h1><span className="status"><span className={`dot ${here ? 'approved' : ''}`} />{here ? 'Here now' : 'Away'}</span>{theirs.data?.length === 1 && g && tab !== 'sees' && <span className="muted">{g.name}</span>}{theirs.data && theirs.data.length > 1 && tab !== 'sees' && <select aria-label="Their game" value={g?.id} onChange={(e) => { location.hash = to(tab, Number(e.target.value)); }}>{theirs.data.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}</div>
      <nav className="tabs" aria-label="About this friend">{([['agents', 'Agents'], ['assets', 'Models and sounds'], ...(w.data?.messages || tab === 'chat' ? [['chat', 'Their chat'] as const] : []), ['sees', `What ${f.name} sees`]] as const).map(([t, l]) => <a key={t} href={to(t)} aria-current={t === tab ? 'page' : undefined}>{l}</a>)}</nav></header>
    {tab === 'sees' ? <Sees {...{ f, games, reload }} /> : <Guard key={`${tab} ${g?.id} ${item}`}>{!here ? <div className="empty"><h2>{f.name} is not here now</h2><p>{f.problem || 'Their PC is off, or Brick Foreman is closed there. Their games are on their PC, so you can look at them when it is open.'}</p></div> : !theirs.data ? <Wait l={theirs} /> : !g ? <div className="empty"><h2>No game to look at yet</h2><p>{f.name} has to tick a game for you first, on their Friends page.</p></div>
      : tab === 'assets' ? <Assets key={g.id} {...{ f, g, item, ask, copying, to }} /> : !w.data ? <Wait l={w} /> : tab === 'chat' ? <Said f={f} w={w.data} /> : <Work {...{ f, w: w.data, to }} on={open?.id} />}</Guard>}
  </div>{open && g && w.data && <Guard key={`task ${open.id}`}><TaskView key={open.id} f={f} g={g} t={open} now={w.data.now} close={to('agents')} ask={ask} /></Guard>}{open && bar.edge}</div>;
}
const OVER = ['approved', 'undone', 'denied', 'unneeded'], word = (t: FriendWork['tasks'][number]) => t.status === 'waiting' ? 'Waiting for an answer' : STATUS[t.busy && t.status !== 'checking' ? 'running' : t.status];
function Work({ f, w, to, on }: { f: Friend; w: FriendWork; to: (t: string) => string; on?: number }) {
  const open = w.tasks.filter((t) => !OVER.includes(t.status)).sort((a, b) => Number(b.busy) - Number(a.busy)), done = w.tasks.filter((t) => OVER.includes(t.status));
  return <><p className="lead-row"><span className={`dot ${w.busy ? 'running' : ''}`} /><strong>Orchestrator</strong><span className="line">{w.busy ? w.line ?? 'Thinking and planning' : 'Not working now'}</span></p>
    {!open.length && <p className="muted">No agents at work in {w.name} right now.</p>}
    <div className="cards">{open.map((t) => <a key={t.id} href={`${to('agents')}/${t.id}`} className={`card ${t.id === on ? 'on' : ''}`}>{t.shot && <img src={at(f.id, t.shot)} alt={`Latest view of ${t.title}`} loading="lazy" />}<div className="card-body"><p className="status"><span className={`dot ${t.status}`} />{word(t)}</p><h3>{t.title}</h3>{t.line && plain(t.line) !== word(t) && <p className="line">{plain(t.line)}</p>}<p className="meta">{t.agent}{(t.worked > 0 || t.since) && <>, <Since key={`${t.since}`} t={t} from={w.now} /></>}</p></div></a>)}</div>
    {done.length > 0 && <><h2>Finished</h2><ul className="mini wide">{done.map((t) => <li key={t.id}><a href={`${to('agents')}/${t.id}`}><span className={`dot ${t.status}`} /><span><strong>{t.title}</strong><small>{STATUS[t.status]}</small></span></a></li>)}</ul></>}
    {w.settled.length > 0 && <details><summary>Settled about {w.name} ({w.settled.length})</summary><ul>{w.settled.map((x, i) => <li key={i}>{x}</li>)}</ul></details>}</>;
}
function Said({ f, w }: { f: Friend; w: FriendWork }) {
  if (!w.messages) return <p className="muted">{f.name} does not show this chat.</p>; if (!w.messages.length) return <p className="muted">Nothing was said yet.</p>;
  return <div className="friend-chat">{w.messages.map((m) => <div key={m.id} className={`msg ${m.role}`}><p className="said-at muted small">{m.role === 'user' ? f.name : m.role === 'app' ? 'App' : 'Orchestrator'}, {new Date(m.created).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</p><Rich text={m.text} />{m.pictures.length > 0 && <div className="row">{m.pictures.map((p) => <a key={p} href={at(f.id, p)} target="_blank" rel="noreferrer"><img src={at(f.id, p)} alt="A picture in the chat" loading="lazy" /></a>)}</div>}</div>)}</div>;
}
function TaskView({ f, g, t, now, close, ask }: { f: Friend; g: FriendGame; t: FriendWork['tasks'][number]; now: number; close: string; ask: AskFor }) {
  const v = useLook<FriendTask>(f.id, 'task', { task: t.id }, t.busy ? 6000 : 0), log = useRef<HTMLDivElement>(null);
  return <aside className="drawer" aria-label={t.title}><header><div><p className="status"><span className={`dot ${t.status}`} />{word(t)}, {t.agent}{(t.worked > 0 || t.since) && <>, <Since key={`${t.since}`} t={t} from={now} /></>}</p><h2>{t.title}</h2></div><a className="btn" href={close}>Close</a></header>
    <div className="log" ref={log}>{!v.data ? <Wait l={v} /> : <><details><summary>The brief</summary><Rich text={v.data.brief} /></details>{v.data.review && <Made f={f} id={v.data.review} />}
      <details open={!v.data.review}><summary>What the agent did</summary>{v.data.events.map((e) => <div key={e.id} className={`ev ${e.kind}`}><time>{new Date(e.created).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time><div>{e.image ? <a href={at(f.id, e.image)} target="_blank" rel="noreferrer"><img src={at(f.id, e.image)} alt={e.text} loading="lazy" /></a> : ['text', 'owner', 'orchestrator', 'reviewer', 'mate'].includes(e.kind) ? <Rich text={e.text} /> : e.text}</div></div>)}</details></>}</div>
    <footer><button className="primary" onClick={() => ask(`Look at "${t.title}" in ${f.name}'s game ${g.name} and how it is made there. Plan the same for our game, made to fit it.`)}>Ask my orchestrator for this</button><p className="muted small">You only look here. Nothing changes in {f.name}'s game.</p></footer></aside>;
}
/** The newest version of finished work. */
function Made({ f, id }: { f: Friend; id: number }) {
  const r = useLook<FriendReview>(f.id, 'review', { review: id }), [turn, setTurn] = useState(''), [hear, setHear] = useState(false), [codes, setCodes] = useState<string[]>([]), v = r.data; if (!v) return <Wait l={r} />; const pics = v.pictures.flatMap((p) => p.video ? [] : [p.before && { src: p.before, name: `${p.name}, before` }, p.after && { src: p.after, name: `${p.name}, after` }, p.shot && { src: p.shot, name: p.name }].filter((x) => !!x)), code = v.files.filter((x) => x.code);
  return <section className="friend-made"><h3>What it made{v.version > 1 && `, version ${v.version}`}</h3><Rich text={v.summary} />
    {v.pictures.filter((p) => p.video).map((p) => <video key={p.video} controls preload="none" poster={p.shot && at(f.id, p.shot)} src={at(f.id, p.video!)} aria-label={p.name} />)}
    {pics.length > 0 && <div className="friend-pics">{pics.map((p) => <a key={p.src} href={at(f.id, p.src)} target="_blank" rel="noreferrer"><img src={at(f.id, p.src)} alt={p.name} loading="lazy" /><small>{p.name}</small></a>)}</div>}
    {v.models.length > 0 && <div className="row">{v.models.map((m) => <button key={m.path} aria-pressed={turn === m.path} onClick={() => setTurn(turn === m.path ? '' : m.path)}>{v.models.length > 1 ? m.name : 'Turn it in 3D'} <span className="muted small">{mb(m.size)}</span></button>)}</div>}{turn && <div className="lib-big"><Suspense fallback={<p className="viewer-msg">Loading…</p>}><Viewer key={turn} url={at(f.id, turn)} beside={beside(f.id, turn)} /></Suspense></div>}
    {v.sounds && (hear ? <Sounds f={f} id={id} /> : <div className="row"><button onClick={() => setHear(true)}>Listen to the sounds</button></div>)}
    {code.length > 0 && <details><summary>Code changes ({code.length})</summary>{code.map((x) => <details key={x.path} onToggle={(e) => { if (e.currentTarget.open) setCodes((o) => o.includes(x.path) ? o : [...o, x.path]); }}><summary><code>{x.path}</code></summary>{codes.includes(x.path) && <Code f={f} id={id} path={x.path} />}</details>)}</details>}</section>;
}
const sound = (f: Friend) => async (key: string) => { const r = await fetch(at(f.id, `/sounds/${key}.wav`)); if (!r.ok) throw new Error('This sound could not be loaded from their PC.'); return r.arrayBuffer(); };
function Sounds({ f, id }: { f: Friend; id: number }) { const l = useLook<HeardSound[]>(f.id, 'sounds', { review: id }); return l.data ? <SoundList id={id} list={l.data} picks={{}} get={sound(f)} /> : <Wait l={l}>Getting the sounds ready…</Wait>; }
function Code({ f, id, path }: { f: Friend; id: number; path: string }) { const l = useLook<{ text: string; more: boolean }>(f.id, 'diff', { review: id, path }); return l.data ? <><Diff text={l.data.text} />{l.data.more && <p className="muted small">There is more of it in their game.</p>}</> : <Wait l={l} />; }

function Assets({ f, g, item, ask, copying, to }: { f: Friend; g: FriendGame; item: string | null; ask: AskFor; copying: Copying | null; to: (t: string) => string }) {
  const l = useLook<FriendAssets>(f.id, 'assets', { game: g.id }), [find, setFind] = useState(''), hit = (...s: string[]) => find.toLowerCase().split(/\s+/).every((w) => s.join(' ').toLowerCase().includes(w)); useStreamReload(l.reload);
  if (!l.data) return <Wait l={l}>Getting the list from their PC. The first time can take a minute…</Wait>; const one = item && l.data.models.find((m) => m.id === item); if (one) return <Model {...{ f, g, m: one, ask, copying, back: to('assets') }} reload={l.reload} />;
  const models = l.data.models.filter((m) => hit(m.name, m.about, ...m.tags)), sounds = l.data.sounds.filter((s) => hit(s.name, s.about));
  return <div className="friend-assets"><div className="pub-find row"><p className="muted">Copy a model and it is yours to use in any game, from your library. {f.name} made them or had them made, so ask first if you plan to publish one.</p><input className="find" type="search" aria-label="Search" placeholder="Search" value={find} onChange={(e) => setFind(e.target.value)} /></div>
    {models.length > 0 && <><h2>Models <span className="muted">{models.length}</span></h2><div className="cards">{models.map((m) => <div key={m.id} className="card"><a href={`${to('assets')}/${encodeURIComponent(m.id)}`}>{m.pictures[0] ? <img src={at(f.id, m.pictures[0])} alt="" loading="lazy" /> : <div className="noshot">Open it to see it in 3D</div>}<div className="card-body"><h3>{m.name}</h3>{m.about && <p className="line">{plain(m.about)}</p>}</div></a><div className="card-act"><Take {...{ f, g, m, copying }} reload={l.reload} /></div></div>)}</div></>}
    {sounds.length > 0 && <><h2>Sounds <span className="muted">{sounds.length}</span></h2><ul className="friend-sounds">{sounds.map((s) => <li key={s.name}><Play of={s} name={s.name} loop={s.loop} get={sound(f)} /><div><strong>{s.name.replace(/_/g, ' ').replace(/([a-z\d])([A-Z])/g, '$1 $2')}</strong><p className="muted small">{s.about}</p></div><button onClick={() => ask(`Make the sound ${s.name} from ${f.name}'s game ${g.name} for our game too, the same way it is made there.`)}>Ask for it</button></li>)}</ul></>}
    {l.data.problem && <p className="muted">{l.data.problem}</p>}{!models.length && !sounds.length && <p className="muted">{find ? `Nothing matches "${find}".` : `${g.name} has no approved models or sounds yet.`}</p>}</div>;
}
/** The list marks what is in the library here, so it is asked for again when that changes. */
function useStreamReload(reload: () => Promise<void>) { useStream((k) => { if (k === 'library') void reload(); }); }
function Take({ f, g, m, copying, reload, main }: { f: Friend; g: FriendGame; m: FriendModel; copying: Copying | null; reload: () => Promise<void>; main?: boolean }) {
  const a = useAct(), now = copying?.friend === f.id && copying.game === g.id && copying.item === m.id ? copying : null; if (m.saved) return <a href={`#library/saved/${m.saved}`}>In your library</a>;
  return <><button className={main ? 'primary' : ''} disabled={a.busy || !!now} aria-label={`Copy ${m.name} to my library`} onClick={() => a.act(async () => { await api(`/friends/${f.id}/take`, { game: g.id, item: m.id }); await reload(); })}>{now ? `Copying, ${mb(now.done)} of ${mb(now.of)}` : a.busy ? 'Waiting…' : `Copy to my library`}</button>{main && <span className="muted small">{mb(m.bytes)}{m.editable ? ', with the file to edit it' : ''}</span>}{a.note}</>;
}
function Model({ f, g, m, ask, copying, back, reload }: { f: Friend; g: FriendGame; m: FriendModel; ask: AskFor; copying: Copying | null; back: string; reload: () => Promise<void> }) {
  const [big, setBig] = useState<string | null>(null);
  return <article className="lib-item"><Back to={back.slice(1)} name="Models and sounds" /><header><div><p className="status">3D model in {g.name}</p><h1>{m.name}</h1></div><div className="stack-end"><Take {...{ f, g, m, copying, reload }} main /><button onClick={() => ask(`Add the model "${m.name}" (${m.id}) from ${f.name}'s game ${g.name} to our game.`)}>Ask my orchestrator to use it</button></div></header>
    <div className="lib-main"><div className="lib-look"><div className="lib-big">{big ? <img src={at(f.id, big)} alt={m.name} /> : <Suspense fallback={<p className="viewer-msg">Loading…</p>}><Viewer url={at(f.id, m.glb)} beside={beside(f.id, m.glb)} /></Suspense>}</div>{m.pictures.length > 0 && <div className="thumbs"><button aria-pressed={!big} onClick={() => setBig(null)}>3D view</button>{m.pictures.map((p, i) => <button key={p} aria-label={`Picture ${i + 1}`} aria-pressed={big === p} onClick={() => setBig(p)}><img src={at(f.id, p)} alt="" loading="lazy" /></button>)}</div>}</div>
      <div className="lib-about"><h2>Description</h2>{m.about ? <Rich text={m.about} /> : <p className="muted">No description yet.</p>}{m.tags.length > 0 && <><h2>Tags</h2><ul className="tags">{m.tags.map((t) => <li key={t}>{t}</li>)}</ul></>}</div></div>
    {m.guide && <section className="guide"><h2>How it was made</h2><Rich text={m.guide} /></section>}</article>;
}

function Sees({ f, games, reload }: { f: Friend; games: Game[]; reload: () => Promise<void> }) {
  const [on, set] = useState(f.games), [chat, setChat] = useState(f.chat), [said, setSaid] = useState(''), [sure, setSure] = useState(false), a = useAct(), same = chat === f.chat && on.length === f.games.length && on.every((x) => f.games.includes(x));
  return <div className="friend-sees"><section><h2>Games {f.name} may look at</h2><Ticks games={games} on={on} set={(l) => { set(l); setSaid(''); }} /><p className="muted small">{SEES}</p>
      <label className="check"><input type="checkbox" checked={chat} disabled={!on.length} onChange={(e) => { setChat(e.target.checked); setSaid(''); }} /><span>Also my chat with the orchestrator in these games</span></label>
      <div className="row"><button className="primary" disabled={a.busy || same} onClick={() => a.act(async () => { await api(`/friends/${f.id}/sees`, { games: on, chat: chat && on.length > 0 }); if (!on.length) setChat(false); await reload(); setSaid('Saved. It counts from now on.'); })}>Save</button><span role="status" className="muted">{same && said}</span></div>{a.note}</section>
    {f.code && <section><h2>Is it really {f.name}?</h2><p className="muted">What goes between your two PCs is locked, and only they can open it. To be sure that nobody sits in between, compare this number once. It has to be the same on {f.name}'s page about you.</p><p><code className="friend-code">{f.code}</code></p></section>}
    <section><h2>End this</h2>{sure ? <><p><strong>Stop being linked with {f.name}?</strong> Neither of you can look at the other's games any more. Models that were copied stay in the library.</p><div className="row"><button className="danger" disabled={a.busy} onClick={() => a.act(async () => { await api(`/friends/${f.id}/remove`, {}); location.hash = '#friends'; await reload(); })}>Yes, end it</button><button onClick={() => setSure(false)}>Keep it</button></div></> : <div className="row"><button onClick={() => setSure(true)}>End the link…</button></div>}</section></div>;
}
