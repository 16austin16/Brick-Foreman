import { useCallback, useEffect, useRef, useState } from 'react';

/** Coming down to this many pixels from the end counts as being there. */
const NEAR = 60;
const left = (x: HTMLElement) => x.scrollHeight - x.scrollTop - x.clientHeight;
/** Keeps a chat at its newest message, also when a picture loads late or a text grows. Scrolling up stops that, and going back down starts it again. */
export function useFollow() {
  const box = useRef<HTMLDivElement>(null), on = useRef(true), was = useRef(0), [away, setAway] = useState(false);
  const look = useCallback(() => {
    const x = box.current; if (!x) return; if (left(x) < 2) on.current = true;
    if (on.current) x.scrollTop = x.scrollHeight; was.current = x.scrollTop; setAway(!on.current);
  }, []);
  const toEnd = useCallback(() => { on.current = true; look(); }, [look]);
  useEffect(() => {
    const x = box.current!, sizes = new ResizeObserver(look), watch = () => { sizes.disconnect(); sizes.observe(x); for (const c of x.children) sizes.observe(c); look(); }, list = new MutationObserver(watch);
    watch(); list.observe(x, { childList: true }); return () => { list.disconnect(); sizes.disconnect(); };
  }, [look]);
  return { toEnd, log: { ref: box,
    // Only going up is the reader's own doing. Content that grows leaves the place as it is, and is not a reason to stop.
    onScroll: () => { const x = box.current!, by = x.scrollTop - was.current; if (left(x) < 2 || (by > 0 && left(x) < NEAR)) on.current = true; else if (by < 0) on.current = false; was.current = x.scrollTop; setAway(!on.current); },
    // Somebody who opens a fold wants to read it, not to be taken away from it.
    onClickCapture: (e: { target: EventTarget }) => { if ((e.target as Element).closest('summary')) on.current = false; } },
  newest: away && <div className="to-newest"><button type="button" onClick={toEnd}>Go to the newest</button></div> };
}
