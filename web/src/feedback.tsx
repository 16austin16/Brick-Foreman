// What players wrote in the game's own feedback form, and the answers to it.
import { useState, type ReactNode } from 'react';
import { keyed } from './keylink.tsx';
import { api, useLoad, useStream, type State } from './api.ts';
import type { FeedbackPage, Message } from '../../server/feedback.ts';

const LONGEST = 500, day = (t: number) => new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
type Ask = (text: string) => void;
const RULES = 'I write a reply in Brick Foreman, outside the game. It is put on the saved message as fromApp = { t = <Unix seconds>, by = <my UserId>, text = <up to 500 characters> }, beside the replies that are there. It is NOT filtered yet, so nobody may see it and it must never be sent to a client. When the player who wrote the message is on the server (when they join, and when they open their feedback), the server runs that text through TextService:FilterStringAsync with that player\'s own UserId, because the method fails for somebody who is not on the server. Then it takes fromApp out and saves the filtered text like a reply of an admin in the game: in the list of replies, the message no longer waits for an answer, and the player is told. Do both in one UpdateAsync, so that no reply is lost or handed over twice. If filtering fails, leave fromApp where it is and try again the next time. Keep the name fromApp exactly like that, because the app looks for it.';
const DELIVER = `Let my replies from Brick Foreman reach the players who sent feedback. ${RULES} Keep the list of who waits for an answer right, too. The admin menu may show that a reply is on its way.`;
const MAKE = `Add a feedback form to the game: players pick Bug, Idea or Other, write up to 500 characters, and see the replies later. Save it in a data store called Feedback_v1, one key for each player, "User_" .. UserId, which holds a list of messages: { id = <GUID>, t = <Unix seconds>, kind = "Bug", text = <as typed, only ever shown to its writer>, shown = <the same after Roblox's filter>, open = true, replies = {} }. A reply is { t, by = <UserId of the admin>, text = <filtered> } and sets open to false. Limit how often and how much one player can send. ${RULES}`;

/** Says where the game keeps it. What the game's code suggests is filled in already. */
function Connect({ id, p, done, ask }: { id: number; p: FeedbackPage; done: () => void; ask: Ask }) {
  const [at, setAt] = useState(p.at ?? p.guess ?? { store: '', prefix: '', scope: '' }), [busy, setBusy] = useState(false), [error, setError] = useState(''), found = !!(p.at ?? p.guess);
  const look = async () => { setBusy(true); setError(''); try { await api(`/games/${id}/feedback/connect`, { at }); done(); } catch (e: any) { setError(e.message); } finally { setBusy(false); } };
  return <><form className="stack notes-form" onSubmit={(e) => { e.preventDefault(); look(); }}>
    <p>If players can send you feedback in your game, you can read and answer it here.</p>
    <p className="muted">{p.guess && !p.at ? 'Your game’s code seems to keep it here. Check it, then press the button.' : 'Your game keeps it in a data store, with one key for each player. The orchestrator can tell you the names if you ask it.'}</p>
    <div className="field"><label htmlFor="f-s">Data store</label><input id="f-s" required maxLength={50} value={at.store} onChange={(e) => setAt({ ...at, store: e.target.value })} /></div>
    <div className="field"><label htmlFor="f-k">Each player’s key starts with</label><input id="f-k" required maxLength={50} placeholder="User_" value={at.prefix} onChange={(e) => setAt({ ...at, prefix: e.target.value })} /></div>
    {error && <p className="error" role="alert">{keyed(error)}</p>}<div><button className="primary" disabled={busy}>{busy ? 'Asking Roblox…' : 'Show the feedback'}</button></div></form>
    {!found && <div className="stack"><p className="muted">No feedback form in your game yet?</p><div><button onClick={() => ask(MAKE)}>Ask the orchestrator to add one</button></div></div>}</>;
}

function One({ id, m, p, done }: { id: number; m: Message; p: FeedbackPage; done: () => Promise<unknown> }) {
  const [text, setText] = useState<string | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState(''), of = `f-${m.player}-${m.id}`, who = { player: m.player, message: m.id };
  const go = (what: string, b: object) => async () => { if (busy) return; setBusy(true); setError(''); try { await api(`/games/${id}/feedback/${what}`, { ...who, ...b }); await done(); setText(null); } catch (e: any) { setError(e.message); } finally { setBusy(false); } };
  return <li><p className="muted small">{[m.name, m.kind, m.at && day(m.at)].filter(Boolean).join(' · ')}</p><p>{m.text}</p>
    {m.replies.map((r, i) => <div key={i} className="fb-reply"><p className="muted small">{[r.mine ? 'You' : 'An admin', r.at && day(r.at)].filter(Boolean).join(' · ')}</p><p>{r.text}</p></div>)}
    {m.waiting && text === null && <div className="fb-reply"><p className="muted small">{['You', m.waiting.at && day(m.waiting.at), p.delivers ? 'The player gets it the next time they play' : 'Waits until your game can hand it over'].filter(Boolean).join(' · ')}</p><p>{m.waiting.text}</p></div>}
    {text !== null && <form className="field" onSubmit={(e) => { e.preventDefault(); if (text.trim()) go('reply', { text })(); }}><label htmlFor={of}>Reply to {m.name}</label><textarea id={of} autoFocus rows={3} maxLength={LONGEST} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="row"><button className="primary" disabled={busy || !text.trim()}>{busy ? 'Saving…' : 'Send reply'}</button><button type="button" onClick={() => { setText(null); setError(''); }}>Cancel</button></div></form>}
    {error && <p className="error" role="alert">{keyed(error)}</p>}
    {text === null && <div className="row"><button disabled={busy} onClick={() => setText(m.waiting?.text ?? '')} aria-label={`${m.waiting ? 'Change the reply to' : 'Reply to'} ${m.name}`}>{m.waiting ? 'Change' : 'Reply'}</button>{m.waiting && <button className="quiet" disabled={busy} onClick={go('reply', { text: null })}>Take it back</button>}{p.canClose && !m.waiting && <button className="quiet" disabled={busy} onClick={go('close', { done: m.open })}>{m.open ? 'Close without a reply' : 'Open again'}</button>}</div>}</li>;
}

export function FeedbackView({ s, ask, head }: { s: State; ask: Ask; /** Of the Admin page. */ head: ReactNode }) {
  const id = s.game.id, { data, error, reload } = useLoad<FeedbackPage>(() => api(`/games/${id}/feedback`), id), [moving, setMoving] = useState(false), [all, setAll] = useState(false), [busy, setBusy] = useState(false);
  useStream((k) => { if (k === 'open') reload(); });
  const again = async () => { setBusy(true); await reload(); setBusy(false); };
  if (error) return <div className="scroll notes">{head}<p className="error">{keyed(error)}</p></div>;
  if (!data) return <div className="scroll notes">{head}<p className="muted" role="status">Reading the feedback from Roblox…</p></div>;
  if (!data.at || moving) return <div className="scroll notes">{head}<Connect id={id} p={data} ask={ask} done={() => { setMoving(false); reload(); }} />{moving && <div className="row"><button onClick={() => setMoving(false)}>Cancel</button><button className="danger-quiet" onClick={async () => { await api(`/games/${id}/feedback/connect`, { at: null }); setMoving(false); reload(); }}>Stop showing it here</button></div>}</div>;
  const open = data.messages.filter((m) => m.open && !m.waiting), rest = data.messages.filter((m) => !m.open || m.waiting), shown = all ? rest : open;
  return <div className="scroll notes">{head}<div className="lib-top full"><h2>Feedback</h2><div className="row"><button disabled={busy} onClick={again}>{busy ? 'Looking…' : 'Look again'}</button><button className="quiet" onClick={() => setMoving(true)}>Change where it is</button></div></div>
    {data.problem ? <p className="error" role="alert">{keyed(data.problem)}</p> : <>
      {!data.delivers && <div className="stack"><p>Players cannot get replies from here yet. Roblox wants every text for players to go through its filter, and only your running game can do that. Until a script in your game does, replies wait in the saved data.</p><div><button onClick={() => ask(DELIVER)}>Ask the orchestrator to add it</button></div></div>}
      <div className="seg" role="group" aria-label="Which messages"><button aria-pressed={!all} onClick={() => setAll(false)}>To answer ({open.length})</button><button aria-pressed={all} onClick={() => setAll(true)}>Done ({rest.length})</button></div>
      {shown.length ? <ul className="live-cards full">{shown.map((m) => <One key={`${m.player} ${m.id}`} id={id} m={m} p={data} done={reload} />)}</ul> : <p className="muted">{!data.players ? 'The app found no feedback in your published game. If players did send some, check under "Change where it is" that the names are right.' : all ? 'Nothing is done yet.' : 'Nothing waits for an answer.'}</p>}
      {data.more && <p className="muted small">This is what {data.players} players wrote. More have sent something, which you can read in your game.</p>}</>}</div>;
}
