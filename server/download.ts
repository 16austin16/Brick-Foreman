// Fetches a program from its maker when it is needed, checks it, and puts it into the app's own folder.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface Package { version: string; url: string; /** The checksum its maker lists for this version. */ sha512: string; /** It is this one file, not a package to unpack. */ file?: string }
export async function fetchPackage(p: Package, to: string, progress: (percent: number | null) => void, ask: typeof fetch = fetch) {
  const tmp = `${to}.part`, tgz = `${to}.tgz`;
  rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
  try {
    const res = await ask(p.url); if (!res.ok || !res.body) throw new Error(`the server answered ${res.status}`);
    const size = Number(res.headers.get('content-length')) || 0, parts: Uint8Array[] = []; let got = 0;
    for await (const c of res.body as any) { parts.push(c); got += c.length; progress(size ? Math.floor((got / size) * 100) : null); }
    const all = Buffer.concat(parts);
    if (createHash('sha512').update(all).digest('base64') !== p.sha512) throw new Error('the download was damaged');
    if (p.file) writeFileSync(join(tmp, p.file), all); else { writeFileSync(tgz, all);
    await new Promise<void>((ok, no) => execFile(join(process.env.SystemRoot ?? 'C:/Windows', 'System32/tar.exe'), ['-xzf', tgz, '-C', tmp], { windowsHide: true }, (e) => e ? no(e) : ok())); }
    rmSync(to, { recursive: true, force: true }); renameSync(tmp, to);
  } finally { rmSync(tgz, { force: true }); rmSync(tmp, { recursive: true, force: true }); }
}
