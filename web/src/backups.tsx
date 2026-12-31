import { useEffect, useRef, useState } from 'react';
import type { Backup, Backups } from '../../server/backup.ts';
import { api, useLoad, useStream } from './api.ts';
import { useAct } from './act.tsx';

const amount = (n: number) => n >= 1e12 ? `${(n / 1e12).toFixed(1)} TB` : n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`;
const when = (t: number) => { const d = new Date(t), time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); return d.toDateString() === new Date().toDateString() ? `today at ${time}` : `${d.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })} at ${time}`; };
const upper = (s: string) => s[0].toUpperCase() + s.slice(1);
const useBackups = () => { const l = useLoad<Backups>(() => api('/backups'), 'backups'); useStream((k) => { if (k === 'backups' || k === 'open') l.reload(); }); return l; };

/** Only when there is something to say: a backup was brought back, or the daily one does not work. */
export function BackupBar() {
  const b = useBackups().data, a = useAct(), [hidden, setHidden] = useState(''); if (!b) return null; const r = b.restored;
  if (r) return <section className="signin update" role="status" aria-label="Backup"><p><strong>{r.error ? 'The backup could not be brought back.' : `The backup from ${when(r.from)} is back.`}</strong> {r.error || 'What was there before is in a backup of its own, under Settings, Backups.'}{!r.error && r.missed.length > 0 && ` ${r.missed.length} newer ${r.missed.length === 1 ? 'file was' : 'files were'} left where ${r.missed.length === 1 ? 'it is' : 'they are'}.`}</p><div className="row">{a.note}<button disabled={a.busy} onClick={() => a.act(() => api('/backups', { seen: true }))}>OK</button></div></section>;
  if (b.error && !b.running && hidden !== b.error) return <section className="signin update" role="status" aria-label="Backup"><p><strong>The daily backup did not work.</strong> {b.error}</p><div className="row"><a className="button" href="#settings/backups">Settings</a><button onClick={() => setHidden(b.error)}>Later</button></div></section>;
  const bad = b.list[0]?.damaged ?? [], drives = [...new Set(bad.map((f) => f.slice(0, 2).toUpperCase()))].join(' and '), key = `${b.list[0]?.name}`;
  if (bad.length && !b.running && hidden !== key) return <section className="signin update" role="status" aria-label="Backup"><p><strong>{bad.length === 1 ? 'A file' : `${bad.length} files`} on {drives} cannot be read any more.</strong> Everything else is in your backup. The drive may be failing, so move what is on it to another one soon.</p><div className="row"><a className="button" href="#settings/backups">Which {bad.length === 1 ? 'file' : 'files'}</a><button onClick={() => setHidden(key)}>Later</button></div></section>;
  return null;
}

function BringBack({ b, close }: { b: Backup; close: () => void }) {
  const box = useRef<HTMLDialogElement>(null), a = useAct(), [on, setOn] = useState(b.parts.map((p) => p.what)); useEffect(() => { box.current?.showModal(); }, []); const all = on.length === b.parts.length;
  return <dialog ref={box} className="ask-box need-box" aria-labelledby="bk-h" onCancel={(e) => { e.preventDefault(); close(); }}><h2 id="bk-h">Bring back the backup from {when(b.at)}?</h2>
    <p>What you choose becomes exactly what it was then. What is there now goes into a backup of its own first, so you can go back.</p>
    <div className="need-list">{b.parts.map((p) => <label key={p.what} className="check"><input type="checkbox" checked={on.includes(p.what)} onChange={(e) => setOn(e.target.checked ? [...on, p.what] : on.filter((x) => x !== p.what))} /> <span>{p.name}<br /><span className="muted small path">{p.path}</span></span></label>)}</div>
    {!all && on.length > 0 && <p className="muted small">The chats and tasks belong to the games of that day. If you bring back only a part, work can show as approved that is not in the game, or the other way round.</p>}
    <p>The app closes, stops agents that are working, and opens again when it is done. Save your place and close Studio first.</p>{a.note}
    <div className="row"><button className="primary" disabled={a.busy || !on.length} onClick={() => a.act(() => api('/backups', { restore: b.name, parts: on }))}>Bring it back</button><button autoFocus onClick={close}>Cancel</button></div></dialog>;
}

export function BackupsSection() {
  const l = useBackups(), b = l.data, a = useAct(), [open, setOpen] = useState<Backup | null>(null); if (!b) return l.error ? <p className="error">{l.error}</p> : null;
  const use = (folder: string) => a.act(() => api('/backups', { folder })), choose = () => a.act(async () => { const f = await window.desktop!.pickFolder(b.folder || b.idea?.folder || '', 'backup'); if (f) await api('/backups', { folder: f }); }), last = b.list.find((x) => x.kind === 'day'), r = b.running;
  return <><section><h2>Daily backup</h2><p className="muted">A copy of your chats, tasks, library, pictures, unfinished work and the folders of your games, once a day while the app is open. API keys and sign-ins are never in it.</p>
    {!b.on ? <div className="set-row"><div><strong>Off</strong><p className="muted">{b.idea ? <>Suggested folder: <span className="path">{b.idea.folder}</span>. {amount(b.idea.free)} are free there, and it is a different drive than your games.</> : 'Choose a folder, best on another drive than your games.'}</p></div><div className="stack">{b.idea && <button className="primary" disabled={a.busy} onClick={() => use(b.idea!.folder)}>Turn on</button>}{window.desktop && <button className={b.idea ? 'quiet' : 'primary'} disabled={a.busy} onClick={choose}>{b.idea ? 'Another folder…' : 'Choose a folder…'}</button>}</div></div>
      : <div className="set-row"><div><strong>{r ? 'Making a backup' : 'On'}</strong><p className="muted">{last ? `Last one ${when(last.at)}, to` : 'To'} <span className="path">{b.folder}</span></p>
          {r && <div className="backup-now" role="status"><p className="small">{r.doing}</p><progress max={r.total || 1} value={r.total ? Math.min(r.done, r.total) : undefined} aria-label="Backup" /></div>}
          {b.error && !r && <p className="error" role="alert">The last try did not work: {b.error}</p>}
          {b.sameDrive && <p className="muted">This is the same drive as {b.sameDrive}. It helps after a mistake, but not when the drive breaks.</p>}</div>
        <div className="stack"><button className="primary" disabled={a.busy || !!r} onClick={() => a.act(() => api('/backups', { run: true }))}>Back up now</button>{window.desktop && <button className="quiet" disabled={a.busy || !!r} onClick={choose}>Another folder…</button>}<button className="quiet" disabled={a.busy || !!r} onClick={() => use('')}>Turn off</button></div></div>}{a.note}</section>
    {b.list.length > 0 && <section><h2>Your backups</h2><p className="muted">Every one is a whole folder you can also open yourself. Files that did not change take no extra room. The app keeps two days in full, then one a day for a week and one a week for a month.</p>
      {b.list.map((x) => <div key={x.name} className="set-row"><div><strong>{upper(when(x.at))}</strong><p className="muted">{x.kind === 'before' ? 'What was there before you brought a backup back. ' : ''}{x.files.toLocaleString()} files, {amount(x.bytes)}, {amount(x.copied)} of it new.</p>{!!x.damaged?.length && <details className="small"><summary>{x.damaged.length} could not be read, because the drive has an error there</summary><ul>{x.damaged.slice(0, 50).map((m) => <li key={m} className="path">{m}</li>)}</ul>{x.damaged.length > 50 && <p className="muted">And {x.damaged.length - 50} more.</p>}</details>}{x.missed.length > 0 && <details className="small"><summary>{x.missed.length} not included</summary><p className="muted">Another program had them open, or they were not there.</p><ul>{x.missed.slice(0, 20).map((m) => <li key={m} className="path">{m}</li>)}</ul></details>}</div>
        <div className="stack"><button disabled={a.busy || !!r} aria-label={`Bring back ${when(x.at)}`} onClick={() => setOpen(x)}>Bring back…</button>{window.desktop && <button className="quiet" disabled={a.busy} aria-label={`Show the folder of ${when(x.at)}`} onClick={() => a.act(() => api('/backups', { show: x.name }))}>Show folder</button>}</div></div>)}</section>}
    {open && <BringBack b={open} close={() => setOpen(null)} />}</>;
}
