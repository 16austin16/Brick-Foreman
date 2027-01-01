// Pictures and videos come over the line too, and are kept while the page is open.
import { useEffect, useRef, useState } from 'react';
import type { connect } from './line.ts';
type Ask = ReturnType<typeof connect>['ask'];

const files = new Map<string, Promise<string>>();
export function load(ask: Ask, path: string) {
  let f = files.get(path); if (f) { files.delete(path); files.set(path, f); return f; } // used last goes last
  f = ask<Blob>('file', { path }).then((b) => URL.createObjectURL(new Blob([b], { type: /\.mp4$/i.test(path) ? 'video/mp4' : /\.png$/i.test(path) ? 'image/png' : /\.webp$/i.test(path) ? 'image/webp' : 'image/jpeg' }))); files.set(path, f); f.catch(() => files.delete(path));
  if (files.size > 50) { const [old, was] = files.entries().next().value!; files.delete(old); was.then((u) => setTimeout(() => URL.revokeObjectURL(u), 60_000), () => {}); } return f;
}
export function Shown({ ask, path, alt, big }: { ask: Ask; path: string; alt: string; big?: (url: string, alt: string) => void }) {
  const [url, setUrl] = useState(''), [bad, setBad] = useState(''), box = useRef<HTMLDivElement>(null), [near, setNear] = useState(false);
  useEffect(() => { const o = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { setNear(true); o.disconnect(); } }, { rootMargin: '300px' }); o.observe(box.current!); return () => o.disconnect(); }, []);
  useEffect(() => { if (!near) return; let on = true; load(ask, path).then((u) => { if (on) setUrl(u); }, (e) => { if (on) setBad(e.message); }); return () => { on = false; }; }, [near, path]);
  return <div ref={box} className="pic">{url ? big ? <button aria-label={`${alt}, make it bigger`} onClick={() => big(url, alt)}><img src={url} alt={alt} /></button> : <img src={url} alt={alt} /> : <span className="muted small">{bad || 'Loading picture'}</span>}</div>;
}
