// npm run release: builds release/Brick-Foreman-Setup-<version>.exe, the installer for other people. It holds only the app: no games, no data, no settings
// of this PC, and not Anthropic's Claude program, which the app fetches from Anthropic when somebody uses an API key.
import { packager } from '@electron/packager';
import { build as installer } from 'electron-builder';
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { LEFT_OUT } from './build.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url))), read = (f) => JSON.parse(readFileSync(join(root, f), 'utf8'));
const name = process.env.BF_TEST_NAME ?? 'Brick Foreman', version = process.env.BF_TEST_VERSION ?? read('package.json').version, out = process.env.BF_TEST_OUT ?? join(root, 'release'); // other names only to try the installer next to the real app
const CLAUDE = '@anthropic-ai/claude-agent-sdk-win32-x64', locked = read('package-lock.json').packages[`node_modules/${CLAUDE}`];
await build({ configFile: join(root, 'vite.config.js'), logLevel: 'warn' });
const [app] = await packager({
  dir: root, name, out, overwrite: true, platform: 'win32', arch: 'x64', icon: join(root, 'desktop', 'icon.ico'), prune: true, quiet: true, asar: false, appVersion: version,
  win32metadata: { FileDescription: name, ProductName: name, CompanyName: '' }, ignore: [...LEFT_OUT, new RegExp(`^/node_modules/${CLAUDE}($|/)`), /^\/node_modules\/(?!.*\/licen[sc]e[^/]*$).*\.(map|[cm]?ts|tsx|md|markdown|yml|eslintrc|nycrc)$/i], // of the packages only what runs, and their licenses: with thousands of small files installing takes minutes
  afterCopy: [async ({ buildPath }) => {
    rmSync(join(buildPath, 'node_modules', CLAUDE), { recursive: true, force: true }); // only its empty folder is left by now
    writeFileSync(join(buildPath, 'claude-program.json'), JSON.stringify({ version: locked.version, url: locked.resolved, sha512: locked.integrity.replace('sha512-', '') }));
    const p = JSON.parse(readFileSync(join(buildPath, 'package.json'), 'utf8')); writeFileSync(join(buildPath, 'package.json'), JSON.stringify({ name: p.name, version, type: p.type, main: p.main, dependencies: p.dependencies }));
  }],
});
for (const f of readdirSync(join(app, 'locales'))) if (f !== 'en-US.pak') rmSync(join(app, 'locales', f)); // the app is in English
// Nothing of this PC may be inside.
const code = join(app, 'resources', 'app'), top = readdirSync(code).sort().join(); if (top !== 'LICENSE,claude-program.json,desktop,dist,node_modules,package.json,server') throw new Error(`Something unexpected would be in the installer: ${top}`);
if (existsSync(join(code, 'node_modules', CLAUDE))) throw new Error('The Claude program is still inside');
const [file] = (await installer({
  prepackaged: app, projectDir: root, win: ['nsis'], x64: true, publish: 'never',
  config: { appId: name === 'Brick Foreman' ? 'local.brick-foreman' : 'local.brick-foreman-test', productName: name, extraMetadata: { version, ...(name !== 'Brick Foreman' && { name: 'brick-foreman-test' }) }, directories: { output: join(out, 'build') }, electronVersion: read('node_modules/electron/package.json').version, npmRebuild: false, compression: 'normal',
    win: { icon: join(root, 'desktop', 'icon.ico') }, nsis: { oneClick: true, perMachine: false, include: join(root, 'desktop', 'installer.nsh'), artifactName: 'Brick-Foreman-Setup-${version}.exe', shortcutName: name, differentialPackage: false, deleteAppDataOnUninstall: false, runAfterFinish: true } },
})).filter((f) => f.endsWith('.exe'));
const to = join(out, `Brick-Foreman-Setup-${version}.exe`); cpSync(file, to); rmSync(join(out, 'build'), { recursive: true, force: true });
console.log(`Built ${to}`);
