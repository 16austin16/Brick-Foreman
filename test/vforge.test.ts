// Starting Vertex Forge when a modeler needs it. The starter and the program are made up; both stay on this PC.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { hiddenVfTools, makeGate, vfDoesMany, VF_LOOK } from '../server/gate.ts';
import { vertexForge } from '../server/vforge.ts';

const root = mkdtempSync(join(tmpdir(), 'vf-')), forge = join(homedir(), '.vertex-forge'), tokens: string[] = []; mkdirSync(forge, { recursive: true });
const servers: Server[] = []; after(() => { for (const s of servers) s.close(); rmSync(root, { recursive: true, force: true }); for (const t of tokens) rmSync(t, { force: true }); });
/** A free port, and a program that can be started on it. */
async function setup(name: string, starter: string | null) {
  const probe = createServer().listen(0, '127.0.0.1'); await new Promise((ok) => probe.once('listening', ok)); const port = (probe.address() as any).port as number; await new Promise((ok) => probe.close(ok));
  const calls: string[] = [], dir = join(root, name); mkdirSync(dir); if (starter) writeFileSync(join(dir, 'launch.mjs'), starter);
  let starts = 0; (globalThis as any)[name] = async () => { starts++; await start(); };
  const start = async () => { const token = join(forge, `bridge-${port}.token`); tokens.push(token); writeFileSync(token, 't'); const s = createServer(async (q, r) => { let b = ''; for await (const c of q) b += c; if (q.url === '/rpc') calls.push(JSON.parse(b).method); r.end(JSON.stringify({ result: q.url === '/rpc' && JSON.parse(b).method === 'instance_create' ? { instance_id: `tab${calls.length}` } : { objects: [] } })); }).listen(port, '127.0.0.1'); servers.push(s); await new Promise((ok) => s.once('listening', ok)); };
  return { vf: vertexForge(port, () => join(dir, 'index.mjs')), calls, port, start, starts: () => starts };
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
test('the tools that do many things at once only reach files of the project, whatever the setting is called', () => {
  const p = join(root, 'game'), pics = join(root, 'pics'); mkdirSync(p); mkdirSync(pics); const gate = makeGate(p, { write: true, vfTab: 't', read: [pics] }), ask = (n: string, i: any) => gate(`mcp__vertex-forge__${n}`, i), ok = (n: string, i: any) => ask(n, i).allow, out = 'C:/Windows/x.png';
  for (const k of ['texture_path', 'normal_path', 'spec_path', 'some_new_path', 'out_dir', 'file']) { assert.equal(ok('material_set', { [k]: out }), false, k); const v = ask('material_set', { [k]: 'a.png' }); assert.ok(v.allow && v.input![k] === join(p, 'a.png') && v.input!.instance_id === 't', k); }
  assert.ok(ok('view_save', { name: 'a', photo_path: join(pics, 'car.jpg') }), 'a picture the owner gave'); assert.equal(ok('view_save', { name: 'a', photo_path: out }), false); assert.equal(ok('material_set', { texture_path: join(pics, 'car.jpg') }), false);
  assert.ok(ok('render_views', { views: ['-z'], save_dir: 'Assets/Images' })); assert.equal(ok('render_views', { views: ['-z'], save_dir: 'C:/Windows' }), false);
  assert.ok(ok('batch', { steps: [{ tool: 'create_box', params: { size: [1, 1, 1] } }, { tool: 'render_views', params: { views: ['-z'] } }] })); for (const steps of [[{ tool: 'set_material', params: { texture_path: 'a.png' } }], [{ tool: 'execute_js' }], [{ tool: 'fivem_info' }], [{}], [null], 'x', undefined]) assert.equal(ok('batch', { steps }), false, JSON.stringify(steps));
  assert.ok(ok('car_blueprint_load', { data_url: 'data:image/png;base64,AA', path: undefined })); assert.equal(ok('car_blueprint_load', { data_url: 'https://example.com/a.png' }), false); assert.equal(ok('uv_place', { placements: [{ object: 'a', image: { path: out } }] }), false);
  // The step that is in the way is named, and an agent does not have to say again which file its scene is.
  const why = (n: string, i: any) => { const v = ask(n, i); return v.allow ? '' : v.reason; }; assert.match(why('batch', { steps: [{ tool: 'create_box' }, { tool: 'view_save', params: { name: 'a', photo_path: 'a.jpg' } }] }), /Step 2 \(view_save\).*"photo_path"/); assert.match(why('material_set', { texture_path: join(pics, 'car.jpg') }), /copy of that picture/);
  assert.ok(ok('batch', { steps: [{ tool: 'collection_delete', params: { collection: 'a' } }] })); assert.ok(ok('collection_delete', { collection: 'a' })); assert.equal(ok('create_light', {}), false); assert.match(why('create_light', {}), /step of batch/); assert.ok(ok('batch', { job: 'b3' }) && ok('batch', { job: 'b3', cancel: true })); assert.equal(ok('batch', { job: 'b3', steps: [{ tool: 'execute_js' }] }), false);
  assert.ok(ok('lay_patch', { on: 'Body', center: [0, 1, 0], material: { name: 'Rust', color: '#8a4a20' } })); assert.equal(ok('lay_patch', { on: 'Body', material: { texture_path: out } }), false);
  assert.match(why('save_project', {}), /Give path/); assert.ok(ok('save_project', { path: 'Assets/Source/a.vforge' })); const again = ask('save_project', {}); assert.ok(again.allow && again.input!.path === join(p, 'Assets', 'Source', 'a.vforge')); assert.equal(ok('export', {}), false);
  const look = makeGate(p, { write: false, vfTab: 't', vfTools: VF_LOOK }), sees = (n: string, i: any) => look(`mcp__vertex-forge__${n}`, i).allow; assert.ok(sees('render_views', { views: ['-z'] }) && sees('measure', {}) && sees('check_model', {}) && sees('view_list', {})); for (const [n, i] of [['render_views', { views: ['-z'], save_dir: 'a' }], ['batch', { steps: [] }], ['smooth_area', {}], ['view_save', { name: 'a' }]] as const) assert.equal(sees(n, i), false, n);
  const at = join(root, 'installed'); mkdirSync(at); const has = (l: string[]) => { writeFileSync(join(at, 'commands.json'), JSON.stringify(l.map((name) => ({ name })))); return vfDoesMany(join(at, 'index.mjs')); }; assert.equal(has(['render_view']), false); assert.equal(has(['batch', 'measure', 'check_model', 'render_views']), true); assert.equal(vfDoesMany(join(root, 'none.mjs')), false);
  has(['batch', 'fivem_info']); const hidden = hiddenVfTools(join(at, 'index.mjs')); assert.ok(hidden.includes('mcp__vertex-forge__fivem_info') && !hidden.includes('mcp__vertex-forge__batch')); assert.ok(hiddenVfTools(join(at, 'index.mjs'), VF_LOOK).includes('mcp__vertex-forge__batch'));
});
test('a tab that Vertex Forge opened again after a restart is used on, and an empty one never replaces kept work', async () => {
  const x = await setup('again', null), seen: string[] = []; let say = ''; const token = join(forge, `bridge-${x.port}.token`); tokens.push(token); writeFileSync(token, 't');
  const s = createServer(async (q, r) => { let b = ''; for await (const c of q) b += c; const m = JSON.parse(b); seen.push(m.params.command ?? m.method); const e = say; say = ''; r.end(JSON.stringify(e ? { error: `Error: Vertex Forge was restarted, so the tab "A" was opened again with ${e}. This call was not carried out.` } : { result: {} })); }).listen(x.port, '127.0.0.1'); servers.push(s); await new Promise((ok) => s.once('listening', ok));
  say = 'its last auto-save (1 minute ago, 3 objects)'; await x.vf.closeTab('t', 'a'); assert.deepEqual(seen.splice(0), ['batch', 'save_project', 'instance_close']);
  say = 'an empty scene: nothing of it had been saved'; await assert.rejects(x.vf.closeTab('t', 'a'), /had not saved this tab/); assert.deepEqual(seen.splice(0), ['batch', 'instance_close'], 'the empty scene is not saved over it');
});
test('a long batch is stopped before its tab is saved and closed', async () => {
  const x = await setup('long', null), seen: any[] = [], token = join(forge, `bridge-${x.port}.token`); tokens.push(token); writeFileSync(token, 't');
  const s = createServer(async (q, r) => { let b = ''; for await (const c of q) b += c; const m = JSON.parse(b), job = m.params.params?.job; seen.push(job ? m.params.params : m.params.command ?? m.method); r.end(JSON.stringify(job === '-' ? { error: 'Error: No batch -. There are: b1, b2\n    at runBatch' } : { result: {} })); }).listen(x.port, '127.0.0.1'); servers.push(s); await new Promise((ok) => s.once('listening', ok));
  await x.vf.closeTab('t', 'a'); assert.deepEqual(seen, [{ job: '-' }, { job: 'b2', cancel: true }, 'save_project', 'instance_close']);
});
test('agents cannot open or hide its window', () => {
  assert.ok(hiddenVfTools(join(root, 'none.mjs')).includes('mcp__vertex-forge__app_window')); assert.equal(makeGate(root, { write: true, vfTab: 't' })('mcp__vertex-forge__app_window', { show: true }).allow, false); assert.equal(makeGate(root, { write: true, vfTab: 't' })('mcp__vertex-forge__app_update', { open: true }).allow, false);
});
