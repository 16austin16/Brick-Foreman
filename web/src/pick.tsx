// Check boxes on the cards of a library page, and the bar that does something with everything that is ticked.
import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';

/** Something ticked. x is the thing itself, for pages that no longer show everything that was ticked on them. */
export interface Pick { id: string; name: string; x?: unknown }
export interface Bad { name: string; why: string }
export interface Act {
  label: string; /** What of the ticked things it can be done with. */ of: Pick[]; main?: boolean; /** Asks first, in these words. */ sure?: string; danger?: boolean;
  /** Such as "Saving". */ doing: string; done: (n: number) => string;
  each?: (id: string) => Promise<unknown>; /** All in one go, for what would otherwise be announced one by one. Says what did not work, by id. */ all?: (ids: string[]) => Promise<Record<string, string>>;
}
interface Now { on: Map<string, Pick>; run: { doing: string; n: number; of: number } | null; said: { text: string; bad: Bad[] } | null }
export interface Picks { now: Now; set: (l: Pick[], on: boolean) => void; clear: () => void; heard: () => void; run: (a: Act) => Promise<void> }

function make() {
  let now: Now = { on: new Map(), run: null, said: null }; const ears = new Set<() => void>(), put = (v: Partial<Now>) => { now = { ...now, ...v }; for (const f of ears) f(); };
  return {
    open: 0, get: () => now, watch: (f: () => void) => { ears.add(f); return () => { ears.delete(f); }; },
    set(l: Pick[], on: boolean) { const m = new Map(now.on); for (const p of l) if (on) m.set(p.id, p); else m.delete(p.id); put({ on: m, said: null }); },
    clear() { put({ on: new Map() }); }, heard() { put({ said: null }); },
    /** One after the other. What did not work stays ticked and is named with the reason. */
    async run(a: Act) {
      if (now.run || !a.of.length) return; const list = [...a.of], bad = new Map<string, string>(); put({ run: { doing: a.doing, n: 0, of: list.length }, said: null });
      if (a.all) { try { for (const [id, why] of Object.entries(await a.all(list.map((p) => p.id)))) bad.set(id, why); } catch (e: any) { for (const p of list) bad.set(p.id, e.message); } }
      else for (const [i, p] of list.entries()) { put({ run: { doing: a.doing, n: i + 1, of: list.length } }); try { await a.each!(p.id); } catch (e: any) { bad.set(p.id, e.message); } }
      const m = new Map(now.on); for (const p of list) if (!bad.has(p.id)) m.delete(p.id); const n = list.length - bad.size;
      put({ on: m, run: null, said: { text: n ? a.done(n) : '', bad: list.filter((p) => bad.has(p.id)).map((p) => ({ name: p.name, why: bad.get(p.id)! })) } });
    },
  };
}
const kept = new Map<string, ReturnType<typeof make>>();
/** What is ticked on one page. Leaving the page forgets it, unless something is still being done with it. */
export function usePicks(key: string): Picks {
  const st = useMemo(() => kept.get(key) ?? make(), [key]), now = useSyncExternalStore(st.watch, st.get);
  useEffect(() => { st.open++; kept.set(key, st); return () => { st.open--; if (!st.open && !st.get().run) kept.delete(key); }; }, [key, st]);
  return { now, set: st.set, clear: st.clear, heard: st.heard, run: st.run };
}

export const Tick = ({ picks, p }: { picks: Picks; p: Pick }) => <label className="card-tick"><input type="checkbox" aria-label={`Select ${p.name}`} disabled={!!picks.now.run} checked={picks.now.on.has(p.id)} onChange={(e) => picks.set([p], e.target.checked)} /></label>;
/** Ticks a whole section, or nothing in it. */
export function TickAll({ picks, list, of }: { picks: Picks; list: Pick[]; of: string }) {
  if (list.length < 2) return null; const all = list.every((p) => picks.now.on.has(p.id)), text = all ? 'Select none' : 'Select all';
  return <button className="quiet tick-all" aria-label={`${text}: ${of}`} disabled={!!picks.now.run} onClick={() => picks.set(list, !all)}>{text}</button>;
}

const names = (l: string[]) => l.length > 6 ? `${l.slice(0, 5).join(', ')} and ${l.length - 5} more` : l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0];
/** The bar at the bottom of a page: how many are ticked and what can be done with them. */
export function PickBar({ picks, count, acts, none, more, panel }: { picks: Picks; /** Of what is still there. */ count: number; acts: Act[]; /** Why there is nothing to do with them. */ none: string; /** A button that opens a panel of its own. */ more?: string; panel?: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(''), { run, said } = picks.now, can = acts.filter((a) => a.of.length), ask = can.find((a) => a.sure && a.label === open), shown = !!more && !!panel && open === more, close = () => setOpen('');
  useEffect(() => { if (!count) setOpen(''); }, [count]);
  if (!count && !run && !said) return null; const whys = [...new Set(said?.bad.map((b) => b.why))];
  return <div className="pick-bar" role="region" aria-label="Selected">
    {said && <div className="pick-said"><div role="status">{said.text && <p className="ok">{said.text}</p>}{whys.map((why) => <p key={why} className="error">{names(said.bad.filter((b) => b.why === why).map((b) => b.name))}: {why}</p>)}</div><button className="quiet" onClick={picks.heard}>OK</button></div>}
    {run ? <div className="pick-run"><p role="status">{run.doing} {run.n ? `${run.n} of ${run.of}` : run.of}…</p><progress max={run.of} value={run.n ? run.n - 1 : undefined} aria-label={run.doing} /></div>
      : count > 0 && <>{shown && <div className="pick-panel">{panel(close)}</div>}
        {ask ? <><p>{ask.sure} <span className="muted">{names(ask.of.map((p) => p.name))}.</span></p><div className="row"><button className={ask.danger ? 'danger' : 'primary'} onClick={() => { close(); picks.run(ask); }}>{ask.label} {ask.of.length}</button><button onClick={close}>Cancel</button></div></>
          : !shown && <div className="pick-row"><p><strong>{count} selected</strong></p><button className="quiet" onClick={picks.clear}>Clear</button><div className="row">{can.length || more ? <>{[...can.filter((a) => !a.danger), null, ...can.filter((a) => a.danger)].map((a) => !a ? more && <button key="more" onClick={() => setOpen(more)}>{more}</button> : <button key={a.label} className={a.main ? 'primary' : a.danger ? 'danger-quiet' : ''} onClick={() => a.sure ? setOpen(a.label) : picks.run(a)}>{a.label}{a.of.length < count && ` (${a.of.length})`}</button>)}</> : <span className="muted">{none}</span>}</div></div>}</>}
  </div>;
}
