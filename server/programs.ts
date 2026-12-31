import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statfsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Modeling } from './settings.ts';

/** Programs the app can fetch by itself. */
export type Tool = Modeling | 'rojo';

/** What the app shows about a program. */
export interface ProgramInfo { state: 'ready' | 'missing' | 'downloading' | 'unpacking'; percent: number | null; error: string; version: string; folder: string; /** It can be opened from here. */ opens: boolean }
interface Package { url: string; sha256: string; name: string }
interface Deps { dataDir: string; /** Folders the owner chose. */ chosen: () => Partial<Record<Modeling, string>>; /** From config.json. */ mcpServer: string; changed: () => void; ask?: typeof fetch; /** Where Blender installs itself. */ places?: string[]; /** The Rojo the owner has, and the version of one if it works. */ rojo?: { own: () => string | undefined; version: (exe: string) => string | null } }

const list = (d: string) => { try { return readdirSync(d); } catch { return []; } };
const newest = (a: string, b: string) => b.localeCompare(a, undefined, { numeric: true });
const OLDEST = [4, 2]; // the renderer and exporter used here came with it
const HOME = { blender: 'https://download.blender.org/release/Blender4.5/', forge: 'https://api.github.com/repos/16austin16/Vertex-Forge/releases?per_page=30', rojo: 'https://api.github.com/repos/rojo-rbx/rojo/releases?per_page=30' };

function blenderIn(folder: string) {
  const exe = join(folder, 'blender.exe'), version = existsSync(exe) ? list(folder).filter((f) => /^\d+\.\d+$/.test(f)).sort(newest)[0] : undefined; if (!version) return null;
  const [a, b] = version.split('.').map(Number); return { exe, folder, version, old: a < OLDEST[0] || (a === OLDEST[0] && b < OLDEST[1]) };
}
/** The program people download, or a folder with its source code. */
function forgeIn(folder: string) {
  for (const [app, exe] of [[join(folder, 'resources', 'app'), join(folder, 'Vertex Forge.exe')], [folder, ...list(join(folder, 'dist')).map((d) => join(folder, 'dist', d, 'Vertex Forge.exe'))]]) {
    const mcpServer = join(app, 'mcp-server', 'index.mjs'); if (existsSync(mcpServer)) return { mcpServer, folder, exe: exe && existsSync(exe) ? exe : null };
  }
  return null;
}
/** From its package.json; empty when it has none. */
export function forgeVersion(mcpServer: string | null): string { try { const v = mcpServer && JSON.parse(readFileSync(join(dirname(dirname(mcpServer)), 'package.json'), 'utf8')).version; return typeof v === 'string' && /^\d+\.\d+\.\d+(-[\w.]+)?$/.test(v) ? v : ''; } catch { return ''; } }
/** The folder itself, or the only thing inside it when a download was unpacked one level deeper. */
const within = <T>(folder: string, look: (f: string) => T | null): T | null => look(folder) ?? list(folder).map((f) => look(join(folder, f))).find(Boolean) ?? null;

export function programs({ dataDir, chosen, mcpServer, changed, ask = fetch, places, rojo }: Deps) {
  const tools = join(dataDir, 'tools'), busy: Partial<Record<Tool, { state: 'downloading' | 'unpacking'; percent: number | null }>> = {}, error: Partial<Record<Tool, string>> = {};
  const ours = (start: string) => list(tools).filter((f) => f.startsWith(start) && !/\.(part|zip)$/.test(f)).sort(newest).map((f) => join(tools, f));
  const usual = places ?? [...[process.env.ProgramFiles, process.env.ProgramW6432].filter(Boolean).flatMap((p) => { const d = join(p!, 'Blender Foundation'); return list(d).sort(newest).map((f) => join(d, f)); }), join(process.env['ProgramFiles(x86)'] ?? 'C:/Program Files (x86)', 'Steam/steamapps/common/Blender')];
  const blender = () => { const own = chosen().blender; for (const f of [...(own ? [own] : []), ...ours('blender-'), ...usual]) { const b = within(f, blenderIn); if (b && !b.old) return b; } return null; };
  const forge = () => { const own = chosen()['vertex-forge']; for (const f of [...(own ? [own] : []), ...(mcpServer ? [dirname(dirname(mcpServer)).replace(/[\\/]resources[\\/]app$/, '')] : []), ...ours('vertex-forge-')]) { const v = within(f, forgeIn); if (v) return v; } return null; };

  /** The owner's own Rojo comes first. Looking runs the program, so the answer is kept for as long as the file is there. */
  let built: { exe: string; folder: string; version: string } | null = null, looked = false;
  const rojoIn = (folder: string) => { const exe = join(folder, 'rojo.exe'), version = existsSync(exe) ? rojo?.version(exe) : null; return version ? { exe, folder, version } : null; };
  const findBuilder = () => { if (built && existsSync(built.exe)) return built; if (looked && !built) return null; looked = true; const own = rojo?.own(), v = own && rojo?.version(own); built = own && v ? { exe: own, folder: dirname(own), version: v } : null; for (const f of built ? [] : ours('rojo-')) if ((built = rojoIn(f))) break; return built; };

  const json = async (url: string) => { const r = await ask(url, { headers: { 'User-Agent': 'brick-foreman' }, signal: AbortSignal.timeout(20_000) }); if (!r.ok) throw new Error(`the server answered ${r.status}`); return r; };
  /** All makers list a checksum, and nothing without one is used. */
  const find: Record<Tool, () => Promise<Package>> = {
    async blender() {
      const page = await (await json(HOME.blender)).text(), file = [...page.matchAll(/blender-4\.5\.\d+-windows-x64\.zip/g)].map((m) => m[0]).sort(newest)[0]; if (!file) throw new Error('Blender could not be found on its website');
      const name = file.replace('-windows-x64.zip', ''), sums = await (await json(`${HOME.blender}${name}.sha256`)).text(), sha256 = sums.split('\n').find((l) => l.trim().endsWith(file))?.trim().split(/\s+/)[0] ?? '';
      return { url: HOME.blender + file, sha256, name };
    },
    async 'vertex-forge'() {
      for (const r of await (await json(HOME.forge)).json() as any[]) { // newest first; betas count, because there is nothing else yet
        const a = !r.draft && r.assets?.find((x: any) => /^Vertex-Forge-.*-win-x64\.zip$/.test(x.name)); if (!a) continue;
        if (!String(a.browser_download_url).startsWith('https://github.com/16austin16/Vertex-Forge/releases/download/')) throw new Error('its address looks wrong');
        return { url: a.browser_download_url, sha256: String(a.digest ?? '').replace('sha256:', ''), name: `vertex-forge-${String(r.tag_name).replace(/[^\w.-]/g, '')}` };
      }
      throw new Error('Vertex Forge has no download for Windows right now');
    },
    async rojo() { // version 7 only: the next one may build games differently
      const all = (await (await json(HOME.rojo)).json() as any[]).filter((r) => !r.draft && !r.prerelease && /^v7\.\d+\.\d+$/.test(r.tag_name)).sort((a, b) => newest(a.tag_name, b.tag_name));
      for (const r of all) {
        const a = r.assets?.find((x: any) => /^rojo-7\.\d+\.\d+-windows-x86_64\.zip$/.test(x.name)); if (!a) continue;
        if (!String(a.browser_download_url).startsWith('https://github.com/rojo-rbx/rojo/releases/download/')) throw new Error('its address looks wrong');
        return { url: a.browser_download_url, sha256: String(a.digest ?? '').replace('sha256:', ''), name: `rojo-${r.tag_name.slice(1)}` };
      }
      throw new Error('Rojo has no download for Windows right now');
    },
  };
  async function install(which: Tool) {
    if (busy[which]) return; if (which === 'rojo') { looked = false; if (findBuilder()) { delete error[which]; return changed(); } } const say = (state: 'downloading' | 'unpacking', percent: number | null) => { if (busy[which]?.state !== state || busy[which]?.percent !== percent) { busy[which] = { state, percent }; changed(); } };
    delete error[which]; say('downloading', 0); let zip = '', tmp = '';
    try {
      mkdirSync(tools, { recursive: true }); const p = await find[which](); if (!/^[0-9a-f]{64}$/.test(p.sha256)) throw new Error('there is no checksum to check it with');
      const to = join(tools, p.name); zip = `${to}.zip`; tmp = `${to}.part`; const res = await ask(p.url); if (!res.ok || !res.body) throw new Error(`the server answered ${res.status}`);
      const size = Number(res.headers.get('content-length')) || 0, free = statfsSync(tools); if (size && free.bavail * free.bsize < size * 5) throw new Error(`there is not enough free space on this drive. It needs about ${Math.ceil(size * 5 / 1e9)} GB`);
      const hash = createHash('sha256'), file = createWriteStream(zip); let got = 0, broken: Error | undefined; file.on('error', (e) => { broken = e; });
      for await (const c of res.body as any) { if (broken) break; hash.update(c); got += c.length; if (!file.write(c)) await once(file, 'drain').catch(() => {}); say('downloading', size ? Math.floor(got / size * 100) : null); }
      await new Promise<void>((ok) => { if (broken) ok(); else { file.once('close', ok); file.end(); } }); if (broken) throw broken;
      if (hash.digest('hex') !== p.sha256) throw new Error('the download was damaged');
      say('unpacking', null); rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp);
      await new Promise<void>((ok, no) => execFile(join(process.env.SystemRoot ?? 'C:/Windows', 'System32/tar.exe'), ['-xf', zip, '-C', tmp], { windowsHide: true }, (e) => e ? no(new Error('it could not be unpacked')) : ok()));
      if (!(which === 'blender' ? within(tmp, blenderIn) : which === 'rojo' ? rojoIn(tmp) : within(tmp, forgeIn))) throw new Error(which === 'rojo' ? 'the program in the download does not start' : 'the program is not in the download');
      rmSync(to, { recursive: true, force: true }); renameSync(tmp, to);
    } catch (e: any) { error[which] = `The download did not work: ${e.name === 'TimeoutError' || e.message === 'fetch failed' ? 'the website could not be reached' : e.message}.`; }
    finally { if (which === 'rojo') looked = false; for (const f of [zip, tmp]) if (f) rmSync(f, { recursive: true, force: true, maxRetries: 5 }); delete busy[which]; changed(); }
  }
  return {
    blender: () => blender()?.exe ?? null, mcpServer: () => forge()?.mcpServer ?? null, rojo: () => findBuilder()?.exe, install,
    info(): Record<Tool, ProgramInfo> {
      const b = blender(), v = forge(), r = findBuilder(), one = (which: Tool, x: { folder: string } | null, version: string, opens: boolean): ProgramInfo => ({ state: busy[which]?.state ?? (x ? 'ready' : 'missing'), percent: busy[which]?.percent ?? null, error: error[which] ?? '', version, folder: x?.folder ?? '', opens });
      return { blender: one('blender', b, b?.version ?? '', false), 'vertex-forge': one('vertex-forge', v, forgeVersion(v?.mcpServer ?? null), !!v?.exe), rojo: one('rojo', r, r?.version ?? '', false) };
    },
    /** Says what is wrong with a folder, or gives the one the program is really in. */
    check(which: Modeling, folder: string): string {
      if (which === 'blender') { const b = within(folder, blenderIn); if (!b) throw new Error('There is no blender.exe in that folder.'); if (b.old) throw new Error(`That is Blender ${b.version}. It has to be ${OLDEST.join('.')} or newer.`); return b.folder; }
      const v = within(folder, forgeIn); if (!v) throw new Error('Vertex Forge is not in that folder. Choose the one with "Vertex Forge.exe" in it.'); return v.folder;
    },
    openForge() { const exe = forge()?.exe; if (!exe) throw new Error('Vertex Forge was not found'); const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; spawn(exe, [], { env, detached: true, stdio: 'ignore', cwd: dirname(exe) }).on('error', () => {}).unref(); },
  };
}
export type Programs = ReturnType<typeof programs>;
