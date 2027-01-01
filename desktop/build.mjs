// npm run app: builds "app/Brick Foreman-win32-x64/Brick Foreman.exe" and a shortcut to it in the project folder.
import { packager } from '@electron/packager';
import { execFileSync } from 'node:child_process';
import { closeSync, cpSync, existsSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

/** The files of this folder that the app itself needs. */
const PARTS = ['start.mjs', 'home.mjs', 'main.mjs', 'preload.cjs', 'draw.mjs', 'trailer.mjs', 'mp4.mjs', 'menu.mjs', 'update.mjs', 'links.mjs', 'icon.ico'];
/** What is not part of the app. */
export const LEFT_OUT = [/^\/(app|data|games|library|release|share|web|test|docs|\.claude|\.git|\.github)($|\/)/, /^\/[^/]+\.(md|cmd|lnk)$/, /^\/(config\.json|vite(\.phone)?\.config\.js|tsconfig\.json|package-lock\.json|\.git\w+)$/, /^\/desktop\/(build\.mjs|release\.mjs|installer\.nsh)$/];
/** Puts a new version beside the one that is open. */
export function wait(root, resources) {
  const next = join(resources, 'next'), half = `${next}.new`; for (const d of [half, next]) rmSync(d, { recursive: true, force: true });
  for (const f of ['server', 'dist', ...PARTS.map((p) => `desktop/${p}`), 'package.json', 'CHANGELOG.md']) if (!['dist', 'CHANGELOG.md'].includes(f) || existsSync(join(root, f))) cpSync(join(root, f), join(half, f), { recursive: true });
  renameSync(half, next); // only a complete one is ever put in place
  for (const f of ['desktop/home.mjs', 'desktop/start.mjs', 'package.json']) cpSync(join(root, f), join(resources, 'app', f)); // what does that; an open app has read these already
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = dirname(dirname(fileURLToPath(import.meta.url))), name = 'Brick Foreman';
  await build({ configFile: join(root, 'vite.config.js'), logLevel: 'warn' });
  // While the app is open its files stay as they are, because it still loads some of them. The new ones wait beside it until it starts again (start.mjs).
  const current = join(root, 'app', `${name}-win32-x64`), code = join(current, 'resources', 'app');
  const inUse = (f) => { try { closeSync(openSync(f, 'r+')); return false; } catch { return existsSync(f); } };
  if (inUse(join(current, `${name}.exe`))) {
    const read = (...p) => JSON.parse(readFileSync(join(...p), 'utf8'));
    const same = JSON.stringify(read(root, 'package.json').dependencies) === JSON.stringify(read(code, 'package.json').dependencies)
      && read(root, 'node_modules/electron/package.json').version === readFileSync(join(current, 'version'), 'utf8').trim().replace(/^v/, '');
    if (!same) throw new Error(`Packages changed, so ${name} has to be closed before building.`);
    wait(root, join(current, 'resources'));
    console.log(`${name} is open, so the new version waits. Close it and open it again to use it.`);
    process.exit(0);
  }
  const [out] = await packager({
    dir: root, name, out: join(root, 'app'), overwrite: true, platform: 'win32', arch: 'x64', icon: join(root, 'desktop', 'icon.ico'), prune: true, quiet: true,
    asar: false, // the Claude program inside has to be a real file to be started
    win32metadata: { FileDescription: name, ProductName: name, CompanyName: '' },
    ignore: LEFT_OUT,
    afterCopy: [async ({ buildPath }) => { writeFileSync(join(buildPath, 'home.json'), JSON.stringify({ home: root })); cpSync(join(root, 'CHANGELOG.md'), join(buildPath, 'CHANGELOG.md')); }],
  }).catch((e) => { throw /EBUSY|EPERM|resource busy/.test(e.message) ? new Error(`Close ${name} first, then build again.`) : e; });
  const exe = join(out, `${name}.exe`), q = (s) => `'${s.replaceAll("'", "''")}'`;
  execFileSync('powershell.exe', ['-NoProfile', '-Command', `$s=(New-Object -ComObject WScript.Shell).CreateShortcut(${q(join(root, `${name}.lnk`))}); $s.TargetPath=${q(exe)}; $s.WorkingDirectory=${q(out)}; $s.Save()`]);
  console.log(`Built ${exe}`);
}
