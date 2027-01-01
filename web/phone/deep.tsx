// The closer look in a review: a model to turn, sounds to listen to, and what changed in the code. Each is loaded only when it is asked for.
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { PhoneReview } from '../../server/phoneapp.ts';
import type { HeardSound } from '../../server/sounds.ts';
import { Diff } from '../src/diff.tsx';
import { SoundList } from '../src/sound.tsx';
import type { connect } from './line.ts';
import { raw } from './pic.tsx';
type Ask = ReturnType<typeof connect>['ask'];
const Viewer = lazy(() => import('../src/Viewer.tsx')), mb = (n: number) => `${n < 1e5 ? 0.1 : (n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`;

/** Fills the screen, because a finger on the model turns it and no longer scrolls the page. */
function Turn({ ask, m, close }: { ask: Ask; m: PhoneReview['models'][number]; close: () => void }) {
  const [data, setData] = useState<ArrayBuffer>(), [here, setHere] = useState(0), [error, setError] = useState(''), box = useRef<HTMLDialogElement>(null), [again, setAgain] = useState(0);
  useEffect(() => { const d = box.current!; d.showModal(); return () => d.close(); }, []);
  useEffect(() => { let on = true; setError(''); setHere(0); raw(ask, m.path, (n) => { if (on) setHere(n); }).then((b) => b.arrayBuffer()).then((b) => { if (on) setData(b); }, (e) => { if (on) setError(e.message); }); return () => { on = false; }; }, [m.path, again]);
  const done = Math.min(99, Math.round(here / m.size * 100));
  return <dialog ref={box} className="turn" aria-label={`${m.name} in 3D`} onCancel={(e) => { e.preventDefault(); close(); }}><header><strong>{m.name}</strong><button onClick={close}>Close</button></header>
    {data ? <Suspense fallback={<p className="wait">Loading</p>}><Viewer data={data} /></Suspense> : <div className="wait">{error ? <><p className="error" role="alert">{error}</p><button onClick={() => setAgain(again + 1)}>Try again</button></> : <><p>Loading the model, {done}% of {mb(m.size)}</p><div className="meter"><i style={{ width: `${done}%` }} /></div></>}</div>}
    <p className="muted small">Drag to turn it. Use two fingers to zoom and move.</p></dialog>;
}
export function Models({ ask, list }: { ask: Ask; list: PhoneReview['models'] }) {
  const [on, setOn] = useState<PhoneReview['models'][number] | null>(null); if (!list.length) return null;
  return <div className="models">{list.map((m) => <button key={m.path} disabled={m.big} onClick={() => setOn(m)}><strong>{list.length > 1 ? m.name : 'Turn it in 3D'}</strong><small>{m.big ? 'Too big for the phone, ' : list.length > 1 ? 'Turn it in 3D, ' : ''}{mb(m.size)}</small></button>)}{on && <Turn ask={ask} m={on} close={() => setOn(null)} />}</div>;
}
export function Heard({ ask, review, picks, pick }: { ask: Ask; review: number; picks: Record<string, number>; pick?: (name: string, version: number) => void }) {
  const [list, setList] = useState<HeardSound[]>(), [error, setError] = useState(''), [again, setAgain] = useState(0);
  useEffect(() => { let on = true; setError(''); ask<HeardSound[]>('sounds', { review }).then((l) => { if (on) setList(l); }, (e) => { if (on) setError(e.message); }); return () => { on = false; }; }, [review, again, !pick]);
  useEffect(() => { const s = (navigator as { audioSession?: { type: string } }).audioSession; if (!s) return; const was = s.type; s.type = 'playback'; return () => { s.type = was; }; }, []); // on an iPhone they can be heard with the silent switch on
  if (error && !list) return <div><p className="error" role="alert">{error}</p><button onClick={() => setAgain(again + 1)}>Try again</button></div>; if (!list) return <p className="muted">Getting the sounds ready</p>;
  return <SoundList id={review} list={list} picks={picks} pick={pick} get={(key) => raw(ask, `/sounds/${key}.wav`).then((b) => b.arrayBuffer())} />;
}
function Code({ ask, review, path }: { ask: Ask; review: number; path: string }) {
  const [v, set] = useState<{ text: string; more: boolean }>(), [error, setError] = useState(''), [again, setAgain] = useState(0);
  useEffect(() => { let on = true; setError(''); ask('code', { review, path }).then((x) => { if (on) set(x); }, (e) => { if (on) setError(e.message); }); return () => { on = false; }; }, [review, path, again]);
  return error ? <div><p className="error" role="alert">{error}</p><button onClick={() => setAgain(again + 1)}>Try again</button></div> : v ? <><Diff text={v.text} />{v.more && <p className="muted small">The rest of this file is on your PC.</p>}</> : <p className="muted small">Loading</p>;
}
const WHAT: Record<string, string> = { A: 'New', D: 'Removed', M: 'Changed' };
export function Files({ ask, review, files }: { ask: Ask; review: number; files: PhoneReview['files'] }) {
  const [open, setOpen] = useState<string[]>([]), code = files.filter((f) => f.code), rest = files.filter((f) => !f.code);
  return <>{code.length > 0 && <><h2>Code changes</h2><div className="files">{code.map((f) => <details key={f.path} onToggle={(e) => { if (e.currentTarget.open) setOpen((o) => o.includes(f.path) ? o : [...o, f.path]); }}><summary><small>{WHAT[f.status] ?? 'Changed'}</small><code>{f.path}</code></summary>{open.includes(f.path) && <Code ask={ask} review={review} path={f.path} />}</details>)}</div></>}
    {rest.length > 0 && <details><summary>{code.length ? 'Other changed files' : 'Changed files'} ({rest.length})</summary><ul>{rest.map((f) => <li key={f.path}><code>{f.path}</code></li>)}</ul></details>}</>;
}
