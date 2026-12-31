// Cuts recordings from Studio into one video, in a hidden window that can reach nothing but the files of this one job.
import { createReadStream, statSync, writeFileSync } from 'node:fs';
import { extname } from 'node:path';
import { Readable } from 'node:stream';
import { BrowserWindow, session } from 'electron';
import { mux } from './mp4.mjs';

const AT = 'https://trailer.invalid', TYPES = { '.mp4': 'video/mp4', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
/** Runs in the window. Every picture is looked up in its clip by time, so nothing is dropped however slow the PC is. */
async function cut(job) {
  const { width: W, height: H, fps, clips, sounds, logo } = job, FADE = 0.4, media = (i) => new Promise((ok, no) => { const v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.onloadeddata = () => ok(v); v.onerror = () => no(new Error(`Shot ${i + 1} could not be read`)); v.src = `/clip/${i}`; });
  const videos = []; for (let i = 0; i < clips.length; i++) videos.push(await media(i));
  let at = 0; const line = clips.map((c, i) => { const v = videos[i], start = Math.min(c.start, Math.max(0, v.duration - 0.2)), long = Math.min(c.seconds, v.duration - start), over = i && c.fade ? Math.min(FADE, long / 2) : 0; at -= over; const x = { ...c, v, start, long, over, from: at }; at += long; return x; }), total = Math.floor(at * fps) / fps, frames = Math.round(total * fps);
  const pic = logo && await new Promise((ok, no) => { const p = new Image(); p.onload = () => ok(p); p.onerror = () => no(new Error('The logo could not be read')); p.src = '/logo'; });
  // sound
  const rate = 48000, room = new OfflineAudioContext(2, Math.ceil(total * rate), rate), all = room.createGain(); all.connect(room.destination); all.gain.setValueAtTime(1, Math.max(0, total - 0.6)); all.gain.linearRampToValueAtTime(0, total);
  const files = new Map(); for (const s of sounds) { if (!files.has(s.file)) files.set(s.file, await room.decodeAudioData(await (await fetch(`/sound/${s.file}`)).arrayBuffer()).catch(() => { throw new Error('A sound could not be read'); })); const n = room.createBufferSource(), g = room.createGain(); n.buffer = files.get(s.file); n.loop = !!s.loop; g.gain.value = s.volume; n.connect(g).connect(all); if (s.at < total) { n.start(s.at); if (s.seconds) { const end = Math.min(total, s.at + s.seconds); g.gain.setValueAtTime(s.volume, Math.max(s.at, end - 0.15)); g.gain.linearRampToValueAtTime(0, end); n.stop(end); } } }
  const heard = await room.startRendering(), l = heard.getChannelData(0), r = heard.getChannelData(1); let top = 0; for (let i = 0; i < l.length; i++) top = Math.max(top, Math.abs(l[i]), Math.abs(r[i])); const calm = top > 0.95 ? 0.95 / top : 1;
  const track = () => { const t = { parts: [], sizes: [], keys: [], description: null, last: -1 }; t.take = (c, m) => { if (c.timestamp <= t.last) t.bad = 'The pictures came out of order'; t.last = c.timestamp; const b = new Uint8Array(c.byteLength); c.copyTo(b); if (c.type === 'key') t.keys.push(t.sizes.length); t.parts.push(b); t.sizes.push(b.length); const d = m?.decoderConfig?.description; if (d) t.description = [...new Uint8Array(d.buffer ?? d, d.byteOffset ?? 0, d.byteLength)]; }; return t; };
  const sound = track(); let wrong = null; const ae = new AudioEncoder({ output: sound.take, error: (e) => { wrong = e; } }); ae.configure({ codec: 'mp4a.40.2', sampleRate: rate, numberOfChannels: 2, bitrate: 192000 });
  for (let i = 0; i < l.length; i += 4800) { const n = Math.min(4800, l.length - i), d = new Float32Array(n * 2); for (let k = 0; k < n; k++) { d[k] = l[i + k] * calm; d[n + k] = r[i + k] * calm; } const a = new AudioData({ format: 'f32-planar', sampleRate: rate, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round(i / rate * 1e6), data: d }); ae.encode(a); a.close(); } await ae.flush(); ae.close();
  // pictures
  const c = new OffscreenCanvas(W, H), g = c.getContext('2d', { alpha: false }), sheet = new OffscreenCanvas(1200, 0), COLS = 4, ROWS = 3, sw = 1200 / COLS, sh = Math.round(sw * H / W); sheet.height = sh * ROWS; const sg = sheet.getContext('2d'); g.imageSmoothingQuality = 'high';
  const seek = (v, t) => new Promise((ok, no) => { if (Math.abs(v.currentTime - t) < 1e-4 && v.readyState > 1) return ok(); const late = setTimeout(() => no(new Error('A shot could not be read to its end')), 15000); v.onseeked = () => { clearTimeout(late); ok(); }; v.currentTime = t; });
  const cover = (p, w, h, a) => { const k = Math.max(W / w, H / h), x = w * k, y = h * k; g.globalAlpha = a; g.drawImage(p, (W - x) / 2, (H - y) / 2, x, y); g.globalAlpha = 1; };
  let settings; for (const hardwareAcceleration of ['no-preference', 'prefer-software']) { const s = { codec: 'avc1.640028', width: W, height: H, bitrate: job.bitrate, framerate: fps, latencyMode: 'quality', hardwareAcceleration, avc: { format: 'avc' } }; if ((await VideoEncoder.isConfigSupported(s)).supported) { settings = s; break; } } if (!settings) throw new Error('This PC cannot write H.264 video');
  const seen = track(), ve = new VideoEncoder({ output: seen.take, error: (e) => { wrong = e; } }); ve.configure(settings); let poster;
  for (let f = 0; f < frames; f++) {
    if (wrong) throw wrong; const t = f / fps; g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    for (const x of line) { const into = t - x.from; if (into < -1e-6 || into >= x.long) continue; await seek(x.v, Math.min(x.start + into, x.v.duration - 0.02)); cover(x.v, x.v.videoWidth, x.v.videoHeight, x.over && into < x.over ? into / x.over : 1);
      if (x.caption) { const a = Math.min(1, (into - x.over) / 0.25, (x.long - into) / 0.25); if (a > 0) { let size = 62; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; do g.font = `600 ${size}px "Segoe UI", sans-serif`; while (g.measureText(x.caption).width > W * 0.84 && --size > 24); g.globalAlpha = a; g.shadowColor = 'rgba(0,0,0,.85)'; g.shadowBlur = 18; g.shadowOffsetY = 3; g.fillStyle = '#fff'; g.fillText(x.caption, W / 2, H - 96); g.shadowColor = 'transparent'; g.shadowOffsetY = 0; g.shadowBlur = 0; g.globalAlpha = 1; } } }
    if (pic && t > total - logo.seconds) { const a = Math.min(1, (t - total + logo.seconds) / 0.4), k = Math.min(W * 0.6 / pic.naturalWidth, H * 0.5 / pic.naturalHeight), w = pic.naturalWidth * k, h = pic.naturalHeight * k; g.fillStyle = `rgba(0,0,0,${0.5 * a})`; g.fillRect(0, 0, W, H); g.globalAlpha = a; g.drawImage(pic, (W - w) / 2, (H - h) / 2, w, h); g.globalAlpha = 1; }
    const dark = Math.max(0, 1 - t / 0.25, 1 - (total - t) / 0.4); if (dark > 0) { g.fillStyle = `rgba(0,0,0,${Math.min(1, dark)})`; g.fillRect(0, 0, W, H); }
    for (let k = 0; k < COLS * ROWS; k++) if (f === Math.min(frames - 1, Math.floor((k + 0.5) * frames / (COLS * ROWS)))) { sg.drawImage(c, (k % COLS) * sw, Math.floor(k / COLS) * sh, sw, sh); if (k === 4) poster = await c.convertToBlob({ type: 'image/jpeg', quality: 0.86 }); }
    const p = new VideoFrame(c, { timestamp: Math.round(t * 1e6), duration: Math.round(1e6 / fps) }); ve.encode(p, { keyFrame: f % (fps * 2) === 0 }); p.close(); while (ve.encodeQueueSize > 6) await new Promise((ok) => setTimeout(ok, 2));
  }
  await ve.flush(); ve.close(); if (wrong || seen.bad || seen.sizes.length !== frames) throw wrong ?? new Error(seen.bad ?? 'Some pictures are missing');
  const send = async (path, body) => { const a = await fetch(path, { method: 'POST', body }); if (!a.ok) throw new Error('The video could not be handed over'); };
  await send('/out/video', new Blob(seen.parts)); await send('/out/audio', new Blob(sound.parts)); await send('/out/sheet', await sheet.convertToBlob({ type: 'image/jpeg', quality: 0.82 })); await send('/out/poster', poster ?? await c.convertToBlob({ type: 'image/jpeg', quality: 0.86 }));
  return { seconds: total, video: { sizes: seen.sizes, keys: seen.keys, description: seen.description }, audio: { sizes: sound.sizes, description: sound.description, rate, channels: 2 }, loud: top };
}

let line = Promise.resolve();
/** One at a time: it keeps the graphics card busy. Clips, sounds and logo are paths; the video goes to job.out. */
export const trailer = (job) => { const next = line.then(() => one(job)); line = next.catch(() => {}); return next; };
async function one(job) {
  const own = session.fromPartition(`trailer-${Date.now()}`), got = {}, sounds = [...new Set(job.sounds.map((s) => s.file))], known = (p) => { const m = /^\/(clip|sound)\/(\d+)$/.exec(p); return p === '/logo' ? job.logo?.file : m?.[1] === 'clip' ? job.clips[m[2]]?.file : m ? sounds[m[2]] : undefined; };
  own.protocol.handle('https', async (q) => {
    const u = new URL(q.url); if (u.origin !== AT) return new Response('', { status: 403 }); if (u.pathname === '/') return new Response('<!DOCTYPE html><meta charset="utf-8"><body></body>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    const to = /^\/out\/(video|audio|sheet|poster)$/.exec(u.pathname); if (to && q.method === 'POST') { got[to[1]] = Buffer.from(await q.arrayBuffer()); return new Response('ok'); }
    const f = known(u.pathname); if (!f) return new Response('', { status: 404 }); const size = statSync(f).size, m = /^bytes=(\d+)-(\d*)$/.exec(q.headers.get('range') ?? ''), start = m ? Number(m[1]) : 0, end = Math.min(m?.[2] ? Number(m[2]) : size - 1, size - 1);
    return new Response(Readable.toWeb(createReadStream(f, { start, end })), { status: m ? 206 : 200, headers: { 'Content-Type': TYPES[extname(f).toLowerCase()] ?? 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Content-Length': String(end - start + 1), ...(m ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}) } });
  });
  own.webRequest.onBeforeRequest((r, cb) => cb({ cancel: !r.url.startsWith(`${AT}/`) && !r.url.startsWith('blob:') }));
  const win = new BrowserWindow({ show: false, width: 640, height: 360, webPreferences: { session: own, backgroundThrottling: false, sandbox: true, contextIsolation: true, nodeIntegration: false } }); win.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); win.webContents.setAudioMuted(true); let clock;
  const late = new Promise((_, no) => { clock = setTimeout(() => no(new Error('Joining the shots took too long. Use fewer or shorter ones.')), job.patience ?? 540_000); }), gone = new Promise((_, no) => win.webContents.once('render-process-gone', () => no(new Error('Joining the shots stopped in the middle. Try once more.'))));
  try {
    await win.loadURL(`${AT}/`); const plan = { width: job.width, height: job.height, fps: job.fps, bitrate: job.bitrate, logo: job.logo && { seconds: job.logo.seconds }, clips: job.clips.map(({ start, seconds, fade, caption }) => ({ start, seconds, fade, caption })), sounds: job.sounds.map((s) => ({ ...s, file: sounds.indexOf(s.file) })) };
    const r = await Promise.race([late, gone, win.webContents.executeJavaScript(`(${cut})(${JSON.stringify(plan)}).then((v) => ({ v }), (e) => ({ e: String(e?.message ?? e) }))`)]); if (r.e) throw new Error(r.e);
    const file = mux({ width: job.width, height: job.height, fps: job.fps, video: { ...r.v.video, data: got.video, description: Buffer.from(r.v.video.description) }, audio: { ...r.v.audio, data: got.audio, description: Buffer.from(r.v.audio.description) } }); writeFileSync(job.out, file);
    return { seconds: r.v.seconds, bytes: file.length, loud: r.v.loud, sheet: got.sheet.toString('base64'), poster: got.poster.toString('base64') };
  } finally { clearTimeout(clock); if (!win.isDestroyed()) win.destroy(); }
}
