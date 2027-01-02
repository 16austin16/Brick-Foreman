import { closeSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** How Studio writes down that the graphics card failed it. It then only shows a message and answers nothing more, until somebody clicks that away. What a game prints has another name in front, so it is never taken for this. */
const CRASH = /^[^\s,]+Z,[^[\n]*\[FLog::Error\] DeviceError encountered, shutting down Studio: ([^\r\n]*)/m;
/** When a log was begun, from its name: 0.751.0.7511608_20270102T003316Z_Studio_3D9BA_last.log */
const BEGUN = /_(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z_Studio_[^\\/]*\.log$/i;
const PART = 1 << 20;

/** Reads from `at` on, at most one part. */
function read(file: string, at: number, most: number): Buffer {
  const fd = openSync(file, 'r'); try { const b = Buffer.alloc(most); return b.subarray(0, readSync(fd, b, 0, most, at)); } finally { closeSync(fd); }
}
/** Watches the log of the Studio that opened this place file. Each call reads only what is new, and says why Studio broke down, or null. */
export function crashWatch(place: string, logs: string, born = Date.now()): () => string | null {
  let log = '', at = 0, rest = '', found: string | null = null; const key = place.toLowerCase(), others = new Set<string>();
  /** Its first lines name the place file, and every copy for an agent has a name of its own. */
  const find = () => {
    for (const f of readdirSync(logs)) {
      const m = BEGUN.exec(f); if (!m || others.has(f)) continue; const [y, mo, d, h, mi, s] = m.slice(1).map(Number), begun = Date.UTC(y, mo - 1, d, h, mi, s); if (begun < born - 5_000) { others.add(f); continue; }
      const top = read(join(logs, f), 0, 16_384).toString('utf8').toLowerCase(); if (top.includes(key)) return join(logs, f); if (top.length > 8_000) others.add(f);
    }
    return '';
  };
  return () => {
    if (found) return found;
    try {
      if (!log && !(log = find())) return null;
      for (let size = statSync(log).size; at < size;) { const b = read(log, at, Math.min(PART, size - at)); if (!b.length) break; at += b.length; const text = rest + b.toString('latin1'), m = CRASH.exec(text); if (m && text.length > m.index + m[0].length) return found = m[1].trim(); rest = text.slice(text.lastIndexOf('\n') + 1).slice(-4000); }
    } catch { /* no log, or it is being written: the next look sees it */ }
    return null;
  };
}
