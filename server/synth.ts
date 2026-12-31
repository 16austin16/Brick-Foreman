// Turns the layers of a sound into samples, measures them, and draws them. Nothing here is by chance: the same recipe always gives the same sound.
import { crc32, deflateSync } from 'node:zlib';
import type { Curve, Filter, Heard, Layer, Recipe } from './sounds.ts';

export const RATE = 44_100;
const TAU = Math.PI * 2, HISS = ['noise', 'pink', 'brown'];
const chance = (seed: number) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
/** The value of a curve, asked for later and later times. Pitches move by the ear's measure, so an octave always takes the same time. */
function follow(c: Curve, octaves: boolean, loop = 0) {
  if (typeof c === 'number') return () => c; let i = 0;
  return (t: number) => { if (loop && t >= loop) t %= loop; if (t < c[i][0]) i = 0; while (i < c.length - 1 && t > c[i + 1][0]) i++; const a = c[i], b = c[i + 1]; if (!b || t <= a[0]) return a[1]; const x = (t - a[0]) / (b[0] - a[0]); return octaves ? a[1] * (b[1] / a[1]) ** x : a[1] + (b[1] - a[1]) * x; };
}
/** Takes the edge off a jump, which would otherwise add pitches that are not there. */
const soft = (p: number, d: number) => { if (p < d) { const x = p / d; return x + x - x * x - 1; } if (p > 1 - d) { const x = (p - 1) / d; return x * x + x + x + 1; } return 0; };
function filtered(x: Float64Array, f: Filter, loop: number) {
  const at = follow(f.pitch, true, loop), k = 1 / f.q; let s1 = 0, s2 = 0, a1 = 0, a2 = 0, a3 = 0;
  for (let i = 0; i < x.length; i++) {
    if (i % 16 === 0) { const g = Math.tan(Math.PI * Math.min(at(i / RATE), RATE * 0.47) / RATE); a1 = 1 / (1 + g * (g + k)); a2 = g * a1; a3 = g * a2; }
    const v3 = x[i] - s2, v1 = a1 * s1 + a2 * v3, v2 = s2 + a2 * s1 + a3 * v3; s1 = 2 * v1 - s1; s2 = 2 * v2 - s2; x[i] = f.kind === 'low' ? v2 : f.kind === 'band' ? k * v1 : x[i] - k * v1 - v2;
  }
}
/** One layer, played once. loop: seconds of the loop it fills, so that everything in it comes round exactly. */
function play(l: Layer, seconds: number, loop: number, seed: number, higher = 1): Float64Array {
  const n = Math.max(1, Math.round(seconds * RATE)), x = new Float64Array(n), rnd = chance(seed), dt = 1 / RATE, round = (f: number) => loop ? Math.max(1, Math.round(f * loop)) / loop : f;
  const pitch = follow(l.pitch, true, loop), vib = l.vibrato && { rate: round(l.vibrato.rate), depth: l.vibrato.depth / 12 }, tre = l.tremolo && { rate: round(l.tremolo.rate), depth: l.tremolo.depth };
  // Turns per second of the wave. In a loop it is changed a hair, so that a whole number of turns fits and the end meets the beginning.
  let up = l.wave === 'engine' ? higher / 120 : higher; const turns = (t: number) => pitch(t) * up * (vib ? 2 ** (vib.depth * Math.sin(TAU * vib.rate * t)) : 1); let whole = 0;
  if (loop && !HISS.includes(l.wave)) { const L = Math.round(loop * RATE); let sum = 0; for (let i = 0; i < L; i++) sum += turns(i * dt) * dt; whole = Math.max(1, Math.round(sum)); up *= whole / sum; }
  if (HISS.includes(l.wave)) {
    let b0 = 0, b1 = 0, b2 = 0, br = 0; for (let i = 0; i < n; i++) { const w = rnd() * 2 - 1; if (l.wave === 'noise') x[i] = w; else if (l.wave === 'pink') { b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913; x[i] = (b0 + b1 + b2 + w * 0.1848) * 0.25; } else { br = (br + 0.02 * w) / 1.02; x[i] = br * 3.5; } }
  } else if (l.wave === 'engine') {
    // Each cylinder fires once in two turns. What makes an engine sound like one is that they are not all the same.
    const c = l.cylinders, strong = Array.from({ length: c }, () => 1 - l.uneven * rnd()), late = Array.from({ length: c }, () => (rnd() - 0.5) * l.uneven * 0.35); let cycle = 0, last = 0, out = 0;
    for (let i = 0; i < n; i++) {
      const r = turns(i * dt), fires = r * c, tau = Math.min(0.0008, 0.2 / fires), pos = cycle * c, now = Math.floor(pos); let v = 0;
      for (let j = -1; j < 5; j++) { const k = (((now - j) % c) + c) % c, t = (pos - (now - j) - late[k]) / fires / tau; if (t > 0 && t < 14) v += strong[k] * t * Math.exp(1 - t) * (1 + l.rough * (rnd() * 2 - 1)); }
      out = v - last + 0.98 * out; last = v; x[i] = out; cycle += r * dt; // without the steady part, which only pushes the speaker out
    }
  } else {
    let p = 0, m = 0; const fm = l.fm, ratio = fm ? whole ? Math.max(1, Math.round(whole * fm.ratio)) / whole : fm.ratio : 0, tones = l.harmonics.length ? l.harmonics : [1], all = Math.max(1, tones.reduce((a, b) => a + b, 0));
    for (let i = 0; i < n; i++) {
      const t = i * dt, f = turns(t), d = Math.min(0.49, f * dt); let v = 0;
      if (l.wave === 'sine') { const bend = fm ? fm.depth * (fm.decay ? Math.exp(-6.9 * t / fm.decay) : 1) * Math.sin(TAU * m) : 0; for (let h = 0; h < tones.length; h++) if (tones[h] && f * (h + 1) < RATE * 0.47) v += tones[h] * Math.sin(TAU * p * (h + 1) + bend); v /= all; if (fm) m = (m + f * ratio * dt) % 1; p += f * dt; if (p > 1e6) p -= 1e6; } // whole turns only, so overtones stay in step
      else { if (l.wave === 'saw') v = 2 * p - 1 - soft(p, d); else if (l.wave === 'square') v = (p < 0.5 ? 1 : -1) + soft(p, d) - soft((p + 0.5) % 1, d); else v = 1 - 4 * Math.abs(((p + 0.25) % 1) - 0.5); p = (p + d) % 1; }
      x[i] = v;
    }
  }
  for (const f of l.filter) filtered(x, f, loop);
  const loud = follow(l.volume, false, loop), a = loop ? 0 : Math.max(1, l.attack * RATE), z = loop ? 0 : Math.max(1, l.release * RATE);
  for (let i = 0; i < n; i++) { const t = i * dt; let g = loud(t); if (l.decay) g *= Math.exp(-6.9 * t / l.decay); if (tre) g *= 1 - tre.depth * (0.5 + 0.5 * Math.sin(TAU * tre.rate * t)); if (i < a) g *= i / a; if (n - 1 - i < z) g *= (n - 1 - i) / z; x[i] = (l.drive ? Math.tanh(x[i] * (1 + l.drive)) / Math.tanh(1 + l.drive) : x[i]) * g; }
  return x;
}
function echoed(x: Float64Array, { time, again, mix }: NonNullable<Layer['echo']>) {
  const d = Math.max(1, Math.round(time * RATE)), times = again > 0.01 ? Math.min(40, Math.ceil(Math.log(0.002) / Math.log(again))) : 1, out = new Float64Array(x.length + d * Math.min(times, Math.ceil(5 / time))); out.set(x); const line = new Float64Array(out.length);
  for (let i = d; i < out.length; i++) { line[i] = (x[i - d] ?? 0) + again * line[i - d]; out[i] += mix * line[i]; } return out;
}
/** A room around it: many short echoes that run into each other. */
function roomed(x: Float64Array, size: number, mix: number) {
  const s = 0.5 + size, back = 0.7 + size * 0.22, out = new Float64Array(x.length);
  for (const ms of [29.7, 37.1, 41.1, 43.7]) { const d = Math.round(ms * s * RATE / 1000), b = new Float64Array(d); let dull = 0; for (let i = 0, j = 0; i < x.length; i++, j = (j + 1) % d) { const y = b[j]; dull = y * 0.7 + dull * 0.3; b[j] = x[i] + dull * back; out[i] += y * 0.3; } }
  for (const ms of [5, 1.7]) { const d = Math.round(ms * RATE / 1000), b = new Float64Array(d); for (let i = 0, j = 0; i < out.length; i++, j = (j + 1) % d) { const y = b[j], v = out[i] + 0.6 * y; b[j] = v; out[i] = y - 0.6 * v; } }
  for (let i = 0; i < x.length; i++) out[i] = x[i] * (1 - mix * 0.5) + out[i] * mix; return out;
}
export function render({ loop, seconds, take }: Recipe): Float32Array {
  const L = Math.round(seconds * RATE), parts: { at: number; x: Float64Array }[] = []; let mix: Float64Array;
  take.layers.forEach((l, i) => {
    if (l.length === null) { // fills the loop: a little more than needed is made, and the rest fades into the beginning
      const F = Math.min(Math.round(L / 4), Math.round(RATE / 4)), x = play(l, (L + F) / RATE, seconds, 1000 * i + 7), out = x.slice(0, L), hiss = HISS.includes(l.wave);
      for (let k = 0; k < F; k++) { const t = k / F; out[k] = hiss ? x[k] * Math.sqrt(t) + x[L + k] * Math.sqrt(1 - t) : x[k] * t + x[L + k] * (1 - t); } parts.push({ at: 0, x: out }); return;
    }
    const e = l.every ?? { seconds: 0, times: 1, fade: 1, pitch: 1 };
    for (let k = 0; k < e.times; k++) { let x = play(l, l.length, 0, 1000 * i + 7 + k, e.pitch ** k); const g = e.fade ** k; if (g !== 1) for (let j = 0; j < x.length; j++) x[j] *= g; if (l.echo) x = echoed(x, l.echo); parts.push({ at: Math.round((l.at + e.seconds * k) * RATE), x }); }
  });
  if (loop) {
    mix = new Float64Array(L); for (const { at, x } of parts) for (let i = 0; i < x.length; i++) mix[(at + i) % L] += x[i];
    if (take.room) { const turns = Math.max(3, Math.ceil(2 * RATE / L) + 1), long = new Float64Array(L * turns); for (let i = 0; i < turns; i++) long.set(mix, i * L); mix = roomed(long, take.room.size, take.room.mix).slice(L * (turns - 1)); } // by then the room is filled, so end and beginning fit
  } else {
    const n = Math.max(...parts.map((p) => p.at + p.x.length)), tail = take.room ? Math.round((0.6 + 2.4 * take.room.size) * RATE) : 0; mix = new Float64Array(n + tail); for (const { at, x } of parts) for (let i = 0; i < x.length; i++) mix[at + i] += x[i]; if (take.room) mix = roomed(mix, take.room.size, take.room.mix);
  }
  let top = 0; for (const v of mix) top = Math.max(top, Math.abs(v)); if (!(top > 1e-6) || !Number.isFinite(top)) throw new Error('This version is silent: look at its volumes, filters and pitches');
  let end = mix.length; if (!loop) { while (end > 1 && Math.abs(mix[end - 1]) < top * 0.001) end--; end = Math.min(mix.length, end + 441); }
  const out = new Float32Array(end), g = 0.9 * take.volume / top; for (let i = 0; i < end; i++) out[i] = mix[i] * g * (loop ? 1 : Math.min(1, (end - 1 - i) / 220)); return out;
}
export function wav(x: Float32Array): Buffer {
  const b = Buffer.alloc(44 + x.length * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(x.length * 2, 40);
  for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x[i])) * 32767), 44 + i * 2); return b;
}
export function unwav(b: Buffer): Float32Array { const x = new Float32Array((b.length - 44) >> 1); for (let i = 0; i < x.length; i++) x[i] = b.readInt16LE(44 + i * 2) / 32767; return x; }

const N = 2048, WINDOW = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(TAU * i / N));
/** How strong each pitch is around one moment. */
function pitches(x: Float32Array, at: number): Float64Array {
  const re = new Float64Array(N), im = new Float64Array(N); for (let i = 0; i < N; i++) re[i] = (x[at + i] ?? 0) * WINDOW[i];
  for (let i = 1, j = 0; i < N; i++) { let b = N >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) [re[i], re[j]] = [re[j], re[i]]; }
  for (let s = 2; s <= N; s <<= 1) { const a = -TAU / s, wr = Math.cos(a), wi = Math.sin(a), h = s >> 1; for (let i = 0; i < N; i += s) { let cr = 1, ci = 0; for (let k = i; k < i + h; k++) { const tr = re[k + h] * cr - im[k + h] * ci, ti = re[k + h] * ci + im[k + h] * cr; re[k + h] = re[k] - tr; im[k + h] = im[k] - ti; re[k] += tr; im[k] += ti; [cr, ci] = [cr * wr - ci * wi, cr * wi + ci * wr]; } } }
  const out = new Float64Array(N / 2); for (let i = 0; i < N / 2; i++) out[i] = Math.hypot(re[i], im[i]); return out;
}
export function measure(x: Float32Array, loop: boolean): Heard {
  const step = Math.round(RATE / 100), frames: number[] = []; for (let i = 0; i < x.length; i += step) { let s = 0, n = 0; for (let j = i; j < Math.min(x.length, i + step); j++, n++) s += x[j] ** 2; frames.push(Math.sqrt(s / Math.max(1, n))); }
  const top = Math.max(...frames), heard = frames.filter((f) => f > top * 0.02), loud = 20 * Math.log10(Math.sqrt(heard.reduce((a, f) => a + f * f, 0) / heard.length)), starts: number[] = [];
  frames.forEach((f, i) => { const before = Math.max(1e-5, ...frames.slice(Math.max(0, i - 3), i)); if (f > top * 0.05 && f > before * 1.7 && (i > 0 || !loop) && (!starts.length || i / 100 - starts.at(-1)! > 0.03)) starts.push(i / 100); });
  const power = new Float64Array(N / 2), hop = Math.max(N / 2, Math.floor(x.length / 400)); for (let i = 0; i === 0 || i < x.length - N / 2; i += hop) pitches(x, i).forEach((v, k) => { power[k] += v * v; });
  let all = 0, weighed = 0, low = 0, high = 0, best = 1; for (let k = 1; k < N / 2; k++) { const f = k * RATE / N; all += power[k]; weighed += power[k] * f; if (f < 200) low += power[k]; if (f > 4000) high += power[k]; if (power[k] > power[best]) best = k; }
  const [a, b, c] = [power[best - 1], power[best], power[best + 1] ?? 0].map(Math.sqrt), off = (a - c) / (2 * (a - 2 * b + c)) || 0, B = 72, bars = Array.from({ length: B }, (_, i) => { let m = 0; for (let j = Math.floor(i * x.length / B); j < Math.max(Math.floor((i + 1) * x.length / B), Math.floor(i * x.length / B) + 1); j++) m = Math.max(m, Math.abs(x[j] ?? 0)); return m; }), most = Math.max(...bars);
  let peak = 0, at = 0; for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) > peak) { peak = Math.abs(x[i]); at = i; }
  return { seconds: x.length / RATE, bars: bars.map((v) => Math.round(v / most * 100) / 100), loud: Math.round(loud * 10) / 10, bright: Math.round(weighed / all), pitch: Math.round((best + off) * RATE / N), low: Math.round(low / all * 100) / 100, high: Math.round(high / all * 100) / 100, starts, loudest: at / RATE };
}

/** For each sound its shape, and below that its pitches from 50 Hz at the bottom to 16 kHz at the top. Upright lines are times, the three level ones 200 Hz, 1 kHz and 5 kHz. */
export function picture(list: Float32Array[]): Buffer {
  const W = 900, A = 64, S = 128, GAP = 10, H = list.length * (A + S + GAP) - GAP, px = Buffer.alloc(H * (W * 3 + 1)), dot = (x: number, y: number, r: number, g: number, b: number) => { const i = y * (W * 3 + 1) + 1 + x * 3; px[i] = r; px[i + 1] = g; px[i + 2] = b; }; px.fill(60); for (let y = 0; y < H; y++) px[y * (W * 3 + 1)] = 0;
  list.forEach((x, n) => {
    const y0 = n * (A + S + GAP), span = x.length / W, every = tick(x.length / RATE), rows = Array.from({ length: S }, (_, y) => 50 * 320 ** ((S - 1 - y) / (S - 1)) * N / RATE); let top = 1e-9; const cols: Float64Array[] = [];
    for (let c = 0; c < W; c += 2) { const p = pitches(x, Math.round(c * span - N / 2)); cols.push(p); for (const v of p) top = Math.max(top, v); }
    for (let c = 0; c < W; c++) {
      let hi = 0; for (let j = Math.floor(c * span); j < Math.max((c + 1) * span, Math.floor(c * span) + 1); j++) hi = Math.max(hi, Math.abs(x[j] ?? 0)); const line = Math.floor(c * span / RATE / every) !== Math.floor((c - 1) * span / RATE / every) && c > 0;
      for (let y = 0; y < A; y++) Math.abs(y - A / 2) <= hi * A / 2 ? dot(c, y0 + y, 90, 180, 250) : line ? dot(c, y0 + y, 90, 94, 102) : dot(c, y0 + y, 24, 26, 30);
      const p = cols[c >> 1]; for (let y = 0; y < S; y++) { const k = rows[y], i = Math.floor(k), v = Math.max(p[i], p[i] + (p[i + 1] - p[i]) * (k - i), y ? Math.max(...p.slice(i, Math.max(i + 1, Math.floor(rows[y - 1])))) : 0), h = Math.max(0, Math.min(1, 1 + 20 * Math.log10(v / top + 1e-9) / 70)); line && h < 0.35 ? dot(c, y0 + A + y, 80, 84, 92) : dot(c, y0 + A + y, 255 * Math.min(1, h * 1.7), 255 * Math.max(0, h * 1.6 - 0.6), 90 * Math.sin(h * Math.PI) + 60 * h * h); }
    }
    for (const f of [200, 1000, 5000]) { const y = Math.round((S - 1) * (1 - Math.log(f / 50) / Math.log(320))); for (let c = 0; c < W; c += 6) dot(c, y0 + A + y, 150, 154, 162); }
  });
  const part = (kind: string, d: Buffer) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(kind, 4); d.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + d.length)), 8 + d.length); return b; }, head = Buffer.alloc(13); head.writeUInt32BE(W, 0); head.writeUInt32BE(H, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', deflateSync(px)), part('IEND', Buffer.alloc(0))]);
}
/** Seconds between two upright lines in the picture. */
export const tick = (seconds: number) => [0.05, 0.1, 0.25, 0.5, 1, 2, 5].find((t) => seconds / t <= 12) ?? 5;
