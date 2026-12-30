// Scripted stand-in agents that use the real Vertex Forge, Rojo and git. Run by hand:
//   GAME_MAKER_HOME=<empty folder> node test/scripted.ts      then open the app with the same GAME_MAKER_HOME
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { loadConfig } from '../server/config.ts';
import { openDb } from '../server/db.ts';
import { Engine } from '../server/engine.ts';
import { findRojo } from '../server/rojo.ts';
import type { Runner, RunOptions } from '../server/runner.ts';
import { trends } from '../server/trends.ts';
import { vertexForge } from '../server/vforge.ts';

if (!process.env.GAME_MAKER_HOME) throw new Error('Set GAME_MAKER_HOME to an empty folder first');
const cfg = loadConfig(), db = openDb(join(cfg.dataDir, 'maker.db'));
const app = (o: RunOptions, n: string, a: any) => { o.onEvent({ kind: 'tool', name: `mcp__app__${n}`, input: a }); return o.tools.find((t) => t.name === n)!.run(a); };

async function modeler(o: RunOptions) {
  const srv: any = o.mcp!['vertex-forge'], c = new Client({ name: 'scripted', version: '1' });
  await c.connect(new StdioClientTransport({ command: srv.command, args: srv.args, env: { ...process.env, ...srv.env } as any, stderr: 'ignore' }));
  const vf = async (name: string, input: any) => {
    const full = `mcp__vertex-forge__${name}`; o.onEvent({ kind: 'tool', name: full, input });
    const v = o.gate(full, input); if (!v.allow) throw new Error(v.reason);
    const r: any = await c.callTool({ name, arguments: v.input });
    for (const p of r.content) if (p.type === 'image') o.onEvent({ kind: 'image', data: p.data, mime: p.mimeType });
    if (r.isError) throw new Error(`${name}: ${r.content[0].text}`);
    return r.content[0].text as string;
  };
  try {
    const v2 = /wants a change/.test(o.prompt), S = 1.12;
    if (!v2) {
      const box = async (name: string, size: number[], location: number[], color: string) => { await vf('create_primitive', { type: 'cube', name, size: 1, scale: size, position: location }); await vf('set_material', { object: name, color, roughness: 0.8, name: `Mat_${color.slice(1)}` }); };
      await box('Crate_Core', [S * 0.94, S * 0.94, S * 0.94], [0, S / 2, 0], '#a8763e');
      for (const x of [-1, 1]) for (const z of [-1, 1]) await box(`Crate_Post_${x > 0 ? 'R' : 'L'}${z > 0 ? 'B' : 'F'}`, [0.14, S, 0.14], [x * (S / 2 - 0.07), S / 2, z * (S / 2 - 0.07)], '#6e4823');
      for (const y of [0.07, S - 0.07]) for (const z of [-1, 1]) await box(`Crate_Rail_${y > 0.5 ? 'T' : 'B'}${z > 0 ? 'B' : 'F'}`, [S - 0.28, 0.14, 0.12], [0, y, z * (S / 2 - 0.06)], '#7d5429');
    } else await vf('set_material', { object: 'Crate_Core', color: '#d9a13b', roughness: 0.6, name: 'Mat_gold' });
    await vf('frame', {}).catch((e) => o.onEvent({ kind: 'problem', text: e.message }));
    await vf('render_view', {});
    await vf('export', { path: 'Assets/Models/Crate/Crate.glb', preset: 'roblox' });
    await vf('save_project', { path: 'Assets/Source/Crate.vforge' });
    await app(o, 'submit_for_review', { summary: v2 ? 'The crate is now a warm gold.' : 'A wooden crate 4 studs wide, with dark posts and rails. It has no texture, only flat colours.', how_to_check: 'Turn it around and compare its size with the player next to it.', tags: [{ model: 'Crate', tags: ['crate', 'wooden box', 'storage', 'prop', 'brown'] }] });
  } finally { await c.close(); }
}
async function scripter(o: RunOptions) {
  const put = (f: string, s: string) => { o.onEvent({ kind: 'tool', name: 'Write', input: { file_path: f } }); mkdirSync(dirname(join(o.cwd, f)), { recursive: true }); writeFileSync(join(o.cwd, f), s); };
  if (!/answered/.test(o.prompt)) { await app(o, 'ask_owner', { question: 'Should coins be kept when a player leaves?', options: [{ label: 'Keep them', detail: 'Saved for the next visit' }, { label: 'Start fresh', detail: 'Everyone begins at zero' }] }); return; }
  put('src/shared/CrateConfig.luau', '--!strict\nreturn {\n\tCoinsPerCrate = 5,\n\tMaxCrates = 20,\n\tRespawnSeconds = 3,\n}\n');
  await app(o, 'submit_for_review', { summary: 'Crate settings.', how_to_check: 'Read the numbers.' });
}
const runner: Runner = (o) => { o.onEvent({ kind: 'session', id: 'scripted' }); const m = !!o.mcp, w = o.tools.some((t) => t.name === 'submit_for_review');
  return { push: () => false, stop: () => {}, done: (w ? (m ? modeler(o) : scripter(o)) : Promise.resolve()).then(() => ({ ok: true, stopped: false, undelivered: [] }), (e) => ({ ok: false, stopped: false, error: e.message, undelivered: [] })) }; };
const e = new Engine({ cfg, db, runner, trends: trends(db), vf: vertexForge(cfg.vertexForge.port), rojo: findRojo() });
const until = async (id: number, st: string) => { for (let i = 0; i < 1200; i++) { const t = e.state(1).tasks.find((x) => x.id === id)!; if (!t.busy && t.status === st) return; if (!t.busy && t.status === 'failed') throw new Error(`${t.title}: ${t.error}`); await new Promise((r) => setTimeout(r, 50)); } throw new Error(`task ${id} never reached ${st}`); };
const review = (id: number): any => e.state(1).reviews.findLast((r: any) => r.task_id === id);

const g = await e.createGame('Crate Dash');
const add = (title: string, role: string, brief: string) => db.run('INSERT INTO tasks(game_id,title,role,brief,created,updated) VALUES(?,?,?,?,?,?)', g.id, title, role, brief, Date.now(), Date.now());
const model = add('Wooden crate', 'modeler', 'A wooden crate, 4 studs wide.'), script = add('Coins and crates', 'scripter', 'Crates that give coins.');
e.tick();
await Promise.all([until(model, 'review'), until(script, 'waiting')]);
console.log('model checks:', review(model).checks);
if (!/ 9 meshes/.test(review(model).checks)) throw new Error('The crate should be exactly its 9 pieces');
await e.decide(review(model).id, 'change', 'Make it gold instead'); await until(model, 'review');
console.log('model version', review(model).version, review(model).checks);
e.answer((e.state(1).questions[0] as any).id, 'Keep them'); await until(script, 'review');
console.log('script checks:', review(script).checks, '\nplace:', (await e.tryVersion(review(script).id)).path);
add('Second question', 'scripter', 'Asks something.'); e.tick(); await until(3, 'waiting');
db.close(); process.exit(0);
