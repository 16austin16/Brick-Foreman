// Starting Vertex Forge when a modeler needs it. The starter and the program are made up; both stay on this PC.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { hiddenVfTools, makeGate } from '../server/gate.ts';
import { vertexForge } from '../server/vforge.ts';

const root = mkdtempSync(join(tmpdir(), 'vf-')), forge = join(homedir(), '.vertex-forge'), tokens: string[] = []; mkdirSync(forge, { recursive: true });
const servers: Server[] = []; after(() => { for (const s of servers) s.close(); rmSync(root, { recursive: true, force: true }); for (const t of tokens) rmSync(t, { force: true }); });
/** A free port, and a program that can be started on it. */
async function setup(name: string, starter: string | null) {
  const probe = createServer().listen(0, '127.0.0.1'); await new Promise((ok) => probe.once('listening', ok)); const port = (probe.address() as any).port as number; await new Promise((ok) => probe.close(ok));
  const calls: string[] = [], dir = join(root, name); mkdirSync(dir); if (starter) writeFileSync(join(dir, 'launch.mjs'), starter);
  let starts = 0; (globalThis as any)[name] = async () => { starts++; await start(); };
  const start = async () => { const token = join(forge, `bridge-${port}.token`); tokens.push(token); writeFileSync(token, 't'); const s = createServer(async (q, r) => { let b = ''; for await (const c of q) b += c; if (q.url === '/rpc') calls.push(JSON.parse(b).method); r.end(JSON.stringify({ result: q.url === '/rpc' && JSON.parse(b).method === 'instance_create' ? { instance_id: `tab${calls.length}` } : { objects: [] } })); }).listen(port, '127.0.0.1'); servers.push(s); await new Promise((ok) => s.once('listening', ok)); };
  return { vf: vertexForge(port, () => join(dir, 'index.mjs')), calls, start, starts: () => starts };
}

test('a closed Vertex Forge is started once for all modelers, and an open one is used as it is', async () => {
  const x = await setup('startsOne', `let s; export const ensureApp = () => s ??= globalThis.startsOne().then(() => null);`);
  const tabs = await Promise.all([x.vf.openTab('A'), x.vf.openTab('B')]); assert.equal(new Set(tabs).size, 2); assert.equal(x.starts(), 1); await x.vf.openTab('C'); assert.equal(x.starts(), 1);
  const y = await setup('isOpen', `export const ensureApp = () => { throw new Error('should not start'); };`); await y.start(); assert.ok(await y.vf.openTab('A'));
});
test('when it cannot start by itself, the owner reads what to do', async () => {
  await assert.rejects((await setup('older', null)).vf.openTab('A'), /not open\. Start it, then press Resume/);
  await assert.rejects((await setup('off', `export const ensureApp = async () => 'Starting it automatically is turned off (Settings).';`)).vf.openTab('A'), /turned off in its settings/);
  await assert.rejects((await setup('broken', `export const ensureApp = async () => { throw new Error('x'); };`)).vf.openTab('A'), /could not be started\. Open it yourself/);
  await assert.rejects(vertexForge(1).openTab('A'), /not open/);
});
test('agents cannot open or hide its window', () => {
  assert.ok(hiddenVfTools(join(root, 'none.mjs')).includes('mcp__vertex-forge__app_window')); assert.equal(makeGate(root, { write: true, vfTab: 't' })('mcp__vertex-forge__app_window', { show: true }).allow, false);
});
