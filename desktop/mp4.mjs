// Puts finished pictures (H.264) and sound (AAC) into one .mp4 file, with the index in front so that it can start playing at once.
const box = (type, ...parts) => { const body = Buffer.concat(parts), b = Buffer.alloc(8); b.writeUInt32BE(body.length + 8, 0); b.write(type, 4, 'latin1'); return Buffer.concat([b, body]); };
const u32 = (...n) => { const b = Buffer.alloc(n.length * 4); n.forEach((x, i) => b.writeUInt32BE(x >>> 0, i * 4)); return b; }, u16 = (...n) => { const b = Buffer.alloc(n.length * 2); n.forEach((x, i) => b.writeUInt16BE(x, i * 2)); return b; }, full = (type, flags, ...parts) => box(type, u32(flags), ...parts);
const MATRIX = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000), text = (s) => Buffer.from(s, 'latin1');
/** A description inside a sound track: tag, length, content. */
const desc = (tag, ...parts) => { const b = Buffer.concat(parts); return Buffer.concat([Buffer.from([tag, 0x80, 0x80, 0x80, b.length]), b]); };

/** sizes: bytes of each sample, in order. keys: which pictures can be shown without the ones before them. */
export function mux({ width, height, fps, video, audio }) {
  const CHUNK = 15, group = (t, per) => { const out = []; for (let i = 0, at = 0; i < t.sizes.length; i += per) { const n = Math.min(per, t.sizes.length - i); let size = 0; for (let k = i; k < i + n; k++) size += t.sizes[k]; out.push({ t, n, at, size, time: i }); at += size; } return out; };
  const tracks = [{ ...video, scale: fps * 512, each: 512, sound: false }]; if (audio) tracks.push({ ...audio, scale: audio.rate, each: 1024, sound: true });
  for (const t of tracks) { const sum = t.sizes.reduce((a, b) => a + b, 0); if (sum !== t.data.length || !t.sizes.length) throw new Error('The video could not be put together: its parts do not fit'); }
  tracks[0].chunks = group(tracks[0], CHUNK); if (audio) tracks[1].chunks = group(tracks[1], Math.max(1, Math.round(CHUNK / fps * audio.rate / 1024)));
  const order = tracks.flatMap((t) => t.chunks.map((c) => ({ ...c, start: c.time * t.each / t.scale }))).sort((a, b) => a.start - b.start), length = Math.round(video.sizes.length / fps * 1000);
  const moov = (from) => { let at = from; const places = new Map(tracks.map((t) => [t.data, []])); for (const c of order) { places.get(c.t.data).push(at); at += c.size; }
    return box('moov', full('mvhd', 0, u32(0, 0, 1000, length, 0x10000, 0x1000000, 0, 0), MATRIX, u32(0, 0, 0, 0, 0, 0, tracks.length + 1)), ...tracks.map((t, i) => {
      const n = t.sizes.length, last = t.chunks.at(-1), entry = t.sound
        ? box('mp4a', u32(0), u16(0, 1), u32(0, 0), u16(t.channels, 16, 0, 0), u32(t.rate * 65536), full('esds', 0, desc(3, Buffer.from([0, 2, 0]), desc(4, Buffer.from([0x40, 0x15, 0, 0, 0]), u32(0, 0), desc(5, t.description)), desc(6, Buffer.from([2])))))
        : box('avc1', u32(0), u16(0, 1), u32(0, 0, 0, 0), u16(width, height), u32(0x480000, 0x480000, 0), u16(1), Buffer.alloc(32), u16(24, 0xffff), box('avcC', t.description), box('colr', text('nclx'), u16(1, 1, 1), Buffer.from([0])));
      return box('trak', full('tkhd', 3, u32(0, 0, i + 1, 0, Math.round(n * t.each / t.scale * 1000), 0, 0), u16(0, 0, t.sound ? 0x100 : 0, 0), MATRIX, u32(t.sound ? 0 : width * 65536, t.sound ? 0 : height * 65536)),
        box('mdia', full('mdhd', 0, u32(0, 0, t.scale, n * t.each), u16(0x55c4, 0)), full('hdlr', 0, u32(0), text(t.sound ? 'soun' : 'vide'), u32(0, 0, 0), text(t.sound ? 'Sound\0' : 'Video\0')),
          box('minf', t.sound ? full('smhd', 0, u32(0)) : full('vmhd', 1, u32(0, 0)), box('dinf', full('dref', 0, u32(1), full('url ', 1))),
            box('stbl', full('stsd', 0, u32(1), entry), full('stts', 0, u32(1, n, t.each)), ...(t.sound ? [] : [full('stss', 0, u32(t.keys.length, ...t.keys.map((k) => k + 1)))]),
              full('stsc', 0, last.n === t.chunks[0].n ? u32(1, 1, last.n, 1) : u32(2, 1, t.chunks[0].n, 1, t.chunks.length, last.n, 1)), full('stsz', 0, u32(0, n, ...t.sizes)), full('stco', 0, u32(t.chunks.length, ...places.get(t.data)))))));
    })); };
  const ftyp = box('ftyp', text('isom'), u32(0x200), text('isomiso2avc1mp41')), size = moov(0).length, data = order.map((c) => c.t.data.subarray(c.at, c.at + c.size));
  return Buffer.concat([ftyp, moov(ftyp.length + size + 8), box('mdat', ...data)]);
}
