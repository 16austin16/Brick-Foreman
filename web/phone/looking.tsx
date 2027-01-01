// The two pages that are only for looking: how much of the plan is left, and how the published game does.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { PhoneNumbers, PhoneUsage } from '../../server/phoneapp.ts';
import type { LineId } from '../../server/numbers.ts';
import { num } from '../src/api.ts';
import { Bars, KINDS, LINES, Plot, share, shortNum } from '../src/plot.tsx';
import type { connect } from './line.ts';
type Ask = ReturnType<typeof connect>['ask'];

/** Asks when the page opens, and again after the time that next says. What was there stays in sight meanwhile. */
function useLook<T>(get: () => Promise<T>, key: string, next: (v: T) => number) {
  const [v, set] = useState<{ key: string; data: T } | null>(null), [error, setError] = useState(''), [n, again] = useState(0);
  useEffect(() => {
    let on = true, t = 0; const go = () => { if (document.hidden) { t = window.setTimeout(go, 3000); return; } void get().then((data) => { if (!on) return; set({ key, data }); setError(''); t = window.setTimeout(go, next(data)); }, (e) => { if (!on) return; setError(/only possible on your PC/.test(e.message) ? 'The app on your PC is an older version. Press Update now there.' : e.message); t = window.setTimeout(go, 20_000); }); };
    go(); return () => { on = false; clearTimeout(t); };
  }, [key, n]);
  return { data: v?.key === key ? v.data : null, error, again: () => again(n + 1) };
}
const price = (n: number) => n > 0 && n < 0.01 ? 'under $0.01' : `$${n.toFixed(2)}`, date = (t: number, zone?: string) => new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric', timeZone: zone });
const soon = (t: number) => { const d = new Date(t), time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); return d.toDateString() === new Date().toDateString() ? `today at ${time}` : `${d.toLocaleDateString([], { weekday: 'long' })} at ${time}`; };
/** How full something is. */
function Meter({ name, used, text, note }: { name: string; used: number; text: string; note: string }) {
  return <div className="full-bar"><p><strong>{name}</strong><span>{text}</span></p><div className={`meter ${used >= 90 ? 'full' : used >= 75 ? 'high' : ''}`} role="meter" aria-label={name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(used)}><i style={{ width: `${Math.min(100, used)}%` }} /></div>{note && <p className="muted small">{note}</p>}</div>;
}

export function Usage({ ask }: { ask: Ask }) {
  const [days, setDays] = useState(7), l = useLook<PhoneUsage>(() => ask('usage', { days }), String(days), (v) => v.plans.some((p) => !p.list && !p.error) ? 4000 : 90_000), last = useRef<PhoneUsage | null>(null); if (l.data) last.current = l.data;
  const u = l.data ?? last.current, c = u?.credit, t = l.data?.total, priced = !!t?.cost, rows = (list: { name: string; cost: number; tokens: number }[]) => { const top = Math.max(...list.map((r) => priced ? r.cost : r.tokens), 0) || 1; return list.map((r) => ({ label: r.name, part: (priced ? r.cost : r.tokens) / top, text: priced ? r.cost ? price(r.cost) : 'no price' : num(r.tokens) })); };
  return <div className="list"><h1>Usage</h1>{l.error && <p className="error" role="alert">{l.error}</p>}{!u ? !l.error && <p className="muted" role="status">Asking your PC…</p> : <>
    {u.plans.map((p) => <section key={p.name}><h2>Your {p.name} plan</h2>{p.list ? p.list.map((x) => <Meter key={x.name} name={x.name} used={x.percent} text={x.percent >= 100 ? 'Used up' : `${Math.max(0, 100 - Math.round(x.percent))}% left`} note={x.resets ? `Full again ${soon(Date.parse(x.resets))}` : ''} />) : <p className={p.error ? 'error' : 'muted'}>{p.error || `Asking ${p.name}…`}</p>}</section>)}
    {u.paid && <p className="muted">Claude runs on an API key, so there is no plan limit.</p>}
    {c && <section><h2>Your API credits</h2>{c.left === null ? <p>{price(c.spent)} used since {date(c.since)}.</p> : <Meter name="This month" used={c.may ? c.spent / c.may * 100 : 100} text={`${price(c.left)} left`} note={`${price(c.spent)} of ${price(c.may)} used. Full again on ${date(c.again)}.`} />}{c.empty && <p className="error">Anthropic says nothing is left on this key.</p>}</section>}
    <section><h2>What this app used</h2><div className="seg" role="group" aria-label="Period">{([[1, 'Today'], [7, '7 days'], [30, '30 days']] as const).map(([n, name]) => <button key={n} aria-pressed={days === n} onClick={() => setDays(n)}>{name}</button>)}</div>
      {!t ? !l.error && <p className="muted" role="status">Asking your PC…</p> : !t.runs ? <p className="muted">Nothing used in this period. A run is added when it ends.</p> : <><p><strong className="sum">{priced ? `About ${price(t.cost)}` : `${num(t.tokens)} tokens`}</strong></p><p className="muted small">{priced ? u.paid ? 'An estimate of what Anthropic bills for this.' : 'What it would cost at API prices. On a plan you do not pay this.' : 'Codex gives no price for them.'}</p>
        <Bars head={['Agent', priced ? 'Price' : 'Tokens']} rows={rows(l.data!.agents).map((r, i) => ({ ...r, label: l.data!.agents[i].model ? `${r.label}, ${l.data!.agents[i].model}` : r.label }))} />{l.data!.games.length > 1 && <Bars head={['Game', priced ? 'Price' : 'Tokens']} rows={rows(l.data!.games)} />}</>}</section></>}</div>;
}

const DAY = 24 * 3_600_000;
export function GameNumbers({ ask, game }: { ask: Ask; game: number }) {
  const l = useLook<PhoneNumbers>(() => ask('numbers', { game }), String(game), (v) => v.wait ? 1500 : 30 * 60_000), d = l.data && !l.data.wait ? l.data : null, n = d?.numbers, [pick, setPick] = useState<LineId>('players'), line = n?.lines.find((x) => x.id === pick) ?? n?.lines[0], hours = useMemo(() => n ? Array.from({ length: line?.days.length ?? 0 }, (_, i) => (n.from + i) * 24) : [], [n, line]);
  const top = Math.max(...(n?.leaving.map((x) => x.share) ?? []), 0.01), day = (h: number, full = false) => new Date(h * DAY / 24).toLocaleDateString([], { timeZone: 'UTC', month: 'short', day: 'numeric', ...(full && { weekday: 'short' }) });
  return <div className="list"><header><h1>Numbers</h1>{n && <p className="muted small">From Roblox, read {soon(n.at)}. Roblox counts by the day.</p>}</header>{l.error && <p className="error" role="alert">{l.error}</p>}
    {!d ? !l.error && <p className="muted" role="status">Asking Roblox. This can take a minute…</p> : d.needs ? <p>{d.needs === 'link' ? 'This game is not on Roblox yet.' : d.needs === 'key' ? 'There is no Roblox API key yet. Save one on the Roblox page of the app on your PC.' : 'Your Roblox key may not read numbers yet. The Numbers page on your PC shows how to allow it.'}</p>
      : !n?.lines.length ? <p>Roblox has no numbers for this game yet. They show up once people have played the published game for a day or two.</p> : <>
      <section><h2>Last 28 days</h2><div className="tiles">{n.lines.map((x) => { const c = x.now !== null && x.before ? x.now / x.before - 1 : null, f = LINES[x.id]; return <button key={x.id} aria-pressed={x.id === line!.id} onClick={() => setPick(x.id)}><span>{f.name}</span><strong>{x.now === null ? 'None yet' : f.say(x.now)}</strong><small>{c === null ? 'Nothing to compare' : Math.abs(c) < 0.03 ? 'Same as before' : `${c > 0 ? '▲' : '▼'} ${Math.round(Math.abs(c) * 100)}% ${c > 0 ? 'more' : 'less'}`}</small></button>; })}</div><p className="muted small">Compared with the 28 days before.</p></section>
      <section><h2>{LINES[line!.id].name}</h2><p className="muted small">{LINES[line!.id].about}</p>{line!.days.filter((x) => x !== null).length > 1 ? <Plot at={hours} values={line!.days} step={24} say={LINES[line!.id].say} when={day} about={LINES[line!.id].name} unit={LINES[line!.id].unit} column="Day" /> : <p className="muted small">There is only one day so far.</p>}</section>
      <section><h2>What to fix first</h2>{n.few ? <p className="muted">There are too few players so far to draw conclusions.</p> : n.fix.length ? <ol className="fixes">{n.fix.slice(0, 3).map((f) => <li key={f.id}><strong>{f.title}</strong><p>{f.why}</p></li>)}</ol> : <p className="muted">Nothing stands out.</p>}</section>
      {n.leaving.length > 0 && <section><h2>When new players leave</h2><p className="muted small">How long their first visit lasted.</p><Bars head={['Minutes', 'Left in that time']} rows={n.leaving.map((x) => ({ label: x.label, part: x.share / top, text: share(x.share) }))} /></section>}
      {n.funnels.map((f) => <section key={f.name}><h2>{f.name}</h2><p className="muted small">How many players got to each step.</p><Bars head={['Step', 'Players']} rows={f.steps.map((s, i) => ({ label: s.label, part: s.players / (f.steps[0].players || 1), text: num(s.players), note: i ? `${share(Math.max(0, 1 - s.players / (f.steps[i - 1].players || 1)))} lost` : undefined }))} /></section>)}
      {(n.money ?? []).map((m) => { const most = Math.max(...m.earned.map((y) => y.amount), ...m.spent.map((y) => y.amount)); return <section key={`money ${m.name}`}><h2>{m.name} in the game</h2><p className="muted small">What players earned and spent.{m.wallet !== null && ` A player has ${num(Math.round(m.wallet))} on average.`}</p>{(['earned', 'spent'] as const).map((k) => m[k].length > 0 && <Bars key={k} head={[k === 'earned' ? 'Earned' : 'Spent', m.name]} rows={m[k].map((x) => ({ label: KINDS[x.label] ?? x.label, part: x.amount / most, text: shortNum(x.amount) }))} />)}</section>; })}
      {!!n.events?.length && <section><h2>What players do</h2><Bars head={['Event', 'Times']} rows={n.events.map((e) => ({ label: e.name.replace(/([a-z])([A-Z])/g, '$1 $2'), part: e.times / n.events![0].times, text: shortNum(e.times), note: `${num(e.players)} players` }))} /></section>}
      {n.sells.length > 0 && <section><h2>What sells</h2><Bars head={['Item', 'Robux']} rows={n.sells.map((x) => ({ label: x.name, part: x.robux / n.sells[0].robux, text: num(Math.round(x.robux)) }))} /></section>}
      {(n.page || n.crashes) && <section><h2>Also</h2>{n.page && <p>{num(n.page.seen)} people were shown the game on Roblox and {num(n.page.played)} played it, {share(n.page.played / n.page.seen)}.</p>}{n.crashes && <p>{num(n.crashes.count)} crashes in {num(n.crashes.visits)} visits, {share(n.crashes.count / n.crashes.visits)}.</p>}</section>}
      {n.missing.length > 0 && <p className="muted small">Roblox did not give this just now: {n.missing.join(', ')}.</p>}</>}</div>;
}
