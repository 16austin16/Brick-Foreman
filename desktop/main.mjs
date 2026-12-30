// The desktop app: starts the server as a hidden helper and shows it in the app's own window.
import { app, BrowserWindow, dialog, ipcMain, Menu, Notification, safeStorage, session, shell } from 'electron';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { draw } from './draw.mjs';
import { rightClick, WORDS } from './menu.mjs';
import { REPO, updater } from './update.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const NAME = 'Brick Foreman';
const LINKS = [`${REPO}/issues/new/choose`, 'https://github.com/16austin16/Vertex-Forge/releases', 'https://www.blender.org/download/', 'https://code.claude.com/docs/en/setup', 'https://platform.claude.com/settings/keys'];
const CREATOR = 'https://create.roblox.com/dashboard/';
// Games and data stay in the project folder, so rebuilding the app never touches them. A copy from the installer keeps them in a folder of the
// Windows user, apart from the program, so updating or removing the app never touches them either.
const homeFile = join(ROOT, 'home.json'), installed = app.isPackaged && !existsSync(homeFile);
const HOME = process.env.GAME_MAKER_HOME ?? (installed ? join(app.getPath('home'), NAME) : existsSync(homeFile) ? JSON.parse(readFileSync(homeFile, 'utf8')).home : ROOT);
const data = join(HOME, 'data'); mkdirSync(data, { recursive: true });
app.setName(NAME); app.setAppUserModelId('local.brick-foreman'); app.setPath('userData', join(data, 'window'));

const KEY = randomBytes(32).toString('hex'); // only this window knows it, so a browser cannot open the app
const keyFiles = { claude: join(data, 'claude-key.bin'), roblox: join(data, 'roblox-key.bin') }, passFile = join(data, 'share-pass.bin'), answers = new Map();
/** Closes the app and turns this PC off. */ let leaveFor = null;
let win = null, server = null, origin = '', quitting = false;

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(start).catch((e) => { dialog.showErrorBox(NAME, `The app could not start.\n\n${e.message}`); app.exit(1); });
}

function startServer() {
  const log = join(data, 'app.log'); writeFileSync(log, '');
  server = spawn(process.execPath, [join(ROOT, 'server', 'index.ts')], {
    cwd: HOME, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', GAME_MAKER_HOME: HOME, GAME_MAKER_PORT: '0', GAME_MAKER_KEY: KEY },
  });
  // The owner's API keys, if there are any: only this Windows user can unlock the files.
  for (const [which, f] of [...Object.entries(keyFiles), ['share', passFile]]) { let savedKey = ''; try { savedKey = safeStorage.decryptString(readFileSync(f)); } catch { /* none, or made by another user */ } server.send({ savedKey, which }); }
  let tail = '';
  for (const s of [server.stdout, server.stderr]) s.on('data', (d) => { tail = (tail + d).slice(-1500); appendFileSync(log, d); });
  return new Promise((ok, no) => {
    server.on('message', (m) => { if (m.port) ok(m.port);
      if (m.keep === 'share') { if (m.saved === null) rmSync(passFile, { force: true }); else if (safeStorage.isEncryptionAvailable()) writeFileSync(passFile, safeStorage.encryptString(m.saved)); }
      if (m.powerOff === true) void leaveFor?.();
      if (typeof m.show === 'string') shell.showItemInFolder(m.show);
      if (typeof m.browse === 'string' && /^(https:\/\/|http:\/\/(127\.0\.0\.1|localhost):)/.test(m.browse)) { if (process.env.GAME_MAKER_BROWSED) writeFileSync(process.env.GAME_MAKER_BROWSED, m.browse); /* for tests */ else shell.openExternal(m.browse); }
      if (m.draw) draw(m.job).then((data) => ({ data }), (e) => ({ error: e.message })).then((r) => { if (server.connected) server.send({ drawn: m.draw, ...r }); }); if (m.keyAnswer) { answers.get(m.keyAnswer)?.(m.error); answers.delete(m.keyAnswer); } });
    server.once('error', no);
    server.once('exit', () => {
      no(new Error(tail || 'It closed right away.'));
      if (win && !quitting) { dialog.showErrorBox(NAME, `The app stopped working and has to close. Your games are safe.\n\n${tail}`); app.exit(1); }
    });
  });
}

async function start() {
  Menu.setApplicationMenu(null);
  origin = `http://127.0.0.1:${await startServer()}`;
  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: [`${origin}/*`] }, (d, cb) => cb({ requestHeaders: { ...d.requestHeaders, 'X-Game-Maker-Key': KEY } }));
  session.defaultSession.setPermissionRequestHandler((_w, _p, cb) => cb(false));

  const stateFile = join(data, 'window.json');
  let saved = {}; try { saved = JSON.parse(readFileSync(stateFile, 'utf8')); } catch { /* first start */ }
  win = new BrowserWindow({ width: saved.width ?? 1440, height: saved.height ?? 900, minWidth: 760, minHeight: 520, show: false, title: NAME, backgroundColor: '#17191c',
    icon: join(ROOT, 'desktop', 'icon.ico'), webPreferences: { preload: join(ROOT, 'desktop', 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false } });
  if (saved.maximized) win.maximize();
  win.once('ready-to-show', () => win.show());

  ipcMain.handle('pick-folder', async (e, start, why) => {
    if (e.sender !== win.webContents || !e.senderFrame?.url.startsWith(`${origin}/`)) return null;
    const r = await dialog.showOpenDialog(win, { ...(why === 'program' ? { title: 'Which folder is the program in?', buttonLabel: 'Use this folder' } : why === 'learn' ? { title: 'Which project should be studied?', buttonLabel: 'Learn from this' } : why === 'import' ? { title: 'Which folder is the game in?', buttonLabel: 'Choose this folder' } : { title: 'Where should the game be saved?', buttonLabel: 'Save here' }), defaultPath: existsSync(start) ? start : undefined, properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });

  ipcMain.handle('pick-pictures', async (e) => {
    if (e.sender !== win.webContents || !e.senderFrame?.url.startsWith(`${origin}/`)) return [];
    const r = await dialog.showOpenDialog(win, { title: 'Add pictures', filters: [{ name: 'Pictures', extensions: ['png', 'jpg', 'jpeg'] }], properties: ['openFile', 'multiSelections'] });
    return r.canceled ? [] : r.filePaths;
  });

  const ours = (e) => e.sender === win.webContents && e.senderFrame?.url.startsWith(`${origin}/`);
  // Only a copy from the installer updates itself; one built from the source code is built again instead. (GAME_MAKER_UPDATES: a stand-in on this PC, for tests.)
  const near = /^http:\/\/127\.0\.0\.1:\d+\//.exec(process.env.GAME_MAKER_UPDATES ?? '')?.[0];
  const updates = installed ? updater({ version: app.getVersion(), dir: join(data, 'updates'), changed: (now) => { if (!win.isDestroyed()) win.webContents.send('update', now); }, ...(near ? { feed: process.env.GAME_MAKER_UPDATES, start: near } : {}) }) : null;
  if (updates) { setTimeout(() => void updates.check(), near ? 0 : 10_000); setInterval(() => void updates.check(), 4 * 3_600_000); }
  ipcMain.handle('update', (e) => ours(e) ? updates?.info() ?? { state: 'off', version: app.getVersion(), next: '', percent: null, error: '' } : null);
  ipcMain.handle('check-update', (e) => { if (ours(e)) void updates?.check(); });
  ipcMain.handle('install-update', (e) => { if (ours(e) && updates?.info().state === 'ready') void leave(true); });
  let asked = 0;
  ipcMain.handle('save-key', async (e, key, which) => {
    if (!ours(e) || !Object.hasOwn(keyFiles, which)) return 'Not allowed';
    if (!safeStorage.isEncryptionAvailable()) return 'Windows cannot lock the key on this PC, so it was not saved.';
    const id = ++asked, error = await new Promise((ok) => { answers.set(id, ok); server.send({ newKey: key, id, which }); });
    if (!error) writeFileSync(keyFiles[which], safeStorage.encryptString(key.trim()));
    return error;
  });
  ipcMain.handle('remove-key', (e, which) => { if (ours(e) && Object.hasOwn(keyFiles, which)) { rmSync(keyFiles[which], { force: true }); server.send({ forgetKey: true, which }); } });

  // Roblox pages open in the normal browser; screenshots open in a small window of the app; nothing else opens.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(`${origin}/shots/`) || url.startsWith(`${origin}/pasted/`)) return { action: 'allow', overrideBrowserWindowOptions: { title: NAME, autoHideMenuBar: true, width: 1000, height: 700 } };
    if (url.startsWith('https://www.roblox.com/') || url.startsWith(CREATOR) || LINKS.includes(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(`${origin}/`)) e.preventDefault(); });
  const spelling = session.defaultSession; if (!spelling.getSpellCheckerLanguages().length) spelling.setSpellCheckerLanguages(['en-US']); for (const w of WORDS) spelling.addWordToSpellCheckerDictionary(w);
  win.webContents.on('context-menu', (_e, p) => {
    const t = rightClick(p, { fix: (w) => win.webContents.replaceMisspelling(w), learn: (w) => spelling.addWordToSpellCheckerDictionary(w) });
    if (t.length) Menu.buildFromTemplate(t).popup({ window: win });
  });
  win.webContents.on('before-input-event', (_e, i) => { if (i.type === 'keyDown' && i.key === 'F12') win.webContents.toggleDevTools(); });

  // The page puts the number of things waiting for you in its title: "(2) Game".
  let waiting = null;
  win.on('page-title-updated', (_e, title) => {
    const n = Number(title.match(/^\((\d+)\)/)?.[1] ?? 0);
    if (waiting !== null && n > waiting && !win.isFocused()) {
      win.flashFrame(true);
      const note = new Notification({ title: title.replace(/^\(\d+\) /, ''), body: n === 1 ? 'One thing is waiting for you.' : `${n} things are waiting for you.` });
      note.on('click', () => { if (win.isMinimized()) win.restore(); win.focus(); }); note.show();
    }
    waiting = n;
  });
  win.on('focus', () => win.flashFrame(false));

  win.on('close', (e) => { if (!quitting) { e.preventDefault(); void leave(false); } });
  let leaving = false; leaveFor = () => leave(false, true);
  /** Closes the app. An update that is ready is installed right after, and with again the new version is opened. */
  async function leave(again, off = false) {
    if (quitting || leaving) return; leaving = true;
    try { if (!off && !await mayStop()) return; } finally { leaving = false; }
    quitting = true;
    const b = win.getNormalBounds(); writeFileSync(stateFile, JSON.stringify({ width: b.width, height: b.height, maximized: win.isMaximized() }));
    win.hide();
    const gone = new Promise((r) => server.once('exit', r));
    if (server.exitCode === null) { server.disconnect(); await Promise.race([gone, new Promise((r) => setTimeout(r, 8000))]); }
    server.kill();
    if (off) { // with no waiting time Windows forces nothing, so programs with unsaved work can still ask
      if (process.env.GAME_MAKER_OFF) writeFileSync(process.env.GAME_MAKER_OFF, 'off'); /* for tests */ else await new Promise((ok) => { const p = spawn(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'shutdown.exe'), ['/s', '/t', '0'], { detached: true, stdio: 'ignore', windowsHide: true }); p.once('error', ok); p.once('spawn', () => { p.unref(); ok(); }); });
      return app.exit(0);
    }
    const setup = await updates?.installer().catch(() => null);
    if (setup) await new Promise((ok) => { const p = spawn(setup, ['--updated', '/S', ...(again ? ['--force-run'] : [])], { detached: true, stdio: 'ignore' }); p.once('error', ok); p.once('spawn', () => { p.unref(); ok(); }); });
    app.exit(0);
  }
  async function mayStop() {
    const busy = await fetch(`${origin}/api/busy`, { headers: { 'X-Game-Maker-Key': KEY }, signal: AbortSignal.timeout(2000) }).then((r) => r.json()).then((r) => r.importing ? 'import' : r.busy || (r.release && r.release < Date.now() + 86_400_000 ? { release: r.release } : 0), () => 0);
    if (busy === 'import') {
      const { response } = await dialog.showMessageBox(win, { type: 'question', title: NAME, message: 'A game is being imported', detail: 'Closing now stops it. Your files stay, but you have to start the import again.', buttons: ['Keep importing', 'Close anyway'], defaultId: 0, cancelId: 0, noLink: true });
      return response === 1;
    } else if (busy?.release) {
      const { response } = await dialog.showMessageBox(win, { type: 'question', title: NAME, message: `An update is planned for ${new Date(busy.release).toLocaleString([], { weekday: 'long', hour: 'numeric', minute: '2-digit' })}`, detail: 'It only goes out while the app is open. You can open it again before then.', buttons: ['Close', 'Keep it open'], defaultId: 1, cancelId: 1, noLink: true });
      return response === 0;
    } else if (busy) {
      const { response } = await dialog.showMessageBox(win, { type: 'question', title: NAME, message: 'Agents are still working', detail: 'Closing the app stops them. You can resume their tasks next time.', buttons: ['Stop them and close', 'Keep working'], defaultId: 1, cancelId: 1, noLink: true });
      return response === 0;
    }
    return true;
  }
  await win.loadURL(origin);
}
