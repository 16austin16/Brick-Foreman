// Everything the owner does while the game is live: controls for all servers, what players wrote, and the notes from the game's admin menu.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { keyed } from './keylink.tsx';
import { api, useLoad, useStream, type State } from './api.ts';
import type { AdminPage, Field, Press } from '../../server/admin.ts';
import { FeedbackView } from './feedback.tsx';
import { NotesView } from './notes.tsx';

type Ask = (text: string) => void;
type C = AdminPage['controls'][number];
type Values = Record<string, any>;
const TABS = [['controls', 'Controls'], ['feedback', 'Feedback'], ['notes', 'Notes']] as const, day = (t: number) => new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const FIRST = 'Set up controls on the Admin page for my game: one that sends a message to the players in all servers, and one that starts an event in all servers, if the game has events. Look first at what the game\'s own admin menu can do already, and use that code.';
const start = (c: C): Values => Object.fromEntries(c.fields.map((f) => [f.id, f.start ?? (f.kind === 'yes_no' ? false : f.kind === 'choices' ? [] : f.kind === 'slider' ? f.min : f.kind === 'color' && !f.optional ? '#FFFFFF' : '')]));
const isThere = (f: Field, all: Field[], v: Values): boolean => { const w = f.when; if (!w) return true; const on = all.find((x) => x.id === w.field)!, x = v[on.id]; return isThere(on, all, v) && (Array.isArray(x) ? x : [x]).some((y) => w.is.some((i) => String(i) === String(y))); };

function One({ f, of, v, put }: { f: Field; of: string; v: any; put: (x: unknown) => void }) {
  if (f.kind === 'heading') return <h3 className="wide">{f.label}</h3>; if (f.kind === 'note') return <p className="muted wide">{f.label}</p>;
  const need = !f.optional, cls = `field${f.half ? '' : ' wide'}`, hint = f.hint && <p id={`${of}-h`} className="muted small">{f.hint}</p>, by = f.hint ? `${of}-h` : undefined, name = `${f.label}${need ? '' : ' (optional)'}`, own = { id: of, required: need, 'aria-describedby': by };
  if (f.kind === 'yes_no') return <div className={cls}><label className="check"><input type="checkbox" checked={v === true} aria-describedby={by} onChange={(e) => put(e.target.checked)} /> {f.label}</label>{hint}</div>;
  if (f.kind === 'choices' || (f.kind === 'choice' && f.buttons)) { const many = f.kind === 'choices', on = (x: string) => many ? v.includes(x) : v === x;
    return <fieldset className={cls} aria-describedby={by}><legend>{name}</legend><div className={f.buttons ? 'seg' : 'tick-list'}>{f.options!.map((o) => f.buttons ? <button key={o.value} type="button" aria-pressed={on(o.value)} onClick={() => put(many ? on(o.value) ? v.filter((x: string) => x !== o.value) : [...v, o.value] : f.optional && on(o.value) ? '' : o.value)}>{o.label}</button>
      : <label key={o.value} className="check"><input type="checkbox" checked={on(o.value)} onChange={() => put(on(o.value) ? v.filter((x: string) => x !== o.value) : [...v, o.value])} /> {o.label}</label>)}</div>{hint}</fieldset>; }
  const box = f.kind === 'choice' ? <select {...own} value={v} onChange={(e) => put(e.target.value)}><option value="">Choose one</option>{f.options!.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
    : f.kind === 'long_text' ? <textarea {...own} rows={3} maxLength={f.max} placeholder={f.placeholder} value={v} onChange={(e) => put(e.target.value)} />
    : f.kind === 'slider' ? <div className="slide"><input {...own} type="range" min={f.min} max={f.max} step={f.step ?? 'any'} value={v} onChange={(e) => put(Number(e.target.value))} /><output htmlFor={of}>{Math.round(v * 100) / 100}</output></div>
    : f.kind === 'color' ? <div className="slide"><input {...own} type="color" value={v || '#FFFFFF'} onChange={(e) => put(e.target.value)} /><output htmlFor={of}>{v ? v.toUpperCase() : 'None'}</output>{f.optional && v && <button type="button" className="quiet" onClick={() => put('')}>None</button>}</div>
    : <input {...own} type={f.kind === 'number' ? 'number' : f.kind === 'time' ? 'datetime-local' : 'text'} step={f.kind === 'number' ? f.step ?? 'any' : undefined} min={f.kind === 'number' ? f.min : undefined} max={f.kind === 'number' ? f.max : undefined} maxLength={f.kind === 'text' ? f.max : f.kind === 'player' ? 21 : undefined} placeholder={f.placeholder ?? (f.kind === 'player' ? 'Their name on Roblox' : undefined)} value={v} onChange={(e) => put(e.target.value)} />;
  return <div className={cls}><label htmlFor={of}>{name}</label>{box}{hint}</div>;
}
/** The fields and buttons of a control, in its dialog or on the page. */
function Body({ id, c, sent, leave }: { id: number; c: C; sent: () => void; leave?: () => void }) {
  const [v, setV] = useState<Values>(() => start(c)), [busy, setBusy] = useState(false), [error, setError] = useState(''), [sure, setSure] = useState<Press | null>(null);
  const go = async (b: Press) => {
    if (busy) return; setSure(null); setBusy(true); setError(''); const values = { ...v }; for (const f of c.fields) if (f.kind === 'time' && values[f.id]) values[f.id] = Math.floor(new Date(values[f.id]).getTime() / 1000);
    try { await api(`/games/${id}/admin/use`, { control: c.id, button: b.id, values }); setV(start(c)); sent(); } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };
  return <form className="control-form" onSubmit={(e) => { e.preventDefault(); const at = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value'), b = c.buttons.find((x) => x.id === at) ?? c.buttons[0]; if (b.confirm) setSure(b); else go(b); }}>
    {c.fields.length > 0 && <fieldset className="control-fields" disabled={busy || !!sure || !c.ready}>{c.fields.filter((f) => isThere(f, c.fields, v)).map((f) => <One key={f.id} f={f} of={`c-${c.id}-${f.id}`} v={v[f.id]} put={(x) => setV((o) => ({ ...o, [f.id]: x }))} />)}</fieldset>}
    {error && <p className="error" role="alert">{keyed(error)}</p>}
    {sure ? <div className="stack" role="alertdialog" aria-label="Are you sure?"><p><strong>{sure.confirm}</strong></p><div className="row"><button type="button" autoFocus className={sure.tone === 'danger' ? 'danger' : 'primary'} onClick={() => go(sure)}>{sure.label}</button><button type="button" onClick={() => setSure(null)}>Go back</button></div></div>
      : <div className="row">{c.buttons.map((b) => <button key={b.id} value={b.id} className={b.tone === 'main' ? 'primary' : b.tone === 'danger' ? 'danger' : ''} disabled={busy || !c.ready}>{b.label}</button>)}{leave && <button type="button" onClick={leave}>Cancel</button>}{busy && <span className="muted" role="status">Sending…</span>}</div>}</form>;
}
function Dialog({ id, c, sent, close }: { id: number; c: C; sent: () => void; close: () => void }) {
  const box = useRef<HTMLDialogElement>(null); useEffect(() => { box.current?.showModal(); }, []);
  return <dialog ref={box} className="ask-box control-box" aria-labelledby="ct-h" onCancel={(e) => { e.preventDefault(); close(); }}><h2 id="ct-h">{c.name}</h2>{c.about && <p>{c.about}</p>}<Body id={id} c={c} sent={sent} leave={close} /><p className="muted small">This goes to everyone who is playing your game now.</p></dialog>;
}
function Item({ id, c, done }: { id: number; c: C; done: () => void }) {
  const [open, setOpen] = useState(false), [ok, setOk] = useState(false), sent = () => { setOpen(false); setOk(true); done(); };
  const state = <span className={ok ? 'ok' : 'muted small'} role="status">{ok ? 'Sent. Running servers get it within seconds.' : !c.ready ? 'No script in your game listens for this yet. It works once that is approved and published.' : c.used ? `Last used ${day(c.used)}` : ''}</span>;
  return <li><h3>{c.name}</h3>{c.about && <p>{c.about}</p>}{c.inline ? <><Body id={id} c={c} sent={sent} /><p>{state}</p></> : <div className="row"><button aria-label={`${c.open}: ${c.name}`} onClick={() => { setOk(false); setOpen(true); }}>{c.open}</button>{state}</div>}{open && <Dialog id={id} c={c} sent={sent} close={() => setOpen(false)} />}</li>;
}
function Controls({ s, head, ask }: { s: State; head: ReactNode; ask: Ask }) {
  const id = s.game.id, { data, error, reload } = useLoad<AdminPage>(() => api(`/games/${id}/admin`), id); useStream((k) => { if (k === 'admin' || k === 'change' || k === 'open') reload(); });
  const groups = [...new Set(data?.controls.map((c) => c.group))];
  return <div className="scroll notes">{head}{error ? <p className="error">{keyed(error)}</p> : !data ? <p className="muted" role="status">Loading…</p> : <>
    <p className="muted">What you can do here reaches all running servers of your game. The orchestrator adds the controls and can change everything in them, but only you use them.</p>
    <div className="control-groups full">{groups.map((g) => <section key={g} className="control-group">{g && <h2>{g}</h2>}<ul className="live-cards">{data.controls.filter((c) => c.group === g).map((c) => <Item key={`${c.id} ${JSON.stringify([c.fields, c.buttons, c.inline])}`} id={id} c={c} done={reload} />)}</ul></section>)}</div>
    <div><button className={data.controls.length ? '' : 'primary'} onClick={() => ask(data.controls.length ? 'Add a control to the Admin page of my game that ' : FIRST)}>{data.controls.length ? 'Ask for another one' : 'Ask the orchestrator to set them up'}</button></div></>}</div>;
}
export function AdminView({ s, tab, ask }: { s: State; tab: string | null; ask: Ask }) {
  const now = TABS.find(([t]) => t === tab)?.[0] ?? 'controls', head = <><h1>Admin</h1><nav className="seg" aria-label="Parts of this page">{TABS.map(([t, name]) => <a key={t} href={`#admin/${t}`} aria-current={now === t ? 'page' : undefined}>{name}</a>)}</nav></>;
  return now === 'feedback' ? <FeedbackView s={s} ask={ask} head={head} /> : now === 'notes' ? <NotesView s={s} head={head} /> : <Controls s={s} head={head} ask={ask} />;
}
