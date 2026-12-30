import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';

/** A drawing for the desktop app to turn into a PNG. The svg says picture:0, picture:1 where the pictures go. */
export interface Drawing { svg: string; width: number; height: number; pictures: { data: string; mime: string; cut: boolean }[] }
export const IMAGES = 'Assets/Images';
const MIME: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };

export function imageSize(b: Buffer): [number, number] | null {
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return [b.readUInt32BE(16), b.readUInt32BE(20)];
  if (b.length > 4 && b.readUInt16BE(0) === 0xffd8) for (let i = 2; i + 9 < b.length && b[i] === 0xff; i += 2 + b.readUInt16BE(i + 2)) if (b[i + 1] >= 0xc0 && b[i + 1] <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(b[i + 1])) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
  return null;
}
/** Agents' images, and chat drawings from before they said what they are for: only an icon and a page picture have these sizes, and pictures for checking a model do not. */
export function madeForPage(file: string) { const size = existsSync(file) && imageSize(readFileSync(file)); return !!size && ['512x512', '1920x1080'].includes(size.join('x')); }
/** Images made for a game and approved: they can become its icon or one of its pictures on Roblox. */
export function gameImages(dir: string) {
  const at = join(dir, IMAGES); if (!existsSync(at)) return [];
  return readdirSync(at).filter((f) => /^[\w. -]+\.(png|jpe?g)$/i.test(f) && statSync(join(at, f)).isFile()).sort().flatMap((name) => { const size = imageSize(readFileSync(join(at, name))); return size ? [{ name, path: `${IMAGES}/${name}`, square: size[0] === size[1] }] : []; });
}
/** Fills in what an agent's drawing points to: look:1 is the newest picture it took, look:2 the one before; anything else is a file of its own. */
export function drawing(svg: string, width: number, height: number, look: (n: number) => string | undefined, own: (path: string) => string | null): Drawing {
  svg = svg.trim().replace(/^<\?xml[^>]*\?>\s*/, ''); if (!/^<svg[\s>]/i.test(svg) || !/<\/svg>$/i.test(svg)) throw new Error('Give one complete <svg>...</svg>.');
  const pictures: Drawing['pictures'] = [], seen = new Map<string, number>();
  svg = svg.replace(/(\s(?:xlink:)?href\s*=\s*)(["'])(?!#|data:)(.*?)\2/gi, (_all, head, q, to: string) => {
    if (!seen.has(to)) {
      const cut = /:cut$/.test(to), name = to.replace(/:cut$/, ''), n = name.match(/^look:(\d+)$/), file = n ? look(Number(n[1])) : own(name), mime = file && MIME[extname(file).toLowerCase()];
      if (!file || !mime || !existsSync(file)) throw new Error(n ? `There is no picture ${name}. Take one first; look:1 is the newest.` : `${name} cannot be used. Point to look:1, or to a .png or .jpg in your project folder.`);
      seen.set(to, pictures.push({ data: readFileSync(file).toString('base64'), mime, cut }) - 1);
    }
    return `${head}${q}picture:${seen.get(to)}${q}`;
  });
  return { svg, width, height, pictures };
}
/** The same picture no wider than this. When that does not work out, it stays as it is. */
export async function smaller(p: { data: string; mime: string }, draw: (d: Drawing) => Promise<Buffer>, width: number): Promise<{ data: string; mime: string }> {
  const [w, h] = imageSize(Buffer.from(p.data, 'base64')) ?? [0, 0]; if (w <= width) return p; const height = Math.max(1, Math.round(h * width / w));
  return await draw({ svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><image href="picture:0" width="${width}" height="${height}"/></svg>`, width, height, pictures: [{ data: p.data, mime: p.mime, cut: false }] }).then((d) => ({ data: d.toString('base64'), mime: 'image/png' }), () => p);
}
