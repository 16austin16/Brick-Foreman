// More pages that are only for looking: what players wrote, what is kept in the library, and what is played on Roblox.
import { useRef, useState } from 'react';
import type { PhoneFeedback, PhoneItem, PhoneLibrary, PhoneTrend, PhoneTrendGame, PhoneTrends } from '../../server/phoneapp.ts';
import { num } from '../src/api.ts';
import { Plot, shortNum } from '../src/plot.tsx';
import type { connect } from './line.ts';
import { day, useLook } from './looking.tsx';
import { Shown } from './pic.tsx';
type Ask = ReturnType<typeof connect>['ask'];
type Big = (url: string, alt: string) => void;

export function Feedback({ ask, game }: { ask: Ask; game: number }) {
  const l = useLook<PhoneFeedback>(() => ask('feedback', { game }), String(game), (v) => v.wait ? 1500 : v.problem ? 30_000 : 3 * 60_000), last = useRef<Extract<PhoneFeedback, { wait: false }> | null>(null), [done, setDone] = useState(false); if (l.data && !l.data.wait && (!l.data.problem || !last.current?.messages.length)) last.current = l.data; const f = last.current, problem = l.data && !l.data.wait ? l.data.problem : '', list = f?.messages.filter((m) => m.open !== done) ?? [];
  return <div className="list"><header><h1>Player feedback</h1><p className="muted small">You answer on your PC, on the Admin page.</p></header>{l.error && <p className="error" role="alert">{l.error}</p>}
    {!f ? !l.error && <p className="muted" role="status">Asking Roblox…</p> : !f.connected ? <p>This game's feedback is not connected yet. Open the Admin page on your PC and choose Feedback.</p> : <>{problem && <div className="pauseall" role="alert"><p className="error">{problem}</p><p className="muted small">{f.messages.length ? 'These are the messages from before. ' : ''}This page tries again by itself.</p><button onClick={l.again}>Try again now</button></div>}{(!problem || f.messages.length > 0) && <>
      <div className="seg" role="group" aria-label="Which messages"><button aria-pressed={!done} onClick={() => setDone(false)}>To answer ({f.open})</button><button aria-pressed={done} onClick={() => setDone(true)}>Done</button></div>
      {!list.length && <p className="muted">{!f.messages.length ? 'No player has sent feedback yet.' : done ? 'Nothing is done yet.' : 'Nothing waits for an answer.'}</p>}
      {list.length > 0 && <div className="things">{list.map((m, i) => <article key={i} className="wrote"><p className="muted small"><strong>{m.from}</strong>{m.kind && `, ${m.kind}`}{m.at && `, ${day(m.at)}`}</p><p className="lines">{m.text}</p>{m.replies.map((r, j) => <p key={j} className="reply lines"><strong className="small">{r.mine ? 'You' : 'Answer'}</strong>{'\n'}{r.text}</p>)}{m.waiting && <p className="reply lines"><strong className="small">You, sent when they play again</strong>{'\n'}{m.waiting}</p>}</article>)}</div>}
      {f.more && <p className="muted small">There are more messages than fit here.</p>}</>}</>}</div>;
}

function Item({ x, ask, big }: { x: PhoneItem; ask: Ask; big: Big }) {
  return <details className="thing"><summary>{x.pictures[0] ? <Shown ask={ask} path={x.pictures[0]} alt="" /> : <span className="noicon" aria-hidden="true">{x.name.slice(0, 1).toUpperCase()}</span>}<span><strong>{x.name}</strong>{x.from && <small>{x.from}</small>}</span></summary>
    <div>{x.pictures.map((p, i) => <Shown key={p} ask={ask} path={p} alt={`${x.name}, picture ${i + 1}`} big={big} />)}{x.about && <p className="lines">{x.about}</p>}{x.tags.length > 0 && <p className="muted small">{x.tags.join(', ')}</p>}{x.guide && <details><summary>How it is made</summary><p className="lines small">{x.guide}</p></details>}</div></details>;
}
export function Library({ ask, big }: { ask: Ask; big: Big }) {
  const l = useLook<PhoneLibrary>(() => ask('library'), 'library', () => 60_000), [kind, setKind] = useState<'models' | 'styles'>('models'), [find, setFind] = useState(''), v = l.data, all = v?.[kind] ?? [], q = find.trim().toLowerCase(), list = all.filter((x) => `${x.name} ${x.from} ${x.tags.join(' ')}`.toLowerCase().includes(q));
  return <div className="list"><header><h1>Library</h1><p className="muted small">Kept for all your games. You add them to a game on your PC.</p></header>{l.error && <p className="error" role="alert">{l.error}</p>}{!v ? !l.error && <p className="muted" role="status">Asking your PC…</p> : <>
    <div className="seg" role="group" aria-label="What to show"><button aria-pressed={kind === 'models'} onClick={() => setKind('models')}>3D models ({v.models.length})</button><button aria-pressed={kind === 'styles'} onClick={() => setKind('styles')}>Styles ({v.styles.length})</button></div>
    {all.length > 5 && <input type="search" aria-label="Find in the library" placeholder="Find" value={find} onChange={(e) => setFind(e.target.value)} />}
    {list.length ? <div className="things">{list.map((x) => <Item key={`${kind} ${x.id}`} x={x} ask={ask} big={big} />)}</div> : <p className="muted">{all.length ? 'Nothing matches.' : kind === 'models' ? 'No 3D models are saved yet. You save them from a game on your PC.' : 'No styles are saved yet.'}</p>}</>}</div>;
}

const change = (g: PhoneTrend) => { if (!g.before) return ''; const c = g.players / g.before - 1; return Math.abs(c) < 0.005 ? 'same as before' : `${c > 0 ? '▲' : '▼'} ${Math.abs(c * 100).toFixed(Math.abs(c) < 0.1 ? 1 : 0)}%`; };
function TrendGame({ g, ask }: { g: PhoneTrend; ask: Ask }) {
  const l = useLook<PhoneTrendGame>(() => ask('trend', { id: g.id }), String(g.id), (v) => v.wait ? 1500 : 10 * 60_000), d = l.data && !l.data.wait ? l.data : null, at = (h: number, full = false) => new Date(h * 3_600_000).toLocaleString([], full ? { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric' } : { month: 'short', day: 'numeric' });
  return <div>{l.error && <p className="error">{l.error}</p>}{!d ? !l.error && <p className="muted" role="status">Asking Roblox…</p> : <>
    {d.players.filter((x) => x !== null).length > 1 && <section><h3>Players in the last 7 days</h3><Plot at={d.hours} values={d.players} step={4} say={(n, short) => short ? shortNum(n) : num(n)} when={at} about="Players over 7 days" unit="playing" /></section>}
    <dl className="stats">{([['Visits', shortNum(d.visits)], ['Favorites', shortNum(d.favorites)], ['Likes', g.likes === null ? 'None' : `${Math.round(g.likes * 100)}%`]] as const).map(([name, n]) => <div key={name}><dt>{name}</dt><dd>{n}</dd></div>)}</dl>
    <p className="muted small">{[d.creator && `By ${d.creator}`, d.maxPlayers && `up to ${d.maxPlayers} players in a server`, d.updated && `updated ${new Date(d.updated).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}`].filter(Boolean).join(', ')}</p>{d.description && <p className="lines">{d.description}</p>}<a className="button" href={`https://www.roblox.com/games/${g.place}`} target="_blank" rel="noreferrer">Open on Roblox</a></>}</div>;
}
export function Trending({ ask }: { ask: Ask }) {
  const [chart, setChart] = useState(''), l = useLook<PhoneTrends>(() => ask('trends', { chart }), chart, (v) => v.wait ? 1500 : 10 * 60_000), last = useRef<Extract<PhoneTrends, { wait: false }> | null>(null), [open, setOpen] = useState(0); if (l.data && !l.data.wait) last.current = l.data; const t = last.current, there = l.data && !l.data.wait, c = t?.charts.find((x) => x.id === (chart || t.chart));
  return <div className="list"><header><h1>Trending on Roblox</h1>{t && <p className="muted small">Read {day(t.fetched)}.{t.comparedTo ? ` Changes are since ${day(t.comparedTo)}.` : ''}</p>}</header>{l.error && <p className="error" role="alert">{l.error}</p>}
    {!t ? !l.error && <p className="muted" role="status">Asking Roblox for its charts…</p> : <><select aria-label="Chart" value={c?.id} onChange={(e) => { setChart(e.target.value); setOpen(0); }}>{t.charts.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>{c?.about && <p className="muted small">{c.about}</p>}
      {!there ? !l.error && <p className="muted" role="status">Asking your PC…</p> : <div className="things">{t.games.map((g, i) => <details key={g.id} className="thing" open={open === g.id}><summary onClick={(e) => { e.preventDefault(); setOpen(open === g.id ? 0 : g.id); }}>{g.icon ? <Shown key={g.icon} ask={ask} path={g.icon} alt="" /> : <span className="noicon" aria-hidden="true">{g.name.slice(0, 1).toUpperCase()}</span>}<span><strong>{i + 1}. {g.name}</strong><small>{[`${shortNum(g.players)} playing`, change(g), g.genre].filter(Boolean).join(', ')}</small></span></summary>{open === g.id && <TrendGame g={g} ask={ask} />}</details>)}</div>}</>}</div>;
}
