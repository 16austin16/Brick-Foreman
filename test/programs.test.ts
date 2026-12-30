// Finding and downloading Blender and Vertex Forge, with a stand-in for their websites. Nothing real is downloaded.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { programs } from '../server/programs.ts';

const root = mkdtempSync(join(tmpdir(), 'rgm programs-')); after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
const put = (f: string) => { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, 'x'); }, blender = (d: string, v: string) => { put(join(d, 'blender.exe')); mkdirSync(join(d, v)); return d; }, forge = (d: string) => { put(join(d, 'Vertex Forge.exe')); put(join(d, 'resources/app/mcp-server/index.mjs')); return d; };
const zipped = (name: string, fill: (d: string) => void) => { const d = join(root, `make-${name}`), z = `${d}.zip`; mkdirSync(d); fill(d); execFileSync(join(process.env.SystemRoot!, 'System32/tar.exe'), ['-a', '-cf', z, '-C', d, '.']); return readFileSync(z); };
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

test('installed programs are found, also in a folder the owner chose, and old ones are not used', () => {
  const at = join(root, 'pf'), chosen: any = {}, p = programs({ dataDir: join(root, 'a'), mcpServer: '', chosen: () => chosen, changed: () => {}, places: [join(at, 'Blender 3.6'), join(at, 'Blender 4.4')] });
  assert.deepEqual([p.blender(), p.mcpServer(), p.info().blender.state], [null, null, 'missing']); blender(join(at, 'Blender 3.6'), '3.6'); assert.equal(p.blender(), null); blender(join(at, 'Blender 4.4'), '4.4'); assert.equal(p.blender(), join(at, 'Blender 4.4', 'blender.exe')); assert.equal(p.info().blender.version, '4.4');
  assert.throws(() => p.check('blender', root), /no blender\.exe/); assert.throws(() => p.check('blender', join(at, 'Blender 3.6')), /Blender 3\.6.*4\.2 or newer/); assert.throws(() => p.check('vertex-forge', root), /not in that folder/);
  const vf = forge(join(root, 'mine', 'Vertex Forge-win32-x64')); assert.equal(p.check('vertex-forge', join(root, 'mine')), vf); chosen['vertex-forge'] = vf; assert.equal(p.mcpServer(), join(vf, 'resources/app/mcp-server/index.mjs')); assert.equal(p.info()['vertex-forge'].opens, true);
  const src = join(root, 'src'); put(join(src, 'mcp-server/index.mjs')); assert.equal(programs({ dataDir: join(root, 'b'), mcpServer: join(src, 'mcp-server/index.mjs'), chosen: () => ({}), changed: () => {}, places: [] }).mcpServer(), join(src, 'mcp-server', 'index.mjs'));
});

test('a download is checked against its checksum, unpacked and then used', async () => {
  const bz = zipped('b', (d) => blender(join(d, 'blender-4.5.10-windows-x64'), '4.5')), vz = zipped('v', (d) => forge(join(d, 'Vertex Forge-win32-x64'))), empty = zipped('e', (d) => put(join(d, 'readme.txt'))); let sum = sha(bz), vf = vz, digest = `sha256:${sha(vz)}`, offline = false; const asked: string[] = [], seen: any[] = [];
  const ask = (async (u: string) => {
    if (offline) throw new TypeError('fetch failed'); asked.push(u); if (/Blender4\.5\/$/.test(u)) return new Response('<a href="blender-4.5.9-windows-x64.zip"><a href="blender-4.5.10-windows-x64.zip"><a href="blender-4.5.10-linux-x64.tar.xz">'); if (/4\.5\.10\.sha256$/.test(u)) return new Response(`aa  blender-4.5.10-linux-x64.tar.xz\n${sum}  blender-4.5.10-windows-x64.zip\n`); if (/4\.5\.10-windows-x64\.zip$/.test(u)) return new Response(new Uint8Array(bz), { headers: { 'content-length': String(bz.length) } });
    if (/api\.github\.com/.test(u)) return Response.json([{ tag_name: 'gta-tool', prerelease: true, assets: [{ name: 'vf-gtatex-win-x64.zip' }] }, { tag_name: 'v0.9.0-beta.7', prerelease: true, assets: [{ name: 'Vertex-Forge-0.9.0-beta.7-win-x64.zip', digest, browser_download_url: 'https://github.com/16austin16/Vertex-Forge/releases/download/v0.9.0-beta.7/x.zip' }] }]);
    if (/beta\.7\/x\.zip$/.test(u)) return new Response(new Uint8Array(vf)); return new Response('', { status: 404 });
  }) as typeof fetch;
  const data = join(root, 'dl'), p = programs({ dataDir: data, mcpServer: '', chosen: () => ({}), changed: () => { const i = p.info(); seen.push([i.blender.state, i.blender.percent]); }, ask, places: [] }), left = () => readdirSync(join(data, 'tools')).filter((f) => /zip|part/.test(f));
  sum = 'b'.repeat(64); await p.install('blender'); assert.match(p.info().blender.error, /damaged/); assert.equal(p.blender(), null); sum = ''; await p.install('blender'); assert.match(p.info().blender.error, /no checksum/); assert.deepEqual(left(), []);
  sum = sha(bz); await Promise.all([p.install('blender'), p.install('blender')]); assert.equal(p.info().blender.error, ''); assert.equal(p.info().blender.version, '4.5'); assert.ok(existsSync(p.blender()!)); assert.ok(seen.some(([s, n]) => s === 'downloading' && n === 100) && seen.some(([s]) => s === 'unpacking')); assert.equal(asked.filter((u) => /\.zip$/.test(u)).length, 2, 'a second click does not start it twice');
  await p.install('vertex-forge'); assert.equal(p.info()['vertex-forge'].error, ''); assert.match(p.mcpServer()!, /vertex-forge-v0\.9\.0-beta\.7/, 'a beta counts, the helper tool does not'); assert.deepEqual(left(), []);
  rmSync(join(data, 'tools'), { recursive: true }); vf = empty; digest = `sha256:${sha(empty)}`; await p.install('vertex-forge'); assert.match(p.info()['vertex-forge'].error, /not in the download/); offline = true; await p.install('blender'); assert.match(p.info().blender.error, /could not be reached/);
});

test('Rojo is fetched when there is none: the newest version 7, checked, and only used when it starts', async () => {
  const zip = zipped('r', (d) => put(join(d, 'rojo.exe'))), base = 'https://github.com/rojo-rbx/rojo/releases/download/', asked: string[] = []; let own: string | undefined, looks = 0, starts = true, from = base;
  const rel = (v: string, more: object = {}) => ({ tag_name: `v${v}`, assets: ['linux-x86_64', 'windows-aarch64', 'windows-x86_64'].map((k) => ({ name: `rojo-${v}-${k}.zip`, digest: `sha256:${sha(zip)}`, browser_download_url: `${from}v${v}/rojo-${v}-${k}.zip` })), ...more });
  const ask = (async (u: string) => { if (/api\.github/.test(u)) return Response.json([rel('8.0.0'), rel('7.9.0', { prerelease: true }), rel('7.8.1'), rel('7.10.0'), rel('7.7.0')]); asked.push(u); return new Response(new Uint8Array(zip)); }) as typeof fetch;
  const data = join(root, 'rj'), make = () => programs({ dataDir: data, mcpServer: '', chosen: () => ({}), changed: () => {}, ask, places: [], rojo: { own: () => { looks++; return own; }, version: () => starts ? '7.10.0' : null } }), p = make();
  assert.equal(p.rojo(), undefined); assert.equal(p.info().rojo.state, 'missing'); p.info(); assert.equal(looks, 1, 'it is not looked for again and again');
  starts = false; await p.install('rojo'); assert.match(p.info().rojo.error, /does not start/); assert.equal(p.rojo(), undefined); starts = true;
  from = 'https://example.com/'; await p.install('rojo'); assert.match(p.info().rojo.error, /address looks wrong/); from = base;
  await Promise.all([p.install('rojo'), p.install('rojo')]); assert.equal(p.info().rojo.error, ''); assert.equal(p.rojo(), join(data, 'tools', 'rojo-7.10.0', 'rojo.exe')); assert.equal(p.info().rojo.state, 'ready'); assert.deepEqual(asked.map((u) => u.slice(base.length)), Array(2).fill('v7.10.0/rojo-7.10.0-windows-x86_64.zip'));
  assert.equal(make().rojo(), p.rojo(), 'still there after a new start'); own = join(root, 'mine', 'rojo.exe'); put(own); assert.equal(make().rojo(), own, 'the owner\'s own comes first'); rmSync(join(data, 'tools'), { recursive: true }); await p.install('rojo'); assert.equal(p.rojo(), own, 'one that was installed in the meantime is taken'); assert.equal(asked.length, 2);
});
