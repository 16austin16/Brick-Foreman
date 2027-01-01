// Pictures from the phone for the orchestrator or an agent. They are made smaller here first, and go over the line in pieces.
import { useRef, useState } from 'react';
import type { connect } from './line.ts';
type Ask = ReturnType<typeof connect>['ask'];
interface Pic { /** What the PC calls it, once it is there. */ name: string; url: string }

const MOST = 8, SIDE = 2000, PIECE = 96_000; // a multiple of three, so that the pieces fit together
/** A JPG of at most 2000 pixels, turned the right way round. What the phone cannot open is said so. */
async function smaller(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode().catch(() => { throw new Error('This phone could not open that picture.'); });
    const by = Math.min(1, SIDE / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.naturalWidth * by)); c.height = Math.max(1, Math.round(img.naturalHeight * by));
    const x = c.getContext('2d')!; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((ok, no) => c.toBlob((b) => b ? ok(b) : no(new Error('This phone could not open that picture.')), 'image/jpeg', 0.85));
  } finally { URL.revokeObjectURL(url); }
}
const b64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };
async function upload(ask: Ask, game: number, file: Blob): Promise<string> {
  const all = new Uint8Array(await file.arrayBuffer()); let key: string | undefined;
  for (let i = 0, at = 0; ; i += PIECE, at++) { const last = i + PIECE >= all.length, r = await ask<{ key: string; name: string | null }>('picture', { game, key, at, last, data: b64(all.subarray(i, i + PIECE)) }); key = r.key; if (last) return r.name!; }
}

// What is chosen stays while the page is open, just like the text beside it.
const kept = new Map<string, Pic[]>();
export function usePictures(ask: Ask, game: number, key: string) {
  const [pics, set] = useState<Pic[]>(kept.get(key) ?? []), [left, setLeft] = useState(0), [error, setError] = useState(''), input = useRef<HTMLInputElement>(null);
  const change = (f: (p: Pic[]) => Pic[]) => { const v = f(kept.get(key) ?? []); kept.set(key, v); set(v); };
  const add = async (files: File[]) => {
    setError(''); const room = MOST - (kept.get(key) ?? []).length; if (files.length > room) { setError(`Send up to ${MOST} pictures at a time.`); files = files.slice(0, room); } setLeft((n) => n + files.length);
    for (const f of files) { try { const small = await smaller(f), name = await upload(ask, game, small); change((p) => [...p, { name, url: URL.createObjectURL(small) }]); } catch (e: any) { setError(/only possible on your PC/.test(e.message) ? 'The app on your PC is an older version. Press Update now there.' : e.message); } setLeft((n) => n - 1); }
  };
  return {
    names: pics.map((p) => p.name), any: pics.length > 0, busy: left > 0,
    clear: () => { const old = kept.get(key) ?? []; change(() => []); for (const p of old) URL.revokeObjectURL(p.url); },
    button: <><input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => { const l = [...e.target.files!]; e.target.value = ''; if (l.length) void add(l); }} />
      <button type="button" className="add" aria-label="Add pictures" disabled={left > 0} onClick={() => input.current!.click()}><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><path d="M3.5 8.5a2 2 0 0 1 2-2h2l1.6-2.3h5.8l1.6 2.3h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" /><circle cx="12" cy="12.8" r="3.6" /></svg></button></>,
    shown: (pics.length > 0 || left > 0 || error) && <div className="chosen">{pics.map((p, i) => <div key={p.name}><img src={p.url} alt={`Picture ${i + 1} to send`} /><button type="button" aria-label={`Remove picture ${i + 1}`} onClick={() => change((l) => l.filter((x) => x !== p))}>✕</button></div>)}{left > 0 && <p className="muted small" role="status">Sending {left === 1 ? 'the picture' : `${left} pictures`} to your PC…</p>}{error && <p className="error small" role="alert">{error}</p>}</div>,
  };
}
