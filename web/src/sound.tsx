// Sounds that agents made from code: a play button with the shape of the sound, and the choice between versions in Review.
import { useEffect, useRef, useState } from 'react';
import type { HeardSound } from '../../server/sounds.ts';
import { api, pic, useLoad } from './api.ts';

/** One at a time. Played through Web Audio, because a normal player leaves a gap each time a loop starts over. */
let out: AudioContext | null = null, stopNow: (() => void) | null = null;
async function start(get: () => Promise<ArrayBuffer>, loop: boolean, ended: () => void): Promise<() => void> {
  stopNow?.(); const c = out ??= new AudioContext({ sampleRate: 44_100 }); void c.resume(); let over = false, from: AudioBufferSourceNode | null = null;
  const stop = () => { if (over) return; over = true; if (stopNow === stop) stopNow = null; try { from?.stop(); } catch { /* had not started */ } ended(); }; stopNow = stop;
  try {
    const data = await c.decodeAudioData(await get()); await c.resume(); if (over) return stop;
    from = c.createBufferSource(); from.buffer = data; from.loop = loop; from.connect(c.destination); from.onended = stop; from.start(); return stop;
  } catch (e) { stop(); throw e; }
}
const here: Get = async (key) => { const r = await fetch(pic(`/sounds/${key}.wav`)); if (!r.ok) throw new Error('This sound could not be loaded. Open the page again.'); return r.arrayBuffer(); };
/** Where a sound comes from. The phone gets it over its own line. */
type Get = (key: string) => Promise<ArrayBuffer>;
export function Play({ of, name, loop, get = here }: { get?: Get; of: { key: string; seconds: number; bars: number[] }; name: string; loop: boolean }) {
  const [on, setOn] = useState(false), [error, setError] = useState(''), end = useRef<(() => void) | null>(null); useEffect(() => () => end.current?.(), [of.key]);
  const go = async () => { if (on) { end.current?.(); return; } setError(''); setOn(true); try { end.current = await start(() => get(of.key), loop, () => setOn(false)); } catch (e: any) { setError(e.message); } };
  const shape = <>{of.bars.map((v, i) => <rect key={i} x={i * 3} y={12 - Math.max(0.5, v * 11.5)} width={2} height={Math.max(1, v * 23)} />)}</>;
  return <span className="play"><button aria-label={on ? `Stop ${name}` : `Play ${name}`} aria-pressed={on} onClick={go}><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">{on ? <rect x="3" y="3" width="10" height="10" rx="1" /> : <path d="M4 2.5v11l9-5.5z" />}</svg></button>
    <svg className="shape" viewBox={`0 0 ${of.bars.length * 3} 24`} preserveAspectRatio="none" aria-hidden="true">{shape}{on && <g className="gone" style={{ animationDuration: `${of.seconds}s`, animationIterationCount: loop ? 'infinite' : 1 }}>{shape}</g>}</svg>{error && <small className="error">{error}</small>}</span>;
}
/** In Review. pick is missing when there is nothing to decide any more. */
export function Sounds({ review, picks, pick }: { review: number; picks: Record<string, number>; pick?: (name: string, version: number) => void }) {
  const l = useLoad<HeardSound[]>(() => api(`/reviews/${review}/sounds`), `sounds ${review}`); if (l.error) return <p className="error">{l.error}</p>; if (!l.data) return <p className="muted">Getting the sounds ready…</p>;
  return <SoundList id={review} list={l.data} picks={picks} pick={pick} />;
}
export function SoundList({ id, list, picks, pick, get }: { id: number; list: HeardSound[]; picks: Record<string, number>; pick?: (name: string, version: number) => void; get?: Get }) {
  return <section className="sounds" aria-label="Sounds"><h3>{pick && list.some((s) => s.takes.length > 1) ? 'Listen and pick' : 'Listen'}</h3>{list.map((s) => { const at = s.picked ?? picks[s.name] ?? 1, choose = !!pick && s.takes.length > 1; return <fieldset key={s.name}><legend>{s.name.replace(/_/g, ' ').replace(/([a-z\d])([A-Z])/g, '$1 $2')}</legend><p className="muted small">{s.about}</p>
    <ol>{s.takes.map((t, i) => { const chosen = at === i + 1 && (!!pick || s.picked !== null); return <li key={t.key + i} className={chosen && s.takes.length > 1 ? 'on' : ''}><Play of={t} name={`${s.name}, ${t.about}`} loop={s.loop} get={get} />{choose ? <label><input type="radio" name={`${id} ${s.name}`} checked={chosen} onChange={() => pick(s.name, i + 1)} /><span>{t.about}<small className="muted">{t.says}</small></span></label> : <span>{t.about}<small className="muted">{t.says}{chosen && s.takes.length > 1 && s.picked !== null ? ', picked' : ''}</small></span>}</li>; })}</ol></fieldset>; })}
    {pick && <p className="muted small">{list.some((s) => s.takes.length > 1) ? 'Approve takes the ones you picked. ' : ''}Agents cannot hear, so your ears decide. To change one, say what is wrong with it, such as "deeper" or "shorter".</p>}</section>;
}
