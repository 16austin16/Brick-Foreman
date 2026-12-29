// Saves, restarts with, and removes a made-up API key in the built .exe. Anthropic is a stand-in. Usage: node test/key-smoke.mjs <empty scratch folder>
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
const home = process.argv[2], exe = join(import.meta.dirname, '..', 'app', 'Brick Foreman-win32-x64', 'Brick Foreman.exe'), P = 9378, KEY = 'sk-ant-api03-made-up-for-this-test-42';
mkdirSync(home, { recursive: true });
const api = createServer((q, r) => { r.writeHead(q.headers['x-api-key'] === KEY ? 200 : 401); r.end('{}'); }); await new Promise((r) => api.listen(0, '127.0.0.1', r));
const env = { ...process.env, GAME_MAKER_HOME: home, GAME_MAKER_CLAUDE: join(home, 'none.exe'), GAME_MAKER_KEY_CHECK: `http://127.0.0.1:${api.address().port}`, GAME_MAKER_STUDIO_PORT: '4877' }; delete env.ELECTRON_RUN_AS_NODE;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function open() {
  const p = spawn(exe, [`--remote-debugging-port=${P}`], { env, stdio: 'ignore' }); let done = false, page; p.on('exit', () => { done = true; });
  for (let i = 0; i < 80 && !page; i++) { await wait(250); page = (await fetch(`http://127.0.0.1:${P}/json`).then((r) => r.json()).catch(() => [])).find((x) => x.type === 'page' && x.url.startsWith('http://127')); }
  if (!page) throw new Error('no window'); const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; }); let n = 0;
  const cdp = (method, params) => new Promise((ok) => { const id = ++n, l = (e) => { const m = JSON.parse(e.data); if (m.id === id) { ws.removeEventListener('message', l); ok(m.result); } }; ws.addEventListener('message', l); ws.send(JSON.stringify({ id, method, params })); });
  const js = async (expression) => { const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); return r.exceptionDetails ? `ERROR ${r.exceptionDetails.exception?.description}` : r.result.value; };
  const shot = async (f) => writeFileSync(join(home, f), Buffer.from((await cdp('Page.captureScreenshot', {})).data, 'base64'));
  for (let i = 0; i < 40 && !(await js(`!!document.querySelector('h1')`)); i++) await wait(150); await wait(800);
  return { js, shot, close: async () => { execFileSync('taskkill', ['/PID', String(p.pid)]); for (let i = 0; i < 50 && !done; i++) await wait(200); return done; } };
}
const state = (a) => a.js(`fetch('/api/auth').then(r=>r.json()).then(r=>[r.claude.mode,r.claude.state,'saved key: '+r.claude.hasKey].join(', '))`), text = (a, sel) => a.js(`document.querySelector('${sel}')?.innerText.replace(/\\s+/g,' ')`);
const type = async (a, key) => { await a.js(`(()=>{const i=document.querySelector('#key');Object.getOwnPropertyDescriptor(Object.getPrototypeOf(i),'value').set.call(i,${JSON.stringify(key)});i.dispatchEvent(new Event('input',{bubbles:true}))})()`); await wait(150); await a.js(`document.querySelector('.key-form button').click()`); await wait(1200); };
let a = await open(); console.log('without Claude Code:', await state(a), '|', await text(a, '.acct')); await a.shot('welcome.png');
await a.js(`[...document.querySelectorAll('.acct button')].find(b=>/API key instead/.test(b.textContent)).click()`); await wait(200); await type(a, 'hello'); console.log('nonsense:', await text(a, '.key-form .error'));
await type(a, 'sk-ant-api03-another-made-up-key'); console.log('wrong key:', await text(a, '.key-form .error'), '| saved:', existsSync(join(home, 'data/claude-key.bin'))); await a.shot('key.png');
await type(a, KEY); console.log('right key:', await state(a), '|', await text(a, '.acct')); console.log('closed:', await a.close());
const files = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? files(join(d, e.name)) : [join(d, e.name)]);
console.log('key readable in any saved file:', files(join(home, 'data')).filter((f) => statSync(f).size < 2e7 && readFileSync(f).includes(KEY)).map((f) => f.slice(home.length)).join() || 'no', '| locked file:', existsSync(join(home, 'data/claude-key.bin')));
a = await open(); console.log('after a restart:', await state(a)); await a.js(`[...document.querySelectorAll('.welcome button')].find(b=>/^Start with/.test(b.textContent)).click()`); await wait(700); await a.js(`location.hash='settings'`); await wait(500); console.log('settings:', await text(a, '.claude-acct')); await a.shot('settings.png');
await a.js(`[...document.querySelectorAll('.claude-acct button')].find(b=>b.textContent==='Remove key').click()`); await wait(800); console.log('after removing:', await state(a), '| file left:', existsSync(join(home, 'data/claude-key.bin'))); await a.shot('removed.png');
console.log('closed:', await a.close()); process.exit(0);
