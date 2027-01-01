// The notes from the game's own admin menu: read them, add one, tick them off, and hand them to the orchestrator.
import { useState, type ReactNode } from 'react';
import { keyed } from './keylink.tsx';
import { api, useLoad, useStream, type State } from './api.ts';
import type { NotesPage } from '../../server/notes.ts';
import { PickBar, Tick, TickAll, usePicks, type Pick } from './pick.tsx';

const LONGEST = 500, day = (t: number) => new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
type Failed = { failed: Record<string, string> };

/** Says where the game keeps its notes. What the game's code suggests is filled in already. */
function Connect({ id, p, done }: { id: number; p: NotesPage; done: (p: NotesPage) => void }) {
  const [at, setAt] = useState(p.at ?? p.guess ?? { store: '', key: '', scope: '' }), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const look = async () => { setBusy(true); setError(''); try { done(await api<NotesPage>(`/games/${id}/notes/connect`, { at })); } catch (e: any) { setError(e.message); } finally { setBusy(false); } };
  return <form className="stack notes-form" onSubmit={(e) => { e.preventDefault(); look(); }}>
    <p>If your game has an admin menu where you write down things to fix, they can show up here. You can add notes from here too, and send them to the orchestrator.</p>
    <p className="muted">{p.guess && !p.at ? 'Your game’s code seems to keep them here. Check it, then press the button.' : 'Your game keeps them in a data store. The orchestrator can tell you the names if you ask it.'}</p>
    <div className="field"><label htmlFor="n-s">Data store</label><input id="n-s" required maxLength={50} value={at.store} onChange={(e) => setAt({ ...at, store: e.target.value })} /></div>
    <div className="field"><label htmlFor="n-k">Key</label><input id="n-k" required maxLength={50} value={at.key} onChange={(e) => setAt({ ...at, key: e.target.value })} /></div>
    {error && <p className="error" role="alert">{keyed(error)}</p>}<div><button className="primary" disabled={busy}>{busy ? 'Asking Roblox…' : 'Show my notes'}</button></div></form>;
}

function Add({ id, p, done }: { id: number; p: NotesPage; done: () => Promise<unknown> }) {
  const [text, setText] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(''), [ok, setOk] = useState(false);
  if (p.noAdd) return <p className="muted small">{p.noAdd}</p>;
  const add = async () => { if (busy || !text.trim()) return; setBusy(true); setError(''); setOk(false); try { await api(`/games/${id}/notes/add`, { text }); setText(''); setOk(true); await done(); } catch (e: any) { setError(e.message); } finally { setBusy(false); } };
  return <form className="field" onSubmit={(e) => { e.preventDefault(); add(); }}><label htmlFor="n-t">New note</label>
    <textarea id="n-t" rows={3} maxLength={LONGEST} value={text} aria-describedby="n-h" onChange={(e) => { setText(e.target.value); setOk(false); }} />
    <p id="n-h" className="muted small">It is saved in your live game and shows in the admin menu when you open the menu again.{p.hides && ' Other admins see that there is a note, but not its words, because only the game can run them through Roblox’s filter.'}</p>
    {error && <p className="error" role="alert">{keyed(error)}</p>}<div className="row"><button className="primary" disabled={busy || !text.trim()}>{busy ? 'Adding…' : 'Add note'}</button><span className="ok" role="status">{ok && 'Added.'}</span></div></form>;
}

export function NotesView({ s, head }: { s: State; /** Of the Admin page. */ head: ReactNode }) {
  const id = s.game.id, { data, error, reload } = useLoad<NotesPage>(() => api(`/games/${id}/notes`), id), [moving, setMoving] = useState(false), [all, setAll] = useState(false), [busy, setBusy] = useState(false), picks = usePicks(`notes-${id}`);
  useStream((k) => { if (k === 'open') reload(); }); // not on news about the key: looking checks the key, which is such news
  const again = async () => { setBusy(true); await reload(); setBusy(false); };
  if (error) return <div className="scroll notes">{head}<p className="error">{keyed(error)}</p></div>;
  if (!data) return <div className="scroll notes">{head}<p className="muted" role="status">Reading the notes from Roblox…</p></div>;
  if (!data.at || moving) return <div className="scroll notes">{head}<Connect id={id} p={data} done={() => { setMoving(false); reload(); }} />{moving && <div className="row"><button onClick={() => setMoving(false)}>Cancel</button><button className="danger-quiet" onClick={async () => { await api(`/games/${id}/notes/connect`, { at: null }); setMoving(false); reload(); }}>Stop showing them here</button></div>}</div>;
  const open = data.notes.filter((n) => !n.done), shut = data.notes.filter((n) => n.done), shown = all ? shut : open, pick = (n: { key: string; text: string }): Pick => ({ id: n.key, name: n.text.length > 40 ? `${n.text.slice(0, 40)}…` : n.text });
  const ticked = data.notes.filter((n) => picks.now.on.has(n.key)), tick = (done: boolean) => async (keys: string[]) => { const r = await api<Failed>(`/games/${id}/notes/tick`, { keys, done }); await reload(); return r.failed; };
  return <div className="scroll notes">{head}<div className="lib-top full"><h2>Notes</h2><div className="row"><button disabled={busy} onClick={again}>{busy ? 'Looking…' : 'Look again'}</button><button className="quiet" onClick={() => setMoving(true)}>Change where they are</button></div></div>
    {data.problem ? <p className="error" role="alert">{keyed(data.problem)}</p> : <><div className="notes-cols full"><Add id={id} p={data} done={reload} /><div className="notes-side">
      <div className="lib-top"><div className="seg" role="group" aria-label="Which notes"><button aria-pressed={!all} onClick={() => { picks.clear(); setAll(false); }}>To do ({open.length})</button><button aria-pressed={all} onClick={() => { picks.clear(); setAll(true); }}>Done ({shut.length})</button></div><TickAll picks={picks} list={shown.map(pick)} of={all ? 'done' : 'to do'} /></div>
      {shown.length ? <ul className="live-cards note-tiles">{shown.map((n) => <li key={n.key} className={picks.now.on.has(n.key) ? 'on' : ''}><Tick picks={picks} p={pick(n)} /><div><p>{n.text}</p><p className="muted small">{[n.at && day(n.at), n.place, !n.mine && 'From another admin', n.sent && `Sent to the orchestrator ${day(n.sent)}`].filter(Boolean).join(' · ')}</p></div></li>)}</ul> : <p className="muted">{all ? 'Nothing is ticked off yet.' : 'Nothing to do. New notes from your game show up here.'}</p>}</div></div>
      <PickBar picks={picks} count={ticked.length} none="" acts={[
        { label: 'Send to the orchestrator', main: true, of: ticked.filter((n) => !n.done).map(pick), doing: 'Sending', done: (n) => `Sent ${n} to the orchestrator.`, all: async (keys) => { const r = await api<Failed>(`/games/${id}/notes/send`, { keys }); await reload(); return r.failed; } },
        ...data.canTick ? [{ label: 'Mark as done', of: ticked.filter((n) => !n.done).map(pick), doing: 'Ticking off', done: (n: number) => `Ticked off ${n} in your game.`, all: tick(true) }, { label: 'Put back to do', of: ticked.filter((n) => n.done).map(pick), doing: 'Putting back', done: (n: number) => `Put back ${n}.`, all: tick(false) }] : []]} /></>}</div>;
}
