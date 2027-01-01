// The desktop app: starts the server as a hidden helper and shows it in the app's own window.
import { app, BrowserWindow, dialog, ipcMain, Menu, Notification, powerMonitor, safeStorage, session, shell } from 'electron';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { draw } from './draw.mjs';
import { trailer } from './trailer.mjs';
import { data, HOME, installed, NAME, ROOT } from './home.mjs';
import { rightClick, WORDS } from './menu.mjs';
import { linkKind } from './links.mjs';
import { changesSince, updater } from './update.mjs';

const KEY = randomBytes(32).toString('hex'); // only this window knows it, so a browser cannot open the app
const keyFiles = { claude: join(data, 'claude-key.bin'), roblox: join(data, 'roblox-key.bin') }, passFile = join(data, 'share-pass.bin'), phoneFile = join(data, 'phone-key.bin'), friendsFile = join(data, 'friends-key.bin'), answers = new Map();
/** Closes the app and turns this PC off. */ let leaveFor = null, /** Closes it to install an update. */ updateNow = null, /** What Update now does. */ installUpdate = null, /** Closes it and opens it again. */ restart = null;
let win = null, server = null, origin = '', quitting = false;

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(start).catch((e) => { dialog.showErrorBox(NAME, `The app could not start.\n\n${e.message}`); app.exit(1); });
}

/** Stands in the window for the moment between the last agent and the installer, or while a backup is brought back. */
const PAGE = (title, about, bar = '') => `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><title>Updating</title><style>:root{color-scheme:dark light}body{margin:0;height:100vh;display:grid;place-content:center;text-align:center;font:16px "Segoe UI",sans-serif;background:#17191c;color:#e8eaed}p{margin:0 24px;color:#a5acb5;overflow-wrap:anywhere}progress{width:320px;margin:18px auto 0}h1{font-size:22px;margin:0 0 8px}@media(prefers-color-scheme:light){body{background:#f1f2f3;color:#1b1e22}p{color:#5b636e}}</style><h1>${title}</h1><p id="p" role="status">${about}</p>${bar}`)}`;
const CLOSING = (next) => PAGE(`Updating${next ? ' to' : ''} Brick Foreman ${next.replace(/[^\w.-]/g, '')}`, next ? 'This window closes, and another one shows while it installs. Then the app opens again.' : 'This window closes, and the app opens again in a few seconds.');
/** While a backup is brought back there is no server yet, so a small window of its own says how far it is. */
let back = null;
function bringingBack(r) {
  if (!back) { const w = new BrowserWindow({ width: 620, height: 260, resizable: false, maximizable: false, title: NAME, backgroundColor: '#17191c', icon: join(ROOT, 'desktop', 'icon.ico'), webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } }); w.on('close', (e) => { if (back) e.preventDefault(); }); back = { w, ready: w.loadURL(PAGE('Bringing your backup back', 'Starting', '<progress id="b" aria-label="Progress"></progress>')).catch(() => {}) }; }
  const { w, ready } = back; void ready.then(() => w.isDestroyed() ? null : w.webContents.executeJavaScript(`{const r=${JSON.stringify({ doing: String(r.doing), done: Number(r.done), total: Number(r.total) })},b=document.getElementById('b');document.getElementById('p').textContent=r.doing;if(r.total){b.max=r.total;b.value=Math.min(r.done,r.total)}else b.removeAttribute('value')}`)).catch(() => {});
}
function startServer() {
  const log = join(data, 'app.log'); writeFileSync(log, '');
  server = spawn(process.execPath, [join(ROOT, 'server', 'index.ts')], {
    cwd: HOME, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', GAME_MAKER_HOME: HOME, GAME_MAKER_PORT: '0', GAME_MAKER_KEY: KEY },
  });
  // The owner's API keys, if there are any: only this Windows user can unlock the files.
  for (const [which, f] of [...Object.entries(keyFiles), ['phone', phoneFile], ['friends', friendsFile], ['share', passFile]]) { let savedKey = ''; try { savedKey = safeStorage.decryptString(readFileSync(f)); } catch { /* none, or made by another user */ } server.send({ savedKey, which }); }
  let tail = '';
  for (const s of [server.stdout, server.stderr]) s.on('data', (d) => { tail = (tail + d).slice(-1500); appendFileSync(log, d); });
  return new Promise((ok, no) => {
    server.on('message', (m) => { if (m.port) ok(m.port); if (m.restoring) bringingBack(m.restoring); if (m.restart === true) void restart?.();
      if (m.keep === 'phone' && typeof m.saved === 'string' && safeStorage.isEncryptionAvailable()) writeFileSync(phoneFile, safeStorage.encryptString(m.saved));
      if (m.keep === 'friends' && typeof m.saved === 'string' && safeStorage.isEncryptionAvailable()) writeFileSync(friendsFile, safeStorage.encryptString(m.saved));
      if (m.keep === 'share') { if (m.saved === null) rmSync(passFile, { force: true }); else if (safeStorage.isEncryptionAvailable()) writeFileSync(passFile, safeStorage.encryptString(m.saved)); }
      if (m.powerOff === true) void leaveFor?.();
      if (m.front && server.connected) server.send({ front: m.front, on: !!win && !win.isDestroyed() && win.isFocused() && powerMonitor.getSystemIdleTime() < 120 }); // is the owner looking at the app?
      if (m.updateNow === true) void updateNow?.(); if (m.installUpdate === true) void installUpdate?.(); // the owner pressed Update now on their phone
      if (m.note) { if (process.env.GAME_MAKER_NOTED) writeFileSync(process.env.GAME_MAKER_NOTED, JSON.stringify(m.note)); /* for tests */ else { const w = BrowserWindow.getAllWindows()[0], n = new Notification({ title: String(m.note.title), body: String(m.note.body) }); n.on('click', () => { if (!w || w.isDestroyed()) return; if (w.isMinimized()) w.restore(); w.show(); w.focus(); }); n.show(); if (w && !w.isDestroyed() && !w.isFocused()) w.flashFrame(true); } }
      if (typeof m.show === 'string') shell.showItemInFolder(m.show);
      if (typeof m.browse === 'string' && /^(https:\/\/|http:\/\/(127\.0\.0\.1|localhost):)/.test(m.browse)) { if (process.env.GAME_MAKER_BROWSED) writeFileSync(process.env.GAME_MAKER_BROWSED, m.browse); /* for tests */ else shell.openExternal(m.browse); }
      if (m.trailer) trailer(m.job).then((made) => ({ made }), (e) => ({ error: e.message })).then((r) => { if (server.connected) server.send({ joined: m.trailer, ...r }); });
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
  win.once('ready-to-show', () => { win.show(); if (back) { const { w } = back; back = null; w.destroy(); } });

  ipcMain.handle('pick-folder', async (e, start, why) => {
    if (e.sender !== win.webContents || !e.senderFrame?.url.startsWith(`${origin}/`)) return null;
    const r = await dialog.showOpenDialog(win, { ...(why === 'program' ? { title: 'Which folder is the program in?', buttonLabel: 'Use this folder' } : why === 'learn' ? { title: 'Which project should be studied?', buttonLabel: 'Learn from this' } : why === 'local' ? { title: 'Which folder are llama.cpp and the model in?', buttonLabel: 'Use this folder' } : why === 'backup' ? { title: 'Where should the backups go?', buttonLabel: 'Back up here' } : why === 'import' ? { title: 'Which folder is the game in?', buttonLabel: 'Choose this folder' } : { title: 'Where should the game be saved?', buttonLabel: 'Save here' }), defaultPath: existsSync(start) ? start : undefined, properties: ['openDirectory', 'createDirectory'] });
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
  const updates = installed ? updater({ version: app.getVersion(), dir: join(data, 'updates'), changed: (now) => { if (!win.isDestroyed()) win.webContents.send('update', now); tellNewer(); }, ...(near ? { feed: process.env.GAME_MAKER_UPDATES, start: near } : {}) }) : null;
  if (updates) { setTimeout(() => void updates.check(), near ? 0 : 10_000); setInterval(() => void updates.check(), 4 * 3_600_000); }
  // A copy built from the source code never downloads anything, but a build that was made while it was open waits beside it (start.mjs puts it in place).
  const notes = (dir) => { try { return readFileSync(join(dir, 'CHANGELOG.md'), 'utf8'); } catch { return ''; } }, changes = () => { const text = beside && changesSince(notes(ROOT), notes(beside)); return text ? [{ version: 'build', text }] : []; };
  /** The server tells the owner's phone that a newer version is ready. */
  function tellNewer() { if (!server.connected) return; const u = updates?.info(); server.send({ newer: u ? u.state === 'ready' ? { next: u.next } : null : built() ? { next: built(), local: true } : null }); }
  const beside = !installed && app.isPackaged ? join(dirname(ROOT), 'next') : '', built = () => { try { return beside ? String(statSync(beside).mtimeMs) : ''; } catch { return ''; } }, local = () => ({ state: built() ? 'ready' : 'off', local: true, version: app.getVersion(), next: built(), percent: null, error: '', news: changes() });
  if (beside) { let last = built(); setInterval(() => { const now = built(); if (now !== last && !quitting && !win.isDestroyed()) { last = now; win.webContents.send('update', local()); tellNewer(); } }, 10_000); }
  ipcMain.handle('update', (e) => ours(e) ? updates?.info() ?? (beside ? local() : null) ?? { state: 'off', version: app.getVersion(), next: '', percent: null, error: '', news: [] } : null);
  ipcMain.handle('check-update', (e) => { if (ours(e)) void updates?.check(); });
  // The server lets everybody finish their step first and then says updateNow. A damaged installer shows before anybody is paused for it.
  installUpdate = async () => { if ((built() || updates?.info().state === 'ready' && await updates.installer()) && server.connected) server.send({ update: true }); };
  ipcMain.handle('install-update', async (e) => { if (ours(e)) await installUpdate(); });
  tellNewer();
  let asked = 0;
  ipcMain.handle('save-key', async (e, key, which) => {
    if (!ours(e) || !Object.hasOwn(keyFiles, which)) return 'Not allowed';
    if (!safeStorage.isEncryptionAvailable()) return 'Windows cannot lock the key on this PC, so it was not saved.';
    const id = ++asked, error = await new Promise((ok) => { answers.set(id, ok); server.send({ newKey: key, id, which }); });
    if (!error) writeFileSync(keyFiles[which], safeStorage.encryptString(key.trim()));
    return error;
  });
  ipcMain.handle('remove-key', (e, which) => { if (ours(e) && Object.hasOwn(keyFiles, which)) { rmSync(keyFiles[which], { force: true }); server.send({ forgetKey: true, which }); } });

  // Screenshots open in a small window of the app, web pages in the normal browser, and nothing else opens.
  let asking = false;
  const outside = async (url) => {
    const kind = linkKind(url); if (kind === 'open') return void shell.openExternal(url); if (kind === 'no' || asking) return; asking = true;
    try { const a = await dialog.showMessageBox(win, { type: 'question', title: NAME, message: `Open ${new URL(url).hostname} in your browser?`, detail: new URL(url).href, buttons: ['Open', 'Cancel'], defaultId: 0, cancelId: 1, noLink: true }); if (a.response === 0) await shell.openExternal(url); } finally { asking = false; }
  };
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(`${origin}/shots/`) || url.startsWith(`${origin}/pasted/`)) return { action: 'allow', overrideBrowserWindowOptions: { title: NAME, autoHideMenuBar: true, width: 1000, height: 700 } };
    void outside(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(`${origin}/`)) e.preventDefault(); });
  const spelling = session.defaultSession; if (!spelling.getSpellCheckerLanguages().length) spelling.setSpellCheckerLanguages(['en-US']); for (const w of WORDS) spelling.addWordToSpellCheckerDictionary(w);
  const withMenu = (w) => w.webContents.on('context-menu', (_e, p) => {
    const t = rightClick(p, { fix: (x) => w.webContents.replaceMisspelling(x), learn: (x) => spelling.addWordToSpellCheckerDictionary(x), picture: () => w.webContents.copyImageAt(p.x, p.y) });
    if (t.length) Menu.buildFromTemplate(t).popup({ window: w });
  });
  withMenu(win); win.webContents.on('did-create-window', withMenu); // also in the small windows that show one picture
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
  let leaving = false; leaveFor = () => leave(false, true); updateNow = () => leave(true); restart = () => leave(true, false, true);
  /** Closes the app. An update that is ready is installed right after. With again everybody is paused already; the installer shows its window and opens the new version. */
  async function leave(again, off = false, plain = false) {
    if (quitting || leaving) return; leaving = true;
    try { if (!off && !again && !await mayStop()) return; } finally { leaving = false; }
    quitting = true;
    const b = win.getNormalBounds(); writeFileSync(stateFile, JSON.stringify({ width: b.width, height: b.height, maximized: win.isMaximized() }));
    if (again) void win.loadURL(plain ? PAGE('Closing', 'This window closes. A small one shows while your backup is brought back, and then the app opens again.') : CLOSING(updates?.info().next ?? '')).catch(() => {}); else win.hide(); // the page has no server from here on
    const gone = new Promise((r) => server.once('exit', r));
    if (server.exitCode === null) { server.disconnect(); await Promise.race([gone, new Promise((r) => setTimeout(r, 8000))]); }
    server.kill();
    if (off) { // with no waiting time Windows forces nothing, so programs with unsaved work can still ask
      if (process.env.GAME_MAKER_OFF) writeFileSync(process.env.GAME_MAKER_OFF, 'off'); /* for tests */ else await new Promise((ok) => { const p = spawn(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'shutdown.exe'), ['/s', '/t', '0'], { detached: true, stdio: 'ignore', windowsHide: true }); p.once('error', ok); p.once('spawn', () => { p.unref(); ok(); }); });
      return app.exit(0);
    }
    const setup = plain ? null : await updates?.installer().catch(() => null);
    const runs = !!setup && await new Promise((ok) => { const p = spawn(setup, again ? ['--updated', '--force-run'] : ['--updated', '/S'], { detached: true, stdio: 'ignore' }); p.once('error', () => ok(false)); p.once('spawn', () => { p.unref(); ok(true); }); });
    if (runs && again) await new Promise((r) => setTimeout(r, 2500)); // until the installer's window is there; it waits for this one
    else if (runs) { new Notification({ title: `Installing Brick Foreman ${updates.info().next}`, body: 'You can open the app again in about a minute.' }).show(); await new Promise((r) => setTimeout(r, 1000)); }
    if (again && !runs) app.relaunch();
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
