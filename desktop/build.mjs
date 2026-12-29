// npm run app: builds "app/Brick Foreman-win32-x64/Brick Foreman.exe" and a shortcut to it in the project folder.
import { packager } from '@electron/packager';
import { execFileSync } from 'node:child_process';
import { closeSync, cpSync, existsSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

/** What is not part of the app. */
export const LEFT_OUT = [/^\/(app|data|games|library|release|share|web|test|docs|\.claude|\.git|\.github)($|\/)/, /^\/[^/]+\.(md|cmd|lnk)$/, /^\/(config\.json|vite\.config\.js|tsconfig\.json|package-lock\.json|\.git\w+)$/, /^\/desktop\/(build\.mjs|release\.mjs|installer\.nsh)$/];
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = dirname(dirname(fileURLToPath(import.meta.url))), name = 'Brick Foreman';
  await build({ configFile: join(root, 'vite.config.js'), logLevel: 'warn' });
  // While the app is open its program files are locked, but its code is not: update that, for the next time it is opened.
  const current = join(root, 'app', `${name}-win32-x64`), code = join(current, 'resources', 'app');
  const inUse = (f) => { try { closeSync(openSync(f, 'r+')); return false; } catch { return existsSync(f); } };
  if (inUse(join(current, `${name}.exe`))) {
    const read = (...p) => JSON.parse(readFileSync(join(...p), 'utf8'));
    const same = JSON.stringify(read(root, 'package.json').dependencies) === JSON.stringify(read(code, 'package.json').dependencies)
      && read(root, 'node_modules/electron/package.json').version === readFileSync(join(current, 'version'), 'utf8').trim().replace(/^v/, '');
    if (!same) throw new Error(`Packages changed, so ${name} has to be closed before building.`);
    // Old page files stay, because the open window may still load them.
    for (const f of ['server', 'dist', 'desktop/main.mjs', 'desktop/preload.cjs', 'desktop/draw.mjs', 'desktop/menu.mjs', 'desktop/update.mjs', 'desktop/icon.ico', 'package.json']) cpSync(join(root, f), join(code, f), { recursive: true });
    console.log(`${name} is open. Its code is updated; close it and open it again to use the new version.`);
    process.exit(0);
  }
  const [out] = await packager({
    dir: root, name, out: join(root, 'app'), overwrite: true, platform: 'win32', arch: 'x64', icon: join(root, 'desktop', 'icon.ico'), prune: true, quiet: true,
    asar: false, // the Claude program inside has to be a real file to be started
    win32metadata: { FileDescription: name, ProductName: name, CompanyName: '' },
    ignore: LEFT_OUT,
    afterCopy: [async ({ buildPath }) => writeFileSync(join(buildPath, 'home.json'), JSON.stringify({ home: root }))],
  }).catch((e) => { throw /EBUSY|EPERM|resource busy/.test(e.message) ? new Error(`Close ${name} first, then build again.`) : e; });
  const exe = join(out, `${name}.exe`), q = (s) => `'${s.replaceAll("'", "''")}'`;
  execFileSync('powershell.exe', ['-NoProfile', '-Command', `$s=(New-Object -ComObject WScript.Shell).CreateShortcut(${q(join(root, `${name}.lnk`))}); $s.TargetPath=${q(exe)}; $s.WorkingDirectory=${q(out)}; $s.Save()`]);
  console.log(`Built ${exe}`);
}
