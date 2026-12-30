// Starts the built .exe with an empty scratch folder and checks it from the outside. Usage: node test/app-smoke.mjs <scratch folder>
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
const home = process.argv[2], exe = process.env.SMOKE_EXE ?? join(import.meta.dirname, '..', 'app', 'Brick Foreman-win32-x64', 'Brick Foreman.exe');
mkdirSync(home, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), P = 9377, t0 = Date.now();
const env = { ...process.env, GAME_MAKER_HOME: home }; delete env.ELECTRON_RUN_AS_NODE;
const fake = join(home, 'claude.cmd'); // --fake-sign-in: never opens the real sign-in page
if (process.argv.includes('--fake-sign-in')) { env.GAME_MAKER_CLAUDE = fake; writeFileSync(fake, '@echo off\r\nif "%1"=="--version" echo 2.1.400 (Claude Code)\r\nif "%2"=="status" (if exist "%~dp0in" (echo {"loggedIn":true}) else (echo {"loggedIn":false}))\r\nif "%1"=="" (title Stand-in Claude Code& echo Stand-in sign-in window& %SystemRoot%\\System32\\timeout.exe /t 5 && echo x>"%~dp0in")\r\nexit\r\n'); }
const p = spawn(exe, [`--remote-debugging-port=${P}`], { env, stdio: 'ignore' }); let code; p.on('exit', (c) => { code = c; });
let page; for (let i = 0; i < 80 && !page; i++) { await wait(250); page = (await fetch(`http://127.0.0.1:${P}/json`).then((r) => r.json()).catch(() => [])).find((x) => x.type === 'page' && x.url.startsWith('http://127')); }
if (!page) { console.log('no window', code, existsSync(join(home, 'data/app.log')) && readFileSync(join(home, 'data/app.log'), 'utf8')); process.exit(1); }
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
let n = 0; const cdp = (method, params = {}) => new Promise((ok) => { const id = ++n; const l = (e) => { const m = JSON.parse(e.data); if (m.id === id) { ws.removeEventListener('message', l); ok(m.result); } }; ws.addEventListener('message', l); ws.send(JSON.stringify({ id, method, params })); });
const js = async (expression) => { const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); return r.exceptionDetails ? `ERROR ${r.exceptionDetails.exception?.description}` : r.result.value; };
const shot = async (f) => writeFileSync(join(home, f), Buffer.from((await cdp('Page.captureScreenshot')).data, 'base64'));
for (let i = 0; i < 40 && !(await js(`!!document.querySelector('h1')`)); i++) await wait(150);
console.log('window ready after', Date.now() - t0, 'ms:', await js('document.querySelector("h1")?.innerText'));
const origin = new URL(page.url).origin;
console.log('a browser gets:', (await fetch(origin)).status, 'and for data:', (await fetch(`${origin}/api/games`)).status, '| node in page:', await js('typeof require + typeof process'));
await wait(600); console.log('first start:', (await js(`document.querySelector('.welcome')?.innerText ?? 'NO WELCOME SCREEN'`)).replace(/\s+/g, ' ')); await shot('welcome.png');
await js(`[...document.querySelectorAll('.welcome button')].find(b=>/^Start with|^Skip/.test(b.textContent)).click()`); for (let i = 0; i < 40 && !(await js(`!!document.querySelector('#name')`)); i++) await wait(150);
const set = (sel, v) => js(`(()=>{const i=document.querySelector(${JSON.stringify(sel)});Object.getOwnPropertyDescriptor(Object.getPrototypeOf(i),'value').set.call(i,${JSON.stringify(v)});i.dispatchEvent(new Event('input',{bubbles:true}))})()`);
await set('#name', 'Smoke Test'); await set('#about', 'Reply with just: ready'); mkdirSync(join(home, 'my place'), { recursive: true }); await set('#folder', join(home, 'my place')); await wait(300); await shot('new-game.png');
console.log('folder picker available:', await js('typeof window.desktop?.pickFolder'));
await js(`document.querySelector('form button.primary').click()`); for (let i = 0; i < 40 && !(await js(`!!document.querySelector('.msg.user')`)); i++) await wait(150);
console.log('new game:', await js(`document.querySelector('.error')?.innerText ?? document.querySelector('.msg.user')?.innerText`), '| saved:', existsSync(join(home, 'my place', 'smoke-test', 'default.project.json')));
await shot('chat.png');
await js(`location.hash='roblox'`); for (let i = 0; i < 40 && !(await js(`!!document.querySelector('#rk')`)); i++) await wait(150);
console.log('roblox page:', await js(`document.querySelector('.rpage h1')?.innerText`), '| a made-up key:', await js(`window.desktop.saveKey('made-up-key-that-is-long-enough','roblox')`), '| kept:', existsSync(join(home, 'data', 'roblox-key.bin'))); await shot('roblox.png');
console.log('orchestrator says:', await js(`(async()=>{const u=(await(await fetch('/api/games')).json())[0].id;for(let k=0;k<120;k++){await new Promise(r=>setTimeout(r,300));const s=await(await fetch('/api/games/'+u)).json();if(!s.leadBusy)return s.messages.at(-1).text}return 'no answer'})()`));
if (process.argv.includes('--fake-sign-in')) {
  const bar = () => js(`document.querySelector('.signin')?.innerText ?? '(no message)'`);
  console.log('sign-in bar:', await bar()); await shot('signin.png'); await js(`document.querySelector('.signin button').click()`); await wait(2500);
  console.log('after pressing:', await bar(), '| window:', execFileSync('powershell.exe', ['-NoProfile', '-Command', "(Get-Process | Where-Object MainWindowTitle -like '*Stand-in Claude Code*').MainWindowTitle"], { encoding: 'utf8' }).trim() || 'NOT VISIBLE');
  for (let i = 0; i < 40 && (await bar()) !== '(no message)'; i++) await wait(250); console.log('after signing in:', await bar());
}
await js(`location.hash='trends'`); for (let i = 0; i < 60 && !(await js(`document.querySelectorAll('.trend tbody tr').length||!!document.querySelector('.error')`)); i++) await wait(200);
console.log('trending rows:', await js(`document.querySelectorAll('.trend tbody tr').length`)); await wait(1200); await shot('trends.png');
const second = spawn(exe, [], { env, stdio: 'ignore' }); console.log('second start exits by itself:', await Promise.race([new Promise((r) => second.on('exit', () => r(true))), wait(6000).then(() => { second.kill(); return false; })]));
execFileSync('taskkill', ['/PID', String(p.pid)]); // the same as pressing the window's X
for (let i = 0; i < 50 && code === undefined; i++) await wait(200);
console.log('closed cleanly:', code === 0, '| server gone:', await fetch(origin).then(() => false, () => true));
if (code === undefined) p.kill(); process.exit(0);
