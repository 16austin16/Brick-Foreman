// Side bars the owner can drag wider or narrower and fold away. Each one keeps its width and state on this PC.
import { useState, type CSSProperties, type PointerEvent as Drag, type ReactNode } from 'react';

const BARS = {
  nav: { side: 'left', start: 210, min: 180, max: 380, name: 'menu' }, plan: { side: 'right', start: 290, min: 220, max: 620, name: 'plan' }, queue: { side: 'left', start: 240, min: 170, max: 480, name: 'list of work' },
  facts: { side: 'right', start: 290, min: 230, max: 620, name: 'summary' }, drawer: { side: 'right', start: 430, min: 320, max: 860, name: 'details' },
} as const;
interface Kept { width: number; shut: boolean }
const read = (): Record<string, Partial<Kept> | undefined> => { try { const v = JSON.parse(localStorage.getItem('bars') ?? '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
/** Put `className` and `style` on the grid around the bar, and `edge` in it as its last child. The bar itself has the class "bar". */
export function useBar(which: keyof typeof BARS, fold = true): { className: string; style: CSSProperties; edge: ReactNode; shut: boolean } {
  const { side, start, min, max, name } = BARS[which], fit = (n: number) => Math.round(Math.min(max, Math.max(min, n)));
  const [now, setNow] = useState<Kept>(() => { const v = read()[which]; return { width: typeof v?.width === 'number' && Number.isFinite(v.width) ? fit(v.width) : start, shut: fold && v?.shut === true }; }), [drags, setDrags] = useState(false);
  const set = (v: Kept, keep = true) => { setNow(v); if (keep) localStorage.setItem('bars', JSON.stringify({ ...read(), [which]: v })); };
  const at = (e: Drag<HTMLElement>) => { const r = e.currentTarget.parentElement!.parentElement!.getBoundingClientRect(); return fit(side === 'left' ? e.clientX - r.left : r.right - e.clientX); };
  const say = `${now.shut ? 'Show' : 'Hide'} the ${name}`, grow = side === 'left' ? 'ArrowRight' : 'ArrowLeft', less = side === 'left' ? 'ArrowLeft' : 'ArrowRight', points = (side === 'left') === now.shut;
  return { shut: now.shut, className: `has-${which} ${now.shut ? 'shut' : ''}`, style: { [`--${which}`]: `${now.width}px` } as CSSProperties, edge: <div className={`edge ${side}`}>
    {!now.shut && <div className={`grip ${drags ? 'on' : ''}`} role="separator" aria-orientation="vertical" aria-label={`Width of the ${name}`} aria-valuemin={min} aria-valuemax={max} aria-valuenow={now.width} tabIndex={0} title="Drag to resize. Double-click for the usual width."
      onPointerDown={(e) => { if (e.button) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); setDrags(true); }} onPointerMove={(e) => { if (drags) set({ width: at(e), shut: false }, false); }}
      onPointerUp={(e) => { if (drags) { setDrags(false); set({ width: at(e), shut: false }); } }} onPointerCancel={() => { setDrags(false); set(now); }} onDoubleClick={() => set({ width: start, shut: false })}
      onKeyDown={(e) => { const step = e.key === grow ? 16 : e.key === less ? -16 : 0; if (step) { e.preventDefault(); set({ width: fit(now.width + step), shut: false }); } }} />}
    {fold && <button className="fold-bar" aria-label={say} title={say} aria-expanded={!now.shut} onClick={() => set({ ...now, shut: !now.shut })}><svg viewBox="0 0 8 12" aria-hidden="true"><path d={points ? 'M2 2l4 4-4 4' : 'M6 2L2 6l4 4'} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg></button>}</div> };
}
const ICONS = {
  friends: 'M7.5 9.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM2 16.5c0-3 2.3-5 5.5-5s5.5 2 5.5 5M13 9.3a2.6 2.6 0 1 0-.8-5M15 11.8c1.9.6 3 2.3 3 4.7',
  chat: 'M3 4h14v9H9l-4 3.5V13H3z', agents: 'M10 9.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM4 16.5c.5-3 3-4.5 6-4.5s5.500 1.500 6 4.500', review: 'M4 3h12v14H4zM7 10l2 2 4-4.500', admin: 'M3 8v4h3l6 4V4L6 8zM15 7.500a3.500 3.500 0 0 1 0 5', roblox: 'M6 3l11 3-3 11L3 14zM9 8.500l2.500.700-.700 2.500-2.500-.700z', numbers: 'M4 17v-6M8 17V6M12 17V9M16 17V3',
  library: 'M3 3h5.500v5.500H3zM11.500 3H17v5.500h-5.500zM3 11.500h5.500V17H3zM11.500 11.500H17V17h-5.500z', trends: 'M3 15l4.500-5 3 3L17 5M12.500 5H17v4.500', usage: 'M4 15a7.500 7.500 0 1 1 12 0M10 12l3-4.500', settings: 'M3 6h6M13 6h4M3 14h3M10 14h7M11 4v4M8 12v4',
};
/** What a page is, small, for when the menu is folded away. */
export const Icon = ({ of }: { of: keyof typeof ICONS }) => <svg className="nav-icon" viewBox="0 0 20 20" aria-hidden="true"><path d={ICONS[of]} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
export const Back = ({ to, name }: { to: string; name: string }) => <a className="back" href={`#${to}`} aria-label={`Back to ${name}`}><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M7.5 2 3.5 6l4 4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>{name}</a>;
