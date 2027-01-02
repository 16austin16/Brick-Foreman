// Lets the app's own window close itself to turn the PC off, with a file in place of the real command. Usage: node test/off-smoke.mjs <empty folder>
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { openDb } from '../server/db.ts';
const home = process.argv[2], root = join(import.meta.dirname, '..'), exe = join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), off = join(home, 'off.txt'), P = 9378, wait = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(join(home, 'data'), { recursive: true }); const db = openDb(join(home, 'data', 'maker.db')); db.run(`INSERT INTO games(name, path, created) VALUES('Off', ?, 1)`, home); db.run('INSERT INTO releases(game_id, plan) VALUES(1, ?)', JSON.stringify({ at: Date.now() + 36e5, publish: false, restart: 'all', minutes: 0, every: 0 })); db.close();
const env = { ...process.env, GAME_MAKER_HOME: home, GAME_MAKER_OFF: off }; delete env.ELECTRON_RUN_AS_NODE; const p = spawn(exe, [root, `--remote-debugging-port=${P}`], { env, stdio: 'ignore' }); let code; p.on('exit', (c) => { code = c; });
let page; for (let i = 0; i < 80 && !page; i++) { await wait(250); page = (await fetch(`http://127.0.0.1:${P}/json`).then((r) => r.json()).catch(() => [])).find((x) => x.type === 'page' && x.url.startsWith('http://127')); } if (!page) { console.log('no window', code); p.kill(); process.exit(1); }
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; }); let n = 0;
const js = (expression) => new Promise((ok) => { const id = ++n, l = (e) => { const m = JSON.parse(e.data); if (m.id === id) { ws.removeEventListener('message', l); ok(m.result?.result?.value); } }; ws.addEventListener('message', l); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } })); });
const post = (path, b) => js(`fetch('/api${path}',{method:'POST',headers:{'Content-Type':'application/json'},body:'${JSON.stringify(b)}'}).then(r=>r.text())`); await wait(800);
const set = JSON.parse(await post('/settings', { stopAt: { gemini: 70 }, share: { claude: { week: 80 } } })), saved = set.stopAt?.gemini === 70 && set.share?.claude.week === 80; console.log('settings are saved:', saved);
console.log('while something is planned:', await post('/poweroff', { on: true })); await wait(1500); console.log('still open:', code === undefined && !existsSync(off)); await post('/games/1/release', { cancel: true }); for (let i = 0; i < 80 && code === undefined; i++) await wait(200);
const good = saved && code === 0 && existsSync(off); console.log('settings saved, closed itself and asked for the shutdown:', good); if (code === undefined) p.kill(); process.exit(good ? 0 : 1);
