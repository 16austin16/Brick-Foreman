// Turns a drawing (SVG) into a PNG, or a JPG when it is made of photos, in a hidden window that can run no scripts and reach nothing: no files, no internet.
import { BrowserWindow, nativeImage, session } from 'electron';

/** Takes away the plain or softly shaded background around whatever is in the middle, starting from the edges. */
function cut(buffer) {
  const img = nativeImage.createFromBuffer(buffer), { width: w, height: h } = img.getSize(), px = Buffer.from(img.toBitmap()); if (!w || !h) throw new Error('That picture could not be read');
  const seen = new Uint8Array(w * h), todo = [], near = (a, b) => Math.abs(px[a * 4] - px[b * 4]) + Math.abs(px[a * 4 + 1] - px[b * 4 + 1]) + Math.abs(px[a * 4 + 2] - px[b * 4 + 2]) <= 9;
  const go = (i) => { if (!seen[i]) { seen[i] = 1; todo.push(i); } }; for (let x = 0; x < w; x++) { go(x); go((h - 1) * w + x); } for (let y = 0; y < h; y++) { go(y * w); go(y * w + w - 1); }
  while (todo.length) { const i = todo.pop(), x = i % w; if (x && !seen[i - 1] && near(i, i - 1)) go(i - 1); if (x < w - 1 && !seen[i + 1] && near(i, i + 1)) go(i + 1); if (i >= w && !seen[i - w] && near(i, i - w)) go(i - w); if (i < w * (h - 1) && !seen[i + w] && near(i, i + w)) go(i + w); }
  // The pixels on the border still have some background in them, so they go half see-through.
  for (let i = 0; i < w * h; i++) { const x = i % w, edge = !seen[i] && ((x && seen[i - 1]) || (x < w - 1 && seen[i + 1]) || (i >= w && seen[i - w]) || (i < w * (h - 1) && seen[i + w])); if (seen[i]) px.fill(0, i * 4, i * 4 + 4); else if (edge) for (let c = 0; c < 4; c++) px[i * 4 + c] >>= 1; }
  return nativeImage.createFromBitmap(px, { width: w, height: h }).toPNG();
}

let line = Promise.resolve();
/** svg has picture:0, picture:1 where the pictures go. One drawing at a time. */
export const draw = (job) => { const next = line.then(() => one(job)); line = next.catch(() => {}); return next; };
async function one({ svg, width, height, pictures, jpg }) {
  const data = pictures.map((p) => p.cut ? `data:image/png;base64,${cut(Buffer.from(p.data, 'base64')).toString('base64')}` : `data:${p.mime};base64,${p.data}`);
  const page = `<!DOCTYPE html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:"><style>html,body{margin:0;background:transparent;overflow:hidden}svg{display:block;width:${width}px;height:${height}px}</style>${svg.replace(/picture:(\d+)/g, (_, i) => data[i] ?? '')}`;
  const own = session.fromPartition('drawing'), at = 'https://drawing.invalid/'; if (!own.protocol.isProtocolHandled('https')) own.protocol.handle('https', (r) => r.url === at ? new Response(current, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }) : new Response('', { status: 403 }));
  own.webRequest.onBeforeRequest((r, cb) => cb({ cancel: r.url !== at && !r.url.startsWith('data:') })); current = page;
  const win = new BrowserWindow({ show: false, frame: false, width, height, transparent: true, webPreferences: { session: own, offscreen: true, backgroundThrottling: false, javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false } }), d = win.webContents.debugger;
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const late = new Promise((_, no) => setTimeout(() => no(new Error('The drawing took too long. Make it simpler.')), 15_000).unref());
  try {
    return await Promise.race([late, (async () => {
      await win.loadURL(at); d.attach('1.3'); await d.sendCommand('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      await d.sendCommand('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
      return (await d.sendCommand('Page.captureScreenshot', { ...(jpg ? { format: 'jpeg', quality: 82 } : { format: 'png' }), clip: { x: 0, y: 0, width, height, scale: 1 } })).data;
    })()]);
  } finally { win.destroy(); current = ''; }
}
let current = '';
