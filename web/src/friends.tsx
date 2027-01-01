// Friends who linked their apps: linking and what each may see (in Settings), what the two write to each other, and what a friend's open game has that the owner's
// own does not. The game itself is shown by the usual pages (theirs.ts). Everything about it comes straight from the friend's PC.
import { Component, useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import type { FriendSound } from '../../server/friendapp.ts';
import type { Copying, FriendGames } from '../../server/friendcopy.ts';
import type { Friend, FriendsInfo } from '../../server/friends.ts';
import type { About, Said, TalkPage } from '../../server/friendtalk.ts';
import { useAct } from './act.tsx';
import { api, exampleOn, looking, useLoad, useStream, type Game, type Person, type Visit } from './api.ts';
import { Back } from './bars.tsx';
import { Diff } from './diff.tsx';
import { Play } from './sound.tsx';
export type { FriendGames };

/** Something a friend's app sent must never take the rest of the window with it. */
export class Guard extends Component<{ children: ReactNode }, { bad: boolean }> { state = { bad: false }; static getDerivedStateFromError() { return { bad: true }; } render() { return this.state.bad ? <div className="empty"><p role="alert">This could not be shown. Their app may have another version.</p><button onClick={() => this.setState({ bad: false })}>Try again</button></div> : this.props.children; } }

type Page = FriendsInfo & { copying: Copying | null };
type Find = ComponentType<{ act: (p: Person, done: () => void) => ReactNode }>;
/** Puts words into the chat with the owner's own orchestrator. */
type AskFor = (text: string) => void;
const VIA = { github: 'GitHub', discord: 'Discord' }, list = (l: string[]) => l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`;
const SEES = 'They see what your agents are doing and made, also before you approve it, the models and sounds, the approved code and notes, what is settled about the game, and its place on Roblox. They can write to you about it. They cannot change anything, and never see your settings, accounts, keys, usage, numbers or what your players saved.';

/** Which of the owner's games a friend may see. Nothing is ticked until the owner does it. */
function Ticks({ games, on, set }: { games: Game[]; on: number[]; set: (l: number[]) => void }) { return <div className="friend-ticks">{games.map((g) => <label key={g.id} className="check"><input type="checkbox" checked={on.includes(g.id)} onChange={(e) => set(e.target.checked ? [...on, g.id] : on.filter((x) => x !== g.id))} /><span>{g.name}</span></label>)}{!games.length && <p className="muted">You have no game yet.</p>}</div>; }
function Answer({ name, games, yes, no, act, other }: { name: string; games: Game[]; yes: string; no: string; act: (games: number[]) => Promise<unknown>; other: () => Promise<unknown> }) {
  const [on, set] = useState<number[]>([]), a = useAct();
  return <div className="friend-answer"><p><strong>Which of your games may {name} look at?</strong></p><Ticks {...{ games, on, set }} /><p className="muted small">{SEES} You can change this at any time.</p><div className="row"><button className="primary" disabled={a.busy} onClick={() => a.act(() => act(on))}>{yes}</button><button disabled={a.busy} onClick={() => a.act(other)}>{no}</button>{!on.length && <span className="muted small">Nothing ticked: you can look at theirs, and they see nothing of yours.</span>}</div>{a.note}</div>;
}
const who = (f: { name: string; handle: string | null; way: 'github' | 'discord' }) => `${f.handle && f.handle !== f.name ? `${f.handle}, ` : ''}${VIA[f.way]}`;

/** Settings, Friends: who is linked, linking with somebody new, and what one of them sees. */
export function FriendsSection({ id, on, games, Find, visit }: { /** The friend whose page is open. */ id: number | null; /** The page is looked at. */ on: boolean; games: Game[]; Find: Find; visit: (v: Visit) => void }) {
  const l = useLoad<Page>(() => api('/friends'), 'friends'), theirs = useLoad<FriendGames[]>(() => api('/friends/games'), 'friend games'), a = useAct(), [to, setTo] = useState<Person | null>(null), p = l.data, waits = !!p?.friends.some((f) => f.state === 'asked'), both = async () => { await Promise.all([l.reload(), theirs.reload()]); };
  useStream((k, v) => { if ((k === 'friends' && !(v && ('copying' in v || 'talk' in v))) || k === 'open') void both(); });
  useEffect(() => { if (!on || exampleOn()) return; void both(); const t = setInterval(() => { if (!document.hidden) void l.reload(); }, waits ? 12_000 : 60_000); return () => clearInterval(t); }, [waits, on]);
  if (!p) return l.error ? <p className="error">{l.error}</p> : null; const f = id ? p.friends.find((x) => x.id === id && x.state === 'linked') : null, of = (s: Friend['state']) => p.friends.filter((x) => x.state === s), seen = (x: Friend) => games.filter((g) => x.games.includes(g.id)).map((g) => g.name);
  const look = (x: Friend) => { const has = theirs.data?.find((t) => t.friend === x.id)?.games ?? []; return has.length ? <div className="row">{has.map((g) => <button key={g.id} onClick={() => visit({ friend: x.id, name: x.name, game: g.id, gameName: g.name, place: g.place ?? null })}>Look at {g.name}</button>)}</div> : theirs.data && !x.problem && <p className="muted small">{x.here ? `${x.name} shows you no game yet. They tick one for you here, in their Settings.` : 'Their games show up here when their app is open.'}</p>; };
  if (f) return <section className="friends"><Back to="settings/friends" name="Friends" /><div className="row"><h2>{f.name}</h2><span className="status"><span className={`dot ${f.here ? 'approved' : ''}`} />{f.here ? 'Here now' : 'Away'}</span></div>{f.problem && <p className="error">{f.problem}</p>}{look(f)}<Sees key={f.id} {...{ f, games }} reload={both} /></section>;
  return <section className="friends"><h2>Friends</h2><p className="muted">Link with a friend who makes games with Brick Foreman too. The games they show you are then in your list of games at the top left, and look like your own. You can look at everything, write to them about it, copy models, and ask your orchestrator for the same in your game. Nobody can change the other's game. This is being tried out.</p>
    {p.error && <p className="error" role="alert">{p.error}</p>}
    {!p.may && <p>Sign in under <a href="#settings/accounts">Accounts</a> first.</p>}
    {of('asks').map((x) => <section key={x.id} className="friend-box new"><h3>{x.name} wants to link with you</h3><p className="muted small">{who(x)}. Only say yes to somebody you know.</p><Answer name={x.name} games={games} yes="Yes, link" no="No" act={async (on) => { await api(`/friends/${x.id}/accept`, { games: on }); await both(); }} other={async () => { await api(`/friends/${x.id}/remove`, {}); await l.reload(); }} /></section>)}
    {of('linked').map((x) => <div key={x.id} className="friend-box"><span className={`dot ${x.here ? 'approved' : ''}`} /><div><strong>{x.name}</strong><p className="muted small">{x.problem || (x.here ? 'Here now.' : 'Away. Their PC is off, or Brick Foreman is closed there.')} {seen(x).length ? `Sees your ${list(seen(x))}.` : 'Sees none of your games.'}</p>{look(x)}</div><a className="btn" href={`#settings/friends/${x.id}`}>What {x.name} sees</a></div>)}
    {of('asked').map((x) => <div key={x.id} className="friend-box wait"><span className="dot waiting" /><div><strong>{x.name}</strong><p className="muted small">Has not answered yet. They find it in their Settings, under Friends. {seen(x).length ? `Will see your ${list(seen(x))}.` : 'Will see none of your games.'}</p></div><button disabled={a.busy} onClick={() => a.act(async () => { await api(`/friends/${x.id}/remove`, {}); await l.reload(); })}>Take it back</button></div>)}{a.note}
    {p.may && <section className="friend-new"><h3>Link with a friend</h3>{to ? <><p>{to.name} <span className="muted small">{who(to)}</span></p><Answer name={to.name} games={games} yes={`Ask ${to.name}`} no="Cancel" act={async (on) => { await api('/friends', { person: to.id, games: on }); setTo(null); await l.reload(); }} other={async () => setTo(null)} /></> : <Find act={(x, done) => p.friends.some((y) => y.name === x.name && y.handle === x.handle && y.way === x.way) ? <span className="muted">In your list</span> : <button className="primary" onClick={() => { setTo(x); done(); }}>Choose</button>} />}</section>}
  </section>;
}

// ------------------------------------------------------------------ what friends write
/** Everything said with friends. It is loaded once for the window and handed to where it shows. */
export function useTalk(on: boolean) { const l = useLoad<TalkPage>(on ? () => api('/friends/talk') : null, `talk ${on}`); useStream((k, v) => { if (on && (k === 'open' || (k === 'friends' && !(v && 'copying' in v)))) void l.reload(); }); return l.data; }
const clock = (t: number) => new Date(t).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
function Line({ m, name, children }: { m: Said; name: string; children?: ReactNode }) { return <div className={`msg ${m.mine ? 'user' : 'assistant'}`}><p className="said-at muted small"><strong>{m.mine ? 'You' : name}</strong> {clock(m.created)}{m.mine && !m.sent && ', waits until their app is open'}</p><p className="said">{m.text}</p>{children}</div>; }
function Write({ friend, name, about, label }: { friend: number; name: string; about: Omit<About, 'gameName' | 'title'> & Partial<About> | null; label: string }) {
  const [text, setText] = useState(''), a = useAct(), send = () => { if (text.trim()) void a.act(async () => { await api(`/friends/${friend}/say`, { text, about }); setText(''); }); };
  return <form className="write" onSubmit={(e) => { e.preventDefault(); send(); }}><textarea aria-label={label} placeholder={label} rows={2} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} /><button className="primary" disabled={a.busy || !text.trim()}>Send to {name}</button>{a.note}</form>;
}
const about = (m: Said, name: string) => `${name} wrote about "${m.about!.title}": ${m.text}`;
/** The page Friends: what was written, with one friend at a time. */
export function TalkView({ talk, friends, id, ask, open }: { talk: TalkPage | null; friends: FriendGames[]; id: number | null; ask: AskFor; /** Shows the work a message is about. */ open: (friend: FriendGames, about: About) => void }) {
  const news = (f: FriendGames) => talk?.list.filter((m) => m.friend === f.friend && !m.mine && !m.read).length ?? 0, log = useRef<HTMLDivElement>(null), [stay, setStay] = useState<number | null>(null); // who was shown first stays open after their messages were read
  const now = friends.find((x) => x.friend === (id ?? stay)) ?? friends.find((x) => news(x)) ?? friends[0], mine = talk?.list.filter((m) => m.friend === now?.friend) ?? [], fresh = now ? news(now) : 0;
  useEffect(() => { if (now && stay !== now.friend) setStay(now.friend); }, [now?.friend]); useEffect(() => { if (now && !document.hidden && mine.some((m) => !m.mine && !m.read)) void api(`/friends/${now.friend}/read`, {}).catch(() => {}); }, [now?.friend, mine.length, fresh]); useEffect(() => { if (log.current) log.current.scrollTop = log.current.scrollHeight; }, [mine.length, now?.friend]);
  if (!now) return <div className="empty"><h1>Friends</h1><p>You are not linked with anybody. You do that in <a href="#settings/friends">Settings, Friends</a>.</p></div>;
  return <div className="talk-page"><header><h1>{friends.length > 1 ? 'Friends' : now.name}</h1>{friends.length > 1 ? <nav className="tabs" aria-label="Friends">{friends.map((x) => <a key={x.friend} href={`#friends/${x.friend}`} aria-current={x === now ? 'page' : undefined}><span className={`dot ${x.here ? 'approved' : ''}`} /> {x.name}{news(x) > 0 && x !== now && <b className="badge ask">{news(x)}</b>}</a>)}</nav> : <span className="status"><span className={`dot ${now.here ? 'approved' : ''}`} />{now.here ? 'Here now' : 'Away'}</span>}<a href={`#settings/friends/${now.friend}`}>What {now.name} sees</a></header>
    <div className="log" ref={log}>{!mine.length && <div className="empty"><p>Write to {now.name}, or open their game at the top left and say something about one piece of work there.</p></div>}{mine.map((m) => <Line key={`${m.mine} ${m.id}`} m={m} name={now.name}>{m.about && <p className="small">About <button className="link" onClick={() => open(now, m.about!)}>{m.about.title}</button> in {m.about.own ? 'your' : 'their'} {m.about.gameName}</p>}{!m.mine && m.about?.own && <button className="quiet" onClick={() => ask(about(m, now.name))}>Hand it to my orchestrator</button>}</Line>)}</div>
    <div className="composer">{talk?.waits[now.friend] && mine.some((m) => m.mine && !m.sent) && <p className="muted small">Not sent yet: {talk.waits[now.friend]}</p>}<Write key={now.friend} friend={now.friend} name={now.name} about={null} label={`Write to ${now.name}`} /></div></div>;
}
/** What was written about one piece of work, next to it. In a friend's game there is always a box to write in; in the owner's own only when a friend said something. */
export function Remarks({ talk, game, task, title, use, children }: { talk: TalkPage | null; /** Of the owner; not given for the friend's game that is open. */ game?: number; task: number; title: string; /** Takes a remark over as what should change. */ use?: (text: string) => void; children?: ReactNode }) {
  const v = looking(), lines = talk?.list.filter((m) => m.about?.task === task && (v ? !m.about.own && m.friend === v.friend && m.about.game === v.game : m.about.own && m.about.game === game)) ?? [], friends = useLoad<FriendsInfo>(!v && lines.length ? () => api('/friends') : null, `names ${!v && lines.length > 0}`), who = [...new Set(lines.map((m) => m.friend))], name = (id: number) => v?.name ?? friends.data?.friends.find((f) => f.id === id)?.name ?? 'Your friend', unread = lines.filter((m) => !m.mine && !m.read).length;
  useEffect(() => { if (unread && !document.hidden) for (const f of who) void api(`/friends/${f}/read`, {}).catch(() => {}); }, [unread]);
  if (!v && !lines.length) return null;
  return <section className="remarks" aria-label="What was written about this">{lines.length > 0 && <div className="remark-list">{lines.map((m) => <Line key={`${m.mine} ${m.id}`} m={m} name={name(m.friend)}>{use && !m.mine && <button className="quiet" onClick={() => use(m.text)}>Use as my change</button>}</Line>)}</div>}
    {v ? <Write friend={v.friend} name={v.name} about={{ own: false, game: v.game, task, gameName: v.gameName, title }} label={`Tell ${v.name} what you think of this`} /> : who.map((f) => <Write key={f} friend={f} name={name(f)} about={{ own: true, game: game!, task }} label={`Answer ${name(f)}`} />)}{children}</section>;
}

// ------------------------------------------------------------------ in a friend's open game
/** Over every page of it. */
export function VisitBar({ v, here, back, home }: { v: Visit; here: boolean; back: () => void; /** The owner's own game to go back to. */ home: string | null }) {
  return <section className="visit-bar" aria-label="Whose game this is"><span className={`dot ${here ? 'approved' : ''}`} /><p><strong>{v.gameName}</strong> is {v.name}'s game. {here ? 'Look around as you like. Only they can change it.' : `${v.name} is away, so this may be out of date.`}</p>{v.place && <a className="btn" href={`https://www.roblox.com/games/${v.place}`} target="_blank" rel="noreferrer">See it on Roblox</a>}<button onClick={back}>{home ? `Back to ${home}` : 'Back'}</button></section>;
}
/** Instead of the page, when there is nothing to show. */
export function NotHere({ v, here, problem, gone }: { v: Visit; here: boolean; problem?: string; /** They do not show this game any more. */ gone: boolean }) {
  return <div className="empty">{gone ? <><h1>{v.name} does not show {v.gameName} any more</h1><p>They choose which of their games you can look at.</p></> : !here ? <><h1>{v.name} is away</h1><p>{problem || `Their PC is off, or Brick Foreman is closed there. ${v.gameName} is on their PC, so you can look at it when it is open. This page notices by itself.`}</p></> : <p>Asking {v.name}'s PC…</p>}</div>;
}
/** What changed in one file of theirs. */
export function TheirDiff({ review, path }: { review: number; path: string }) {
  const l = useLoad<{ text: string; more: boolean }>(() => api(`/reviews/${review}/diff?${new URLSearchParams({ path })}`), `${review} ${path}`); return l.data ? <><Diff text={l.data.text} />{l.data.more && <p className="muted small">There is more of it in their game.</p>}</> : <p className="empty">{l.error || 'Asking their PC…'}</p>;
}
/** The sounds of their game. Agents make sounds from code, so the own orchestrator can have the same one made. */
export function TheirSounds({ game, find, ask }: { game: number; find: string; ask: AskFor }) {
  const v = looking(), l = useLoad<FriendSound[]>(() => api(`/games/${game}/sounds`), `sounds ${game}`), hit = l.data?.filter((s) => find.toLowerCase().split(/\s+/).every((w) => `${s.name} ${s.about}`.toLowerCase().includes(w))); if (!v || !hit?.length) return null;
  return <section className="friend-sounds"><h2>Sounds <span className="muted">{hit.length}</span></h2><ul>{hit.map((s) => <li key={s.name}><Play of={s} name={s.name} loop={s.loop} /><div><strong>{s.name.replace(/_/g, ' ').replace(/([a-z\d])([A-Z])/g, '$1 $2')}</strong><p className="muted small">{s.about}</p></div><button onClick={() => ask(`Make the sound ${s.name} from ${v.name}'s game ${v.gameName} for our game too, the same way it is made there.`)}>Ask for it</button></li>)}</ul></section>;
}
/** How far the copy of a model is. */
export function useCopying() { const [c, set] = useState<Copying | null>(null); useStream((k, v) => { if (k === 'friends' && v && 'copying' in v) set(v.copying); }); return c; }

function Sees({ f, games, reload }: { f: Friend; games: Game[]; reload: () => Promise<void> }) {
  const [on, set] = useState(f.games), [chat, setChat] = useState(f.chat), [said, setSaid] = useState(''), [sure, setSure] = useState(false), a = useAct(), same = chat === f.chat && on.length === f.games.length && on.every((x) => f.games.includes(x));
  return <div className="friend-sees"><section><h3>Games {f.name} may look at</h3><Ticks games={games} on={on} set={(l) => { set(l); setSaid(''); }} /><p className="muted small">{SEES}</p>
      <label className="check"><input type="checkbox" checked={chat} disabled={!on.length} onChange={(e) => { setChat(e.target.checked); setSaid(''); }} /><span>Also my chat with the orchestrator in these games</span></label>
      <div className="row"><button className="primary" disabled={a.busy || same} onClick={() => a.act(async () => { await api(`/friends/${f.id}/sees`, { games: on, chat: chat && on.length > 0 }); if (!on.length) setChat(false); await reload(); setSaid('Saved. It counts from now on.'); })}>Save</button><span role="status" className="muted">{same && said}</span></div>{a.note}</section>
    {f.code && <section><h3>Is it really {f.name}?</h3><p className="muted">What goes between your two PCs is locked, and only they can open it. To be sure that nobody sits in between, compare this number once. It has to be the same in {f.name}'s Settings, where it says what you see.</p><p><code className="friend-code">{f.code}</code></p></section>}
    <section><h3>End this</h3>{sure ? <><p><strong>Stop being linked with {f.name}?</strong> Neither of you can look at the other's games any more, and what you wrote to each other goes. Models that were copied stay in the library.</p><div className="row"><button className="danger" disabled={a.busy} onClick={() => a.act(async () => { await api(`/friends/${f.id}/remove`, {}); location.hash = '#settings/friends'; await reload(); })}>Yes, end it</button><button onClick={() => setSure(false)}>Keep it</button></div></> : <div className="row"><button onClick={() => setSure(true)}>End the link…</button></div>}</section></div>;
}
