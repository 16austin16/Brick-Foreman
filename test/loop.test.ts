// The whole loop with stand-in agents: no AI, no Studio, no Vertex Forge. Real git, real files, real database.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { reminders } from '../server/reminders.ts';
import { adminControls } from '../server/admin.ts';
import { programSignIn, type SignIn } from '../server/auth.ts';
import { claudeAccount, older } from '../server/claude.ts';
import { monthOf } from '../server/credit.ts';
import { loadConfig } from '../server/config.ts';
import { openDb, removedGames } from '../server/db.ts';
import { Engine } from '../server/engine.ts';
import { inside, makeGate } from '../server/gate.ts';
import { git, isThin } from '../server/git.ts';
import { CLAUDE_MODELS, openSettings } from '../server/settings.ts';
import { roblox } from '../server/roblox.ts';
import { gameImages } from '../server/images.ts';
import { OUT_OF_STEPS, SIGNED_OUT } from '../server/runner.ts';
import { record, usage } from '../server/usage.ts';
import type { RunOptions, Runner, RunResult } from '../server/runner.ts';

const cleanup: (() => void)[] = [];
after(() => cleanup.reverse().forEach((f) => f()));
type Script = (o: RunOptions, use: (tool: string, args: any) => Promise<string>, stopped: Promise<void>) => Promise<unknown>;

function setup(script: Script, o: { friends?: any; maxAgents?: number; vf?: any; review?: boolean; draw?: any; blender?: any; gone?: Set<string>; lead?: Runner; push?: (r: RunOptions, text: string) => boolean } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'rgm-'));
  const cfg = loadConfig({ dataDir: join(root, 'data'), libraryDir: join(root, 'library'), gamesDir: join(root, 'games'), maxAgents: o.maxAgents ?? 2, review: o.review ?? false });
  const db = openDb(join(cfg.dataDir, 't.db')); const runs: RunOptions[] = [];
  const runner: Runner = (r) => {
    runs.push(r); if (r.resume && o.gone?.has(r.resume)) return { push: () => false, stop: () => {}, done: Promise.resolve({ ok: false, stopped: false, lost: true, error: 'No conversation found', undelivered: [] }) };
    if (o.lead && !r.tools.some((t) => ['submit_for_review', 'finish_check'].includes(t.name))) return o.lead(r);
    let stop = () => {}, wasStopped = false; const stopped = new Promise<void>((ok) => { stop = () => { wasStopped = true; ok(); }; });
    r.onEvent({ kind: 'session', id: `s${runs.length}` });
    const use = async (n: string, a: any) => r.tools.find((t) => t.name === n)!.run(a) as Promise<string>;
    const lead = !r.tools.some((t) => ['submit_for_review', 'finish_check'].includes(t.name)); // the stand-in orchestrator only listens
    const done = (lead ? Promise.resolve() : script(r, use, stopped)).then((): RunResult => ({ ok: true, stopped: wasStopped, undelivered: [] }), (e): RunResult => ({ ok: false, stopped: wasStopped, error: e.message, undelivered: [] }));
    return { push: (text) => o.push?.(r, text) ?? false, stop, done };
  };
  const vf = o.vf ?? { openTab: async () => { throw new Error('Vertex Forge is not open'); } };
  const engine = new Engine({ friends: o.friends, cfg, db, runner, trends: {} as any, vf, blender: o.blender, draw: o.draw, models: () => ({ claude: CLAUDE_MODELS, codex: [], gemini: [] }) });
  cleanup.push(() => { db.close(); rmSync(root, { recursive: true, force: true, maxRetries: 5 }); });
  const add = (gid: number, title: string, deps: number[] = [], role = 'scripter') => { const id = db.run('INSERT INTO tasks(game_id,title,role,brief,depends_on,created,updated) VALUES(?,?,?,?,?,1,1)', gid, title, role, title, JSON.stringify(deps)); engine.tick(); return id; };
  const until = async (id: number, status: string) => { for (let i = 0; i < 600; i++) { const s = engine.state(engine.task(id).game_id).tasks.find((t) => t.id === id)!; if (s.status === status && !s.busy) return; await new Promise((r) => setTimeout(r, 20)); } assert.fail(`task ${id} is ${engine.task(id).status}, expected ${status}: ${engine.task(id).error}`); };
  const pending = (id: number) => engine.state(engine.task(id).game_id).reviews.findLast((r: any) => r.task_id === id) as any;
  return { engine, db, runs, add, until, pending, cfg };
}
const write = (o: RunOptions, f: string, s: string) => { mkdirSync(dirname(join(o.cwd, f)), { recursive: true }); writeFileSync(join(o.cwd, f), s); };
/** The smallest thing the app takes for a model. */
const GLB = (() => { const j = JSON.stringify({ asset: { version: '2.0' }, accessors: [{ count: 3 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }] }).padEnd(256), h = Buffer.alloc(20); h.write('glTF'); h.writeUInt32LE(2, 4); h.writeUInt32LE(20 + j.length, 8); h.writeUInt32LE(j.length, 12); h.write('JSON', 16); return h.toString('latin1') + j; })();
const SUB = { summary: 'Done', how_to_check: 'Look' };
const clean = async (p: string) => assert.equal((await git(p, 'status', '--porcelain')).trim(), '');

describe('core loop', { concurrency: 14 }, () => {
test('scripters hand in brief summaries, with the rest folded away, unless the owner turns that off', async () => {
  const long = 'word '.repeat(100), said: string[] = [], x = setup(async (o, use) => {
    write(o, 'src/shared/A.luau', `return "${o.prompt.length} ${said.length}"\n`); const has = 'details' in o.tools.find((t) => t.name === 'submit_for_review')!.schema; said.push(`${has} ${/brief summaries/.test(o.system)}`);
    if (/Stubborn/.test(o.prompt)) for (let i = 0; i < 2; i++) await assert.rejects(use('submit_for_review', { summary: long, how_to_check: 'Look' }), /brief: the summary has 499 letters/);
    if (/First/.test(o.prompt)) await assert.rejects(use('submit_for_review', { summary: 'Done', how_to_check: long }), /may have 350/);
    await use('submit_for_review', /Stubborn|Free/.test(o.prompt) ? { summary: long, how_to_check: 'Look' } : { ...SUB, details: 'Played for a minute' }); });
  const game = await x.engine.createGame('Test Brief'), a = x.add(game.id, 'First'); await x.until(a, 'review'); assert.deepEqual([x.pending(a).summary, x.pending(a).details], ['Done', 'Played for a minute']);
  const b = x.add(game.id, 'Stubborn'); await x.until(b, 'review'); assert.equal(x.pending(b).summary, long, 'not sent back for ever');
  x.engine.setSettings({ brief: false }); const c = x.add(game.id, 'Free'); await x.until(c, 'review'); assert.equal(x.pending(c).summary, long); assert.deepEqual(said, ['true true', 'true true', 'false false']);
});
test('work sent back only for proof can be handed in again with the same files', async () => {
  let turn = 0; const errors: string[] = [], x = setup(async (o, use) => { turn++; if (turn === 1) { write(o, 'src/shared/A.luau', 'return 1\n'); await use('submit_for_review', SUB); return; }
    await use('submit_for_review', SUB).catch((e: Error) => errors.push(e.message)); await use('nothing_to_change', { why: 'All there' }).catch((e: Error) => errors.push(e.message)); await use('submit_for_review', { ...SUB, summary: 'Seen on a phone', same_files: 'You only asked to see it on a phone.' }); });
  const game = await x.engine.createGame('Test Proof'), a = x.add(game.id, 'Line'); await x.until(a, 'review'); await x.engine.decide(x.pending(a).id, 'change', 'Show it on a phone'); await x.until(a, 'review'); const r = x.pending(a);
  assert.match(errors.join('|'), /No file changed[^|]*same_files[^|]*\|[^|]*same_files/); assert.deepEqual([r.version, r.summary], [2, 'Seen on a phone']); assert.match(r.checks, /Same files as version 1\. You only asked to see it on a phone\./); assert.equal((await x.engine.decide(r.id, 'approve', '')).outcome, 'approved'); assert.equal(readFileSync(join(game.path, 'src/shared/A.luau'), 'utf8'), 'return 1\n');
});
test('approve puts exactly the reviewed version in the game, then starts what depended on it', async () => {
  const x = setup(async (o, use) => { write(o, `src/shared/${/Second/.test(o.prompt) ? 'B' : 'A'}.luau`, 'return 1\n'); await use('submit_for_review', SUB); });
  const game = await x.engine.createGame('Test One'), a = x.add(game.id, 'First'), b = x.add(game.id, 'Second', [a]);
  await x.until(a, 'review');
  assert.equal(existsSync(join(game.path, 'src/shared/A.luau')), false, 'nothing in the game before approval');
  assert.equal(x.engine.task(b).status, 'queued'); for (let i = 0; i < 200 && x.engine.busy(); i++) await new Promise((r) => setTimeout(r, 10)); assert.equal(x.engine.resting(), true, 'what waits for the owner\'s approval, and what waits behind it, does not keep the PC on'); const free = x.add(game.id, 'Free'); assert.equal(x.engine.resting(), false, 'what can start does'); await x.until(free, 'review');
  assert.equal((await x.engine.decide(x.pending(a).id, 'approve', '')).outcome, 'approved');
  assert.equal(readFileSync(join(game.path, 'src/shared/A.luau'), 'utf8'), 'return 1\n');
  assert.equal(existsSync(x.engine.dir(a)), false); await clean(game.path);
  await x.until(b, 'review');
  assert.ok(existsSync(join(x.engine.dir(b), 'src/shared/A.luau')), 'the second agent sees approved work');
  await assert.rejects(x.engine.decide(x.pending(a).id, 'approve', ''), /no longer waiting/);
});

test('a model without a picture keeps the one the page draws, also where it is saved', async () => {
  const x = setup(async () => {}), game = await x.engine.createGame('Test Drawn'), at = join(game.path, 'Assets/Models/Lamp/Lamp.glb'); mkdirSync(dirname(at), { recursive: true }); writeFileSync(at, GLB);
  const lamp = async () => (await x.engine.gameLibrary(game.id)).find((i) => i.id === 'model-Lamp')!, { key, pictures } = await lamp(); assert.deepEqual(pictures, []); await x.engine.keep(game.id, 'model-Lamp');
  assert.throws(() => x.engine.keepDrawn(key!, Buffer.from('<html></html>')), /not a JPG/); const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200)]);
  assert.equal(x.engine.keepDrawn(key!, jpg), `/shots/model-${key}.jpg`); x.engine.keepDrawn(key!, jpg); assert.equal(x.engine.models.list()[0].pictures.length, 1, 'the saved copy gets it once');
  assert.equal((await lamp()).pictures.length, 1); writeFileSync(at, `${GLB}    `); assert.deepEqual((await lamp()).pictures, [], 'a changed model needs a new one'); assert.equal((await lamp()).draw, true);
});

test('a model shows itself on its card, before the pictures of its task, unless its owner chose another one', async () => {
  const x = setup(async (o, use) => { write(o, 'Assets/Models/Brake/Brake.glb', GLB); await use('submit_for_review', { summary: 'A brake.', how_to_check: 'Look', method: 'Round' }); }), game = await x.engine.createGame('Brakes', undefined, 'Hi'), a = x.add(game.id, 'Brake'), shots = join(x.cfg.dataDir, 'shots'); await x.until(a, 'review');
  mkdirSync(shots, { recursive: true }); x.db.run(`UPDATE tasks SET role='modeler' WHERE id=?`, a); for (let i = 1; i <= 8; i++) { writeFileSync(join(shots, `s${i}.png`), `png${i}`); x.db.run(`INSERT INTO events(game_id, task_id, kind, text, image, created) VALUES(?,?,'image','',?,1)`, game.id, a, `s${i}.png`); } await x.engine.decide(x.pending(a).id, 'approve', '');
  const it = async () => (await x.engine.gameLibrary(game.id))[0], first = await it(), drawn = `/shots/model-${first.key}.jpg`, many = first.pictures.length; assert.ok(many > 1); assert.equal(first.draw, true);
  // Saved before it was drawn, so it only has the pictures of the task. Then the page draws it.
  await x.engine.keep(game.id, first.id); const saved = () => x.engine.models.get('brake'); assert.deepEqual([saved().drawn, saved().pictures.length], [undefined, many]); x.engine.keepDrawn(first.key!, Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200)]));
  const now = await it(); assert.deepEqual([now.pictures[0], now.pictures.length, now.draw], [drawn, many + 1, false]); assert.deepEqual([saved().pictures[0], saved().pictures.length], [saved().drawn, many + 1], 'also with eight others'); assert.equal(x.engine.models.change('brake', { name: 'Brake' }).pictures[0], saved().drawn, 'also after an edit');
  // Its owner's choice stays, on both pages.
  const other = saved().pictures[2]; x.engine.models.cover('brake', other); assert.equal(saved().pictures[0], other); assert.equal((await it()).pictures[0], `/models/brake/${other}`); assert.equal((await it()).draw, false);
  // Saved after it was drawn: right from the start. One from before this was written down is recognised, not added again.
  x.engine.models.remove('brake'); await x.engine.keep(game.id, first.id); assert.equal(saved().pictures[0], saved().drawn); const at = join(x.cfg.libraryDir, 'models', 'brake', 'model.json'), { drawn: had, ...old } = JSON.parse(readFileSync(at, 'utf8')); writeFileSync(at, JSON.stringify(old)); const n = saved().pictures.length; x.engine.oldDrawn(); assert.deepEqual([saved().drawn, saved().pictures.length], [had, n]);
  // What somebody else shared keeps the thumbnail they gave it.
  const theirs = x.engine.models.add({ name: 'Theirs', about: '', how: '', file: 'T', by: 'Eve', share: 's' }, { glb: join(game.path, 'Assets/Models/Brake/Brake.glb'), textures: [], sources: [], pictures: [join(shots, 's1.png')] }); x.engine.oldDrawn(); assert.deepEqual([x.engine.models.get(theirs.id).drawn, x.engine.models.get(theirs.id).pictures.length], [undefined, 1]);
});

test('approved work can be undone and put back, unless later work changed the same lines', async () => {
  const x = setup(async (o, use) => { const n = /First/.test(o.prompt) ? 1 : /Edit/.test(o.prompt) ? 2 : 3; if (n < 3) write(o, 'src/shared/A.luau', `return ${n}\n`); else write(o, 'src/shared/C.luau', 'return 3\n'); await use('submit_for_review', SUB); });
  const game = await x.engine.createGame('Test Undo'), at = join(game.path, 'src/shared/A.luau'), ok = async (id: number) => { await x.until(id, 'review'); await x.engine.decide(x.pending(id).id, 'approve', ''); };
  const a = x.add(game.id, 'First'); await assert.rejects(x.engine.undo(a, false), /Only approved/); await ok(a); const c = x.add(game.id, 'Other'); await ok(c);
  assert.deepEqual(await x.engine.undoInfo(a), { later: [], models: [], placed: false });
  await x.engine.undo(a, false, 'Not needed'); assert.equal(existsSync(at), false); assert.ok(existsSync(join(game.path, 'src/shared/C.luau')), 'other work stays'); await clean(game.path);
  assert.deepEqual([x.engine.task(a).status, x.pending(a).status], ['undone', 'undone']); await assert.rejects(x.engine.undo(a, false), /Only approved/);
  await x.engine.undo(a, true); assert.equal(readFileSync(at, 'utf8'), 'return 1\n'); await x.engine.undo(a, false); await x.engine.undo(a, true); assert.equal(readFileSync(at, 'utf8'), 'return 1\n', 'as often as you like'); await clean(game.path);
  const b = x.add(game.id, 'Edit', [a]); await ok(b); assert.deepEqual((await x.engine.undoInfo(a)).later, ['Edit']); const head = await git(game.path, 'rev-parse', 'HEAD');
  await assert.rejects(x.engine.undo(a, false), /Nothing was changed.*src\/shared\/A\.luau/s); assert.equal(await git(game.path, 'rev-parse', 'HEAD'), head); await clean(game.path); assert.equal(x.engine.task(a).status, 'approved');
  await x.engine.undo(b, false); assert.equal(readFileSync(at, 'utf8'), 'return 1\n');
  await x.engine.undo(a, false); assert.equal(existsSync(at), false, 'in turn it works');
});

test('deny leaves the game exactly as it was, keeps the work recoverable and tells later agents why', async () => {
  const x = setup(async (o, use) => { write(o, 'src/shared/Bad.luau', 'x'); await use('submit_for_review', SUB); });
  const game = await x.engine.createGame('Test Two'), before = await git(game.path, 'rev-parse', 'HEAD'), a = x.add(game.id, 'Bad idea'), b = x.add(game.id, 'Needs it', [a]);
  await x.until(a, 'review'); const { sha } = x.pending(a);
  await x.engine.decide(x.pending(a).id, 'deny', 'Too noisy');
  assert.equal(await git(game.path, 'rev-parse', 'HEAD'), before); await clean(game.path);
  assert.equal(existsSync(x.engine.dir(a)), false); assert.equal(x.engine.task(b).status, 'stopped');
  assert.equal((await git(game.path, 'rev-parse', `refs/denied/${a}`)).trim(), sha);
  assert.ok(x.runs.some((r) => /denied task .*Too noisy/s.test(r.prompt)), 'the orchestrator hears it');
  const c = x.add(game.id, 'Next'); await x.until(c, 'review');
  assert.match(x.runs.at(-1)!.prompt, /Bad idea: Too noisy/);
});

test('request change goes back to the same agent, and both versions stay viewable', async () => {
  let n = 0;
  const x = setup(async (o, use) => { write(o, 'src/shared/A.luau', `return ${++n}\n`); await use('submit_for_review', SUB); });
  const game = await x.engine.createGame('Test Three'), a = x.add(game.id, 'Thing');
  await x.until(a, 'review'); const v1 = x.pending(a);
  await assert.rejects(x.engine.decide(v1.id, 'change', ' '), /what should change/);
  await x.engine.decide(v1.id, 'change', 'Make it two');
  await x.until(a, 'review'); const v2 = x.pending(a);
  assert.equal(v2.version, 2); assert.equal(x.runs[1].resume, 's1'); assert.match(x.runs[1].prompt, /Make it two/); assert.doesNotMatch(x.runs[1].prompt, /picture/);
  assert.match((await x.engine.reviewFiles(v1.id))[0].diff!, /return 1/); assert.match((await x.engine.reviewFiles(v2.id))[0].diff!, /return 2/);
  await x.engine.decide(v2.id, 'approve', '');
  assert.equal(readFileSync(join(game.path, 'src/shared/A.luau'), 'utf8'), 'return 2\n');
  assert.match((await x.engine.reviewFiles(v1.id))[0].diff!, /return 1/, 'old versions can be viewed after approval');
});

const LINES = Array.from({ length: 12 }, (_, i) => `-- line ${i}`), put = (n: number, text: string, from = LINES) => `${from.map((l, i) => i === n ? text : l).join('\n')}\n`;
async function withFile(x: ReturnType<typeof setup>, name: string, more: Record<string, string> = {}) {
  const game = await x.engine.createGame(name); for (const [f, text] of Object.entries({ 'src/shared/S.luau': put(-1, ''), ...more })) { mkdirSync(dirname(join(game.path, f)), { recursive: true }); writeFileSync(join(game.path, f), text); } await git(game.path, 'add', '-A'); await git(game.path, 'commit', '-m', 'Start'); return game;
}
test('two agents changed the same lines: the second one gets the approved work by itself, combines the two, and it is reviewed again', async () => {
  const x = setup(async (o, use) => {
    const f = join(o.cwd, 'src/shared/S.luau');
    if (/conflict markers/.test(o.prompt)) { assert.match(o.prompt, /approved in the meantime \("One"\)[^]*What the approved work does:\n- "One": [^]*conflict markers: [^:]*: src\/shared\/S\.luau/); assert.match(readFileSync(f, 'utf8'), /<<<<<<</); await assert.rejects(use('submit_for_review', SUB), /conflict markers/); write(o, 'src/shared/S.luau', 'return 3\n'); }
    else write(o, 'src/shared/S.luau', /Task \d+: One/.test(o.prompt) ? 'return 1\n' : 'return 2\n');
    await use('submit_for_review', SUB);
  });
  const game = await x.engine.createGame('Test Four'), a = x.add(game.id, 'One'), b = x.add(game.id, 'Two'), wait = async (f: () => unknown) => { for (let i = 0; i < 300 && !f(); i++) await new Promise((r) => setTimeout(r, 20)); assert.ok(f()); };
  await x.until(a, 'review'); await x.until(b, 'review'); const old = x.pending(b).id, tell = () => x.engine.state(game.id).together; await wait(() => tell().length === 2); assert.deepEqual(tell().find((q) => q.review === old), { review: old, title: 'One', files: ['src/shared/S.luau'] });
  await x.engine.decide(x.pending(a).id, 'approve', ''); assert.equal(readFileSync(join(game.path, 'src/shared/S.luau'), 'utf8'), 'return 1\n'); await clean(game.path);
  await wait(() => x.engine.task(b).status === 'review' && x.pending(b)?.id !== old); assert.deepEqual(tell(), []);
  const d = await x.engine.reviewFiles(x.pending(b).id); assert.match(d[0].diff!, /-return 1/);
  await x.engine.decide(x.pending(b).id, 'approve', '');
  assert.equal(readFileSync(join(game.path, 'src/shared/S.luau'), 'utf8'), 'return 3\n');
});
for (const fine of [true, false]) test(`two agents changed different parts of one file: joined after the first approval and checked together${fine ? '' : ', and sent back when they do not fit'}`, async () => {
  const checked: string[] = []; let turn = 0; const x = setup(async (o, use) => {
    if (o.tools.some((t) => t.name === 'finish_check')) { checked.push(o.prompt); if (/joined with other approved work/.test(o.prompt)) { const s = readFileSync(join(o.cwd, 'src/shared/S.luau'), 'utf8'); assert.match(s, /first[^]*last/); } await use('finish_check', { ok: fine || !/joined with/.test(o.prompt), report: `Check ${++turn}`, fixes: 'Both use the same name.' }); return; }
    if (/Both use the same name/.test(o.prompt)) write(o, 'src/shared/S.luau', put(10, '-- last, renamed', put(1, '-- first').trim().split('\n'))); else if (/Task \d+: Top/.test(o.prompt)) write(o, 'src/shared/S.luau', put(1, '-- first')); else if (/Task \d+: Alone/.test(o.prompt)) write(o, 'src/shared/Other.luau', 'x\n'); else if (/Task \d+: Notes/.test(o.prompt)) write(o, 'docs/N.md', put(10, 'note two')); else { write(o, 'src/shared/S.luau', put(10, '-- last')); write(o, 'src/shared/Extra.luau', 'return 7\n'); }
    if (/Task \d+: Top/.test(o.prompt)) write(o, 'docs/N.md', put(1, 'note one')); await use('submit_for_review', SUB);
  }, { review: true, maxAgents: 4 });
    const game = await withFile(x, 'Joined', { 'docs/N.md': put(-1, '') }), [a, b, c, n] = ['Top', 'Bottom', 'Alone', 'Notes'].slice(0, fine ? 4 : 2).map((t) => x.add(game.id, t)), all = [a, b, c, n].filter(Boolean), S = join(game.path, 'src/shared/S.luau'); for (const t of all) await x.until(t, 'review'); assert.equal(checked.length, all.length); const was = all.slice(1).map((t) => x.pending(t));
    await x.engine.decide(x.pending(a).id, 'approve', ''); for (let i = 0; i < 1500 && !(checked.length >= (fine ? 5 : 4) && x.engine.task(b).status === 'review' && (!fine || x.pending(n).sha !== was[2].sha) && !x.engine.state(game.id).tasks.some((t) => t.busy)); i++) await new Promise((r) => setTimeout(r, 20)); assert.equal(checked.length, fine ? 5 : 4);
    assert.match(checked[all.length], /joined with other approved work \("Top"\), because both changed these files: src\/shared\/S\.luau/); const now = x.pending(b); assert.equal(now.version, fine ? 1 : 2); assert.equal(now.id === was[0].id, fine); assert.match(now.report!, /^Check \d+\n\nAfter the merge with newer approved work: Check \d+$/);
    const only = /Check only these files, not the rest of the work again:\n((?:- .*\n)+)/; for (const p of checked.slice(all.length)) { assert.equal(only.exec(p)![1], '- src/shared/S.luau\n', 'Extra.luau was passed already'); assert.match(p, /You passed version 1 [^]*\n\+-- first/); assert.doesNotMatch(p, /return 7/); } for (const p of checked.slice(0, all.length)) assert.doesNotMatch(p, only);
    if (!fine) assert.match(checked.at(-1)!, /- Version 1, by you: Both use the same name/);
    if (fine) { assert.match(now.checks, /Combined with approved work \(\\"Top\\"\): both changed src\/shared\/S\.luau/); assert.equal(x.pending(c).sha, was[1].sha, 'nothing shared, nothing touched'); assert.notEqual(x.pending(n).sha, was[2].sha); assert.equal(x.pending(n).report, was[2].report, 'notes are joined without another check'); }
    const diff = (await x.engine.reviewFiles(now.id)).find((f) => f.path.endsWith('S.luau'))!.diff!; assert.match(diff, /\+-- last/); assert.doesNotMatch(diff, /\+-- first/, 'only its own changes are shown');
    for (const t of all.slice(1)) await x.engine.decide(x.pending(t).id, 'approve', ''); assert.equal(readFileSync(S, 'utf8'), put(10, fine ? '-- last' : '-- last, renamed', put(1, '-- first').trim().split('\n'))); if (fine) assert.match(readFileSync(join(game.path, 'docs/N.md'), 'utf8'), /note one[^]*note two/); await clean(game.path);
    if (fine) { await x.engine.undo(b, false); assert.equal(readFileSync(S, 'utf8'), put(1, '-- first'), 'undo takes only its own part out'); }
});
test('after an agent combined its work with approved work, only what that touched is checked again, also when its own part got lost', async () => {
  const seen: Record<string, string[]> = { Keeps: [], Loses: [] }, x = setup(async (o, use) => {
    const who = /Task \d+: (\w+)/.exec(o.prompt)?.[1] ?? '';
    if (o.tools.some((t) => t.name === 'finish_check')) { seen[who]?.push(o.prompt); await use('finish_check', { ok: true, report: `Fine ${seen[who]?.length}`, fixes: '' }); return; }
    if (/conflict markers/.test(o.prompt)) write(o, 'src/shared/S.luau', existsSync(join(o.cwd, 'src/shared/Keeps.luau')) ? 'return 3\n' : 'return 1\n'); else { write(o, 'src/shared/S.luau', who === 'One' ? 'return 1\n' : 'return 2\n'); if (who !== 'One') write(o, `src/shared/${who}.luau`, 'return 7\n'); }
    await use('submit_for_review', SUB);
  }, { review: true, maxAgents: 4 });
  const game = await x.engine.createGame('Again'), [a, b, c] = ['One', 'Keeps', 'Loses'].map((t) => x.add(game.id, t)); for (const t of [a, b, c]) await x.until(t, 'review');
  await x.engine.decide(x.pending(a).id, 'approve', ''); for (let i = 0; i < 1500 && !([b, c].every((t) => x.engine.task(t).status === 'review' && x.pending(t)?.version === 2) && !x.engine.state(game.id).tasks.some((t) => t.busy)); i++) await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual([seen.Keeps.length, seen.Loses.length], [2, 2]); const list = (p: string) => /not the rest of the work again:\n((?:- .*\n)+)/.exec(p)![1];
  assert.equal(list(seen.Keeps[1]), '- src/shared/S.luau\n'); assert.match(seen.Keeps[1], /-return 2\n\+return 3/); assert.equal(list(seen.Loses[1]), '- src/shared/S.luau (this work no longer changes it: is that right, or was its part lost?)\n');
  assert.equal(x.pending(b).report, 'Fine 1\n\nAfter the merge with newer approved work: Fine 2');
  await x.engine.decide(x.pending(b).id, 'change', 'Make it blue'); await x.until(b, 'review'); for (let i = 0; i < 500 && seen.Keeps.length < 3; i++) await new Promise((r) => setTimeout(r, 20)); assert.doesNotMatch(seen.Keeps[2], /not the rest of the work again/, 'what the owner asks for gets a full check');
});
test('work approved while the other one is still being checked is brought in afterwards, and that is checked too', async () => {
  let go = () => {}; const gate = new Promise<void>((ok) => { go = ok; }), checks: string[] = []; const x = setup(async (o, use) => {
    if (o.tools.some((t) => t.name === 'finish_check')) { const s = readFileSync(join(o.cwd, 'src/shared/S.luau'), 'utf8'), joined = /joined with other approved work/.test(o.prompt); if (/last/.test(s)) { checks.push(joined ? 'joined' : 'alone'); if (!joined) await gate; else assert.match(s, /first[^]*last/); } await use('finish_check', { ok: true, report: 'Fine', fixes: '' }); return; }
    write(o, 'src/shared/S.luau', /Task \d+: Top/.test(o.prompt) ? put(1, '-- first') : put(10, '-- last')); await use('submit_for_review', SUB);
  }, { review: true, maxAgents: 4 });
  const game = await withFile(x, 'Checking'), wait = async (f: () => unknown) => { for (let i = 0; i < 400 && !f(); i++) await new Promise((r) => setTimeout(r, 20)); assert.ok(f()); }, a = x.add(game.id, 'Top'), b = x.add(game.id, 'Bottom'); await x.until(a, 'review'); await wait(() => checks.length === 1);
  await x.engine.decide(x.pending(a).id, 'approve', ''); assert.equal(x.engine.task(b).status, 'checking'); go(); await wait(() => checks.length === 2 && x.engine.task(b).status === 'review' && !x.engine.state(game.id).tasks.some((t) => t.busy)); assert.deepEqual(checks, ['alone', 'joined']);
  await x.engine.decide(x.pending(b).id, 'approve', ''); assert.equal(readFileSync(join(game.path, 'src/shared/S.luau'), 'utf8'), put(10, '-- last', put(1, '-- first').trim().split('\n'))); await clean(game.path);
});
test('an agent still at work hears at once what was approved in its files, gets it when it asks or hands in, and broken results never pass', async () => {
  const gates: Record<string, () => void> = {}, said: Record<string, string[]> = {}, heard: string[] = [], x = setup(async (o, use) => {
    const who = /Task \d+: (\w+)/.exec(o.prompt)![1]; write(o, 'src/shared/S.luau', who === 'Fast' ? put(1, '-- first') : put(10, `-- last ${who}`)); if (who !== 'Fast') { await new Promise<void>((ok) => { gates[who] = ok; }); said[who] = [];
      if (who === 'Asks') { said[who].push(String(await use('get_approved_work', {})), String(await use('get_approved_work', {}))); } else { said[who].push(String(await use('submit_for_review', SUB).catch((e) => e.message))); } assert.match(readFileSync(join(o.cwd, 'src/shared/S.luau'), 'utf8'), /first[^]*last/); }
    await use('submit_for_review', SUB);
  }, { maxAgents: 3 }), old = (x.engine as any).d.runner; (x.engine as any).d.runner = (r: RunOptions) => { const h = old(r); return { ...h, push: (t: string) => { heard.push(`${/Task \d+: (\w+)/.exec(r.prompt)?.[1]}: ${t}`); return true; } }; };
  const game = await withFile(x, 'Meanwhile'), wait = async (f: () => unknown) => { for (let i = 0; i < 400 && !f(); i++) await new Promise((r) => setTimeout(r, 20)); assert.ok(f()); }, a = x.add(game.id, 'Fast'), b = x.add(game.id, 'Asks'), c = x.add(game.id, 'Submits'); await x.until(a, 'review'); await wait(() => gates.Asks && gates.Submits); await x.engine.decide(x.pending(a).id, 'approve', '');
  await wait(() => heard.length === 2); assert.match(heard.sort()[0], /^Asks: .*"Fast" was approved and changed files that you changed too: src\/shared\/S\.luau.*get_approved_work/); gates.Asks(); gates.Submits(); await x.until(b, 'review'); await x.until(c, 'review');
  assert.match(said.Asks[0], /^While you worked, other work was approved \("Fast"\)[^]*What the approved work does:[^]*work together/); assert.match(said.Asks[1], /^Nothing/); assert.match(said.Submits[0], /^Not handed in yet\. While you worked[^]*Then submit again\.$/); assert.equal(x.pending(b).version, 1); assert.equal(x.engine.task(b).inbox, '[]');
  // What git joins without a conflict can still be broken.
  const dir = mkdtempSync(join(tmpdir(), 'rgm-')), sound = (f: string) => (x.engine as any).sound(x.engine.task(b), dir, [f, 'gone.json', 'gone.luau']); writeFileSync(join(dir, 'data.json'), '{ "a": 1,, }'); writeFileSync(join(dir, 'Log.luau'), 'return {\n\t{ 1 }\n\t{ 2 },\n}\n'); (x.engine as any).d.rojo = undefined; await assert.rejects(sound('data.json'), /data\.json is no longer valid JSON/); await assert.rejects(sound('Log.luau'), /^Error: Log\.luau:3: Expected/); writeFileSync(join(dir, 'Log.luau'), 'return { game }\n'); await sound('Log.luau'); rmSync(dir, { recursive: true });
});
test('an agent can ask, waits, and carries on with the answer', async () => {
  const x = setup(async (o, use) => { if (!/answered/.test(o.prompt)) return use('ask_owner', { question: 'Red or blue?', options: [{ label: 'Red' }] }); write(o, 'a.txt', 'red'); await use('submit_for_review', SUB); });
  const game = await x.engine.createGame('Test Five'), a = x.add(game.id, 'Ask'); await x.until(a, 'waiting');
  const q: any = x.engine.state(game.id).questions[0]; x.engine.answer(q.id, 'Red');
  await x.until(a, 'review'); assert.match(x.runs[1].prompt, /Red or blue\?": Red/); assert.throws(() => x.engine.answer(q.id, 'Blue'), /already answered/);
});

test('a question closes when the owner writes something else, or with its X', async () => {
  const x = setup(async (o, use) => { if (!/closed your question/.test(o.prompt)) return use('ask_owner', { question: 'Round or square?', options: [] }); write(o, 'a.txt', 'x'); await use('submit_for_review', SUB); });
  const game = await x.engine.createGame('Test Cards', undefined, 'Hello'), ask = (question: string) => x.runs[0].tools.find((t) => t.name === 'ask_owner')!.run({ question, options: [] }), open = () => x.engine.state(game.id).questions.filter((q: any) => q.answer === null).map((q: any) => q.question), idle = async () => { for (let i = 0; i < 300 && x.engine.state(game.id).leadBusy; i++) await new Promise((r) => setTimeout(r, 10)); };
  await idle(); assert.equal(x.engine.state(game.id).leadSince, null); await ask('Which idea?'); await ask('How many players?'); const a = x.add(game.id, 'Table'); await x.until(a, 'waiting'); assert.equal(open().length, 3); const before = x.runs.length;
  x.engine.chat(game.id, 'Make a coin game'); assert.ok(Date.now() - x.engine.state(game.id).leadSince! < 5000); await idle(); assert.deepEqual(open(), ['Round or square?'], 'an agent still waits for its own answer'); assert.match(x.runs[before].prompt, /^Make a coin game\n\n\[App\].*"Which idea\?", "How many players\?"/); assert.equal((x.engine.state(game.id).messages as any[]).filter((m) => m.role === 'user').at(-1).text, 'Make a coin game');
  await ask('Day or night?'); const id = (x.engine.state(game.id).questions.at(-1) as any).id, runs = x.runs.length; x.engine.dismiss(id); x.engine.dismiss(id); assert.equal(x.runs.length, runs, 'closing one costs nothing'); assert.throws(() => x.engine.answer(id, 'Day'), /already answered/); x.engine.chat(game.id, 'Go on'); await idle(); assert.match(x.runs[runs].prompt, /closed without answering: "Day or night\?"/); x.engine.chat(game.id, 'And on'); await idle(); assert.doesNotMatch(x.runs[runs + 1].prompt, /Day or night/);
  x.engine.dismiss((x.engine.state(game.id).questions as any[]).find((q) => q.task_id === a).id); await x.until(a, 'review'); assert.match(x.runs.at(-1)!.prompt, /Decide it yourself/);
});

test('stop, resume, the agent limit, and problems that are reported instead of hidden', async () => {
  let mode = 'hang';
  const x = setup(async (o, use, stopped) => { if (mode === 'hang') return stopped; if (mode === 'empty') { await assert.rejects(use('submit_for_review', SUB), /Nothing in the project folder changed/); return; } write(o, 'a.txt', 'x'); await use('submit_for_review', SUB); }, { maxAgents: 1 });
  const game = await x.engine.createGame('Test Six'), a = x.add(game.id, 'A'), b = x.add(game.id, 'B');
  for (let i = 0; i < 200 && x.engine.task(a).status !== 'running'; i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(x.engine.task(b).status, 'queued', 'one at a time'); x.engine.stop(b);
  mode = 'empty'; x.engine.stop(a); await x.until(a, 'stopped');
  x.engine.resume(a); await x.until(a, 'failed'); assert.match(x.engine.task(a).error!, /without handing anything in/);
  mode = 'ok'; x.engine.message(a, 'try again'); await x.until(a, 'review');
  const m = x.add(game.id, 'Model', [], 'modeler'); await x.until(m, 'failed'); assert.match(x.engine.task(m).error!, /Vertex Forge/);
});

test('a used-up plan pauses agents, the Reviewer and the orchestrator, and everything goes on after it', async () => {
  let out: 'agent' | 'check' | 'lead' | '' = 'agent', plan: any = null; const resets = Date.now() + 3_600_000, limit = (l: object, push: string[] = []): RunResult => ({ ok: false, stopped: false, error: "You've hit your session limit", limit: l as any, undelivered: push }), said: string[] = [];
  const x = setup(async () => {}, { review: true, maxAgents: 1, lead: (r) => { said.push(r.prompt); r.onEvent({ kind: 'session', id: 'lead' }); return { push: () => false, stop: () => {}, done: Promise.resolve(out === 'lead' ? limit({ resets }) : { ok: true, stopped: false, undelivered: [] }) }; } });
  const old = (x.engine as any).d.runner; (x.engine as any).d.plan = async () => plan; (x.engine as any).d.runner = (r: RunOptions) => {
    const check = r.tools.some((t) => t.name === 'finish_check'), agent = r.tools.some((t) => t.name === 'submit_for_review'); if (!check && !agent) return old(r); x.runs.push(r); r.onEvent({ kind: 'session', id: 'agent' });
    return { push: () => false, stop: () => {}, done: (async (): Promise<RunResult> => {
      if (check) { if (out === 'check') return limit({ resets }); await r.tools.find((t) => t.name === 'finish_check')!.run({ ok: true, report: 'Good', fixes: '' }); return { ok: true, stopped: false, undelivered: [] }; }
      if (out === 'agent') { write(r, 'half.txt', 'half'); r.onEvent({ kind: 'text', text: 'Half done' }); return limit({ resets }, ['Make it blue']); }
      write(r, 'whole.txt', String(x.runs.length)); await r.tools.find((t) => t.name === 'submit_for_review')!.run(SUB); return out === 'check' ? limit({ resets }) : { ok: true, stopped: false, undelivered: [] }; })() }; };
  const game = await x.engine.createGame('Used Up'), a = x.add(game.id, 'A'), b = x.add(game.id, 'B'); await x.until(a, 'queued'); for (let i = 0; i < 300 && !x.engine.state(game.id).paused.length; i++) await new Promise((r) => setTimeout(r, 10)); await new Promise((r) => setTimeout(r, 100));
  assert.equal(x.runs.length, 1, 'nobody else starts'); const s = x.engine.state(game.id), at = (id: number) => x.engine.task(id); assert.deepEqual([s.paused.length, s.paused[0].sure, s.paused[0].until > resets], [1, true, true]); assert.deepEqual([at(a).status, at(a).error, at(a).session_id, at(a).inbox, at(b).status], ['queued', null, 'agent', '["Make it blue"]', 'queued']); assert.match(at(a).line, /Waits for your usage/); assert.ok(existsSync(join(x.engine.dir(a), 'half.txt')));
  x.engine.wake(); assert.equal(x.runs.length, 1, 'not before its time'); x.engine.chat(game.id, 'Hello'); await new Promise((r) => setTimeout(r, 50)); assert.deepEqual([said.length, x.engine.state(game.id).leadBusy], [0, false], 'the orchestrator waits too');
  // The app is closed and opened again: still paused. After that, the Reviewer runs into it.
  out = 'check'; const again = new Engine({ ...(x.engine as any).d }); assert.equal(again.state(game.id).paused.length, 1); assert.equal(again.task(a).status, 'queued'); (x.engine as any).rest = { pauses: [], leads: [] }; x.engine.shutdown(); (x as any).engine = again;
  const wait = async (id: number, f: (t: any) => boolean) => { for (let i = 0; i < 500 && !(f(again.task(id)) && !again.state(game.id).tasks.find((t) => t.id === id)!.busy); i++) await new Promise((r) => setTimeout(r, 20)); assert.ok(f(again.task(id)), JSON.stringify(again.task(id))); };
  again.wake(true); await wait(a, (t) => t.status === 'checking' && /Waits/.test(t.line)); const next = x.runs.filter((r) => r.tools.some((t) => t.name === 'submit_for_review'))[1]; assert.equal(next.resume, 'agent'); assert.equal(next.prompt, 'Make it blue'); assert.match(said[0], /Hello/); assert.equal(again.task(b).status, 'queued');
  assert.equal(new Engine({ ...(again as any).d }).task(a).status, 'checking', 'an unfinished check is not passed on by a restart'); again.stop(a); assert.equal(again.task(a).status, 'review'); assert.match((again.state(game.id).reviews.at(-1) as any).report, /You skipped the check/);
  // Nobody says when it is back: the plan knows. Then the time passes by itself.
  out = 'agent'; plan = [{ name: 'Current 5 hours', percent: 100, resets: new Date(resets).toISOString() }, { name: 'This week, Opus only', percent: 100, resets: new Date(resets + 9e8).toISOString() }]; (again as any).rest.pauses = []; (again as any).usedUp('claude', { resets: null }); await new Promise((r) => setTimeout(r, 20)); assert.deepEqual([again.state(game.id).paused[0].sure, again.state(game.id).paused[0].until], [true, resets + 20_000]);
  out = ''; (again as any).rest.pauses[0].until = 1; again.wake(); await wait(b, (t) => t.status === 'review'); assert.equal((again.state(game.id).reviews.at(-1) as any).report, 'Good'); assert.deepEqual(again.state(game.id).paused, []);
  // The orchestrator runs into it: the message is kept, and read afterwards without sending it again.
  out = 'lead'; const n = said.length; again.chat(game.id, 'Make a boat'); await new Promise((r) => setTimeout(r, 50)); assert.equal(said.length, n + 1); assert.match((again.state(game.id).messages.at(-1) as any).text, /usage is used up\. Your message is kept/); out = ''; again.wake(true); await new Promise((r) => setTimeout(r, 50)); assert.equal(said.length, n + 2); assert.match(said.at(-1)!, /Make a boat/);
  // Only one kind of model is used up: others go on.
  (again as any).usedUp('claude', { resets, only: 'opus' }); const p = (model: string) => !!(again as any).paused({ provider: 'claude', model }); assert.deepEqual([p('claude-opus-5-6'), p('claude-sonnet-5-6')], [true, false]); again.wake(true); again.shutdown();
});
test('at the percentage the owner set, work stops where it is, waits, and goes on after the reset or when they say so', async () => {
  const seen: string[] = [], reset = new Date(Date.now() + 3_600_000).toISOString(); let full = 40, asked = 0, name = 'This week', hold = true;
  const x = setup(async () => {}, { maxAgents: 2 }), d = (x.engine as any).d, e = x.engine as any; d.plan = async (p: string) => { asked++; return p === 'claude' ? [{ name: 'Current 5 hours', percent: 10, resets: null }, { name, percent: full, resets: reset }] : [{ name: 'This week', percent: 5, resets: reset }]; };
  const as = (p: string): Runner => (r) => { const lead = !r.tools.some((t) => t.name === 'submit_for_review'); seen.push(`${p} ${lead ? 'lead' : 'agent'}`); r.onEvent({ kind: 'session', id: `${p}-1` }); r.onEvent({ kind: 'text', text: 'Hi' }); let stop = () => {}; const stopped = new Promise<boolean>((ok) => { stop = () => ok(true); }); return { push: () => false, stop: () => stop(), done: (async () => { if (hold && await stopped) return { ok: false, stopped: true, undelivered: [] }; if (!lead) { write(r, 'a.txt', String(seen.length)); await r.tools.find((t) => t.name === 'submit_for_review')!.run(SUB); } return { ok: true, stopped: false, undelivered: [] }; })() }; };
  d.runner = as('claude'); d.codex = as('codex'); const wait = async (f: () => unknown) => { for (let i = 0; i < 300 && !f(); i++) await new Promise((r) => setTimeout(r, 20)); assert.ok(f(), JSON.stringify(seen)); };
  assert.throws(() => x.engine.setSettings({ stopAt: { claude: 100 } as any }), /percentage/); x.engine.setSettings({ stopAt: { claude: 80 } as any }); assert.deepEqual(x.engine.settings.get().stopAt, { claude: 80, codex: 0, gemini: 0 }); await wait(() => asked === 1);
  const game = await x.engine.createGame('Percent'), a = x.add(game.id, 'Boat'); assert.equal(x.engine.resting(), false); await wait(() => x.engine.task(a).status === 'running' && seen.length === 1); x.engine.chat(game.id, 'Plan'); await wait(() => seen.length === 2); const before = asked; e.watchPlans(); assert.equal(asked, before, 'not asked all the time');
  full = 81; e.looked = {}; e.watchPlans(); await wait(() => x.engine.task(a).status === 'queued' && !x.engine.state(game.id).leadBusy); assert.match(x.engine.task(a).line, /Waits for your usage/); const p = x.engine.state(game.id).paused; assert.equal(p.length, 1); assert.equal(p[0].at, 80); assert.ok(Math.abs(p[0].until - Date.parse(reset)) < 60_000); assert.ok(x.engine.state(game.id).messages.some((m: any) => /Claude usage reached the 80% you set\./.test(m.text)));
  assert.equal(x.engine.resting(), false, 'it goes on in an hour'); x.engine.tick(); assert.equal(seen.length, 2, 'nothing starts meanwhile');
  // Go on anyway: not stopped again before the reset.
  x.engine.wake(true); await wait(() => seen.length === 4); e.looked = {}; e.watchPlans(); await new Promise((r) => setTimeout(r, 60)); assert.equal(x.engine.task(a).status, 'running');
  // A lower number is a new decision; the other account takes over when it may, and the owner's own stop stays a stop.
  d.standby = (q: string) => q === 'codex'; x.engine.stopLead(game.id); await wait(() => !x.engine.state(game.id).leadBusy); hold = true; x.engine.setSettings({ stopAt: { claude: 70 } as any }); await wait(() => seen.at(-1) === 'codex agent'); assert.equal((x.engine.state(game.id).paused[0] as any).by, 'codex');
  x.engine.stop(a); await wait(() => x.engine.task(a).status === 'stopped'); assert.equal(x.engine.resting(), true);
  // One kind of model only, and off again.
  name = 'This week, Opus only'; x.engine.setSettings({ stopAt: { claude: 60 } as any }); await wait(() => e.rest.pauses[0]?.only === 'opus'); assert.ok(!e.paused({ provider: 'claude', model: 'claude-sonnet-5-6' })); x.engine.setSettings({ stopAt: { claude: 0 } as any }); assert.deepEqual(e.rest.pauses, []);
});
test('with a share of its own, the app stops at what it used itself', async () => {
  const x = setup(async () => {}, { maxAgents: 1 }), d = (x.engine as any).d, e = x.engine as any, reset = new Date(Date.now() + 3 * 86_400_000).toISOString(); let full = 30; d.plan = async () => [{ name: 'This week', percent: full, resets: reset }, { name: 'This week, Opus only', percent: 99, resets: reset }];
  const use = (cost: number) => x.db.run(`INSERT INTO usage(provider, model, cost, ms, created) VALUES('claude','claude-opus-5-6',?,0,?)`, cost, Date.now()), held = () => e.paused({ provider: 'claude', model: 'claude-sonnet-5-6' });
  assert.throws(() => x.engine.setSettings({ share: { claude: { week: 101 } } as any }), /percentage/); x.engine.setSettings({ share: { claude: { week: 40 } } as any }); assert.deepEqual(x.engine.settings.get().share.claude, { week: 40, hours: 0 }); assert.equal(x.engine.settings.get().share.codex.week, 0);
  await e.weigh('claude'); use(10); full = 40; await e.weigh('claude'); assert.ok(!held(), 'it used 10 itself'); full = 65; await e.weigh('claude'); assert.ok(!held(), 'the other 25 were something else');
  use(31); full = 96; await e.weigh('claude'); assert.equal(held()?.at, 40); assert.ok(held().own); assert.match(e.usageSays(held()), /reached the 40% that Brick Foreman may use/); x.engine.setSettings({ share: { claude: { week: 80 } } as any }); for (let i = 0; i < 100 && held(); i++) await new Promise((r) => setTimeout(r, 10)); assert.ok(!held());
});
test('the two allowances of Google\'s plan run out on their own', async () => {
  const x = setup(async () => {}, { maxAgents: 1 }), d = (x.engine as any).d, e = x.engine as any, reset = new Date(Date.now() + 3_600_000).toISOString(); let own = 10, other = 10;
  d.plan = async () => [{ name: 'Current 5 hours', group: 'Gemini models', percent: own, resets: reset }, { name: 'Current 5 hours', group: 'Claude and GPT models', percent: other, resets: reset }];
  const held = () => ['', 'gemini-4-hydrogen', 'claude-opus-5-5'].map((model) => !!e.paused({ provider: 'gemini', model }));
  x.engine.setSettings({ stopAt: { gemini: 80 } as any }); await e.weigh('gemini'); assert.deepEqual(held(), [false, false, false]);
  other = 85; await e.weigh('gemini'); assert.deepEqual(held(), [false, false, true]); assert.equal(e.full.gemini, 10);
  own = 90; other = 10; await e.weigh('gemini'); assert.deepEqual(held(), [true, true, false]);
  x.engine.setSettings({ stopAt: { gemini: 0 } as any }); assert.deepEqual(e.rest.pauses, []); own = 100; other = 100;
  e.usedUp('gemini', { resets: null, only: 'gemini' }); assert.deepEqual(held(), [true, true, false]); for (let i = 0; i < 100 && !e.rest.pauses[0].sure; i++) await new Promise((r) => setTimeout(r, 10)); assert.ok(e.rest.pauses[0].sure, 'the plan says when'); x.engine.wake(true);
});
test('an API key beside the plan pays for work up to the monthly amount: first, or only when the plan has run out', async () => {
  type Go = { r: RunOptions; end: (x?: Partial<RunResult>) => void; cost: number; stopped: boolean }; const seen: Go[] = []; let how: string | null = 'beside';
  const x = setup(async () => {}, { maxAgents: 1 }), e = x.engine as any, d = e.d, wait = async (f: () => unknown) => { for (let i = 0; i < 300 && !f(); i++) await new Promise((r) => setTimeout(r, 20)); assert.ok(f(), JSON.stringify(seen.map((s) => [s.r.key, s.stopped]))); };
  d.key = () => how; d.runner = ((r) => { const go: Go = { r, cost: 0, stopped: false, end: () => {} }; seen.push(go); r.onEvent({ kind: 'session', id: `s${seen.length}` }); r.onEvent({ kind: 'text', text: 'Hi' }); const done = new Promise<RunResult>((ok) => { go.end = (more = {}) => ok({ ok: !more.error, stopped: go.stopped, undelivered: [], used: { cost: go.cost, input: 1, cached: 0, output: 1 }, ...more }); }); return { push: () => false, stop: () => { go.stopped = true; go.end(); }, cost: async () => go.cost, done }; }) satisfies Runner;
  const set = (credit: object) => x.engine.setSettings({ credit } as any), resets = Date.now() + 3_600_000, used = { error: "You've hit your session limit", limit: { resets } };
  assert.throws(() => set({ use: 'first' }), /how much there is/); assert.throws(() => set({ use: 'first', month: 20, keep: 20 }), /Keep less/); assert.throws(() => set({ use: 'after', month: -1 }), /amount/); assert.throws(() => set({ day: 32 }), /day between/);
  // First the key. At the amount without the reserve it stops, and the same conversation goes on with the plan.
  set({ use: 'first', month: 100, keep: 20 }); const game = await x.engine.createGame('Credits'), a = x.add(game.id, 'Boat'); await wait(() => seen.length === 1); assert.deepEqual([seen[0].r.key, seen[0].r.budget], [true, 80]); assert.equal(x.engine.credit().left, 80);
  seen[0].cost = 30; await e.meter(); assert.deepEqual([x.engine.credit().spent, x.engine.credit().left, seen[0].stopped], [30, 50, false], 'counted while it runs'); seen[0].cost = 81; await e.meter(); await wait(() => seen.length === 2); assert.deepEqual([seen[0].stopped, seen[1].r.key, seen[1].r.budget, seen[1].r.resume], [true, undefined, undefined, 's1']); assert.equal(x.engine.credit().spent, 81); assert.equal(x.engine.credit().left, 0);
  assert.ok(x.db.all<{ text: string }>('SELECT text FROM events WHERE task_id=?', a).some((v) => v.text === 'Your API key reached the amount you set for this month, so it goes on with your Claude plan')); assert.deepEqual(x.engine.state(game.id).paused, []);
  // The plan is used up too: it waits. More money, and it goes on with the key by itself.
  seen[1].cost = 85; seen[1].end(used); await wait(() => /Waits/.test(x.engine.task(a).line)); assert.equal(x.engine.credit().spent, 81, 'what the plan paid is not counted'); assert.equal((x.engine.state(game.id).paused[0] as any).key, undefined); set({ use: 'after', month: 200 }); await wait(() => seen.length === 3); assert.deepEqual([seen[2].r.key, seen[2].r.budget], [true, 99]); assert.equal((x.engine.state(game.id).paused[0] as any).key, true);
  // Anthropic says it is empty before the amount is reached: not tried again for a while.
  seen[2].cost = 86; seen[2].end({ error: 'Credit balance is too low', limit: { resets: null } }); await wait(() => /Waits/.test(x.engine.task(a).line)); assert.equal(x.engine.credit().empty, true); assert.equal(x.engine.state(game.id).paused.length, 1); assert.equal(seen.length, 3);
  // The plan is back: only the plan is used. Turned off in the middle of a run on the key: that stops.
  x.engine.wake(true); assert.equal(x.engine.credit().empty, false); await wait(() => seen.length === 4); assert.equal(seen[3].r.key, undefined, 'after: not while the plan works'); seen[3].cost = 87; seen[3].end(used); await wait(() => seen.length === 5); assert.equal(seen[4].r.key, true);
  set({ use: 'off' }); await wait(() => seen[4].stopped && /Waits/.test(x.engine.task(a).line)); assert.equal(seen.length, 5);
  // Everything on the key: the amount pauses it until the next month, and "try now" for something else does not get around it.
  e.rest.pauses = []; how = 'only'; const spent = x.engine.credit().spent; set({ month: Math.ceil(spent) + 10, keep: 0 }); await wait(() => seen.length === 6); assert.equal(seen[5].r.key, undefined, 'there is nothing beside it'); seen[5].cost = 200; await e.meter(); await wait(() => /Waits/.test(x.engine.task(a).line)); const [p] = x.engine.state(game.id).paused as any[]; assert.deepEqual([p.money, p.sure, p.until], [true, true, x.engine.credit().again]); x.engine.wake(true); assert.equal(seen.length, 6); assert.match(e.spent('claude'), /reached the amount you set/);
  set({ month: 0 }); await wait(() => seen.length === 7); assert.equal(x.engine.credit().left, null, 'no limit'); how = 'beside'; assert.deepEqual(x.engine.state(game.id).paused, []); x.engine.stop(a); x.engine.shutdown();
});
test('the month of the API credits begins on the day the owner said, or on the last day of a shorter month', () => {
  const at = (y: number, m: number, d: number, h = 0) => new Date(y, m - 1, d, h).getTime(), days = (now: number, day: number) => monthOf(now, day);
  assert.deepEqual(days(at(2026, 12, 31, 9), 1), [at(2026, 12, 1), at(2027, 1, 1)]); assert.deepEqual(days(at(2027, 1, 3), 14), [at(2026, 12, 14), at(2027, 1, 14)]); assert.deepEqual(days(at(2027, 2, 28), 31), [at(2027, 2, 28), at(2027, 3, 31)]); assert.deepEqual(days(at(2027, 3, 30), 31), [at(2027, 2, 28), at(2027, 3, 31)]);
});
test('a part of the ChatGPT plan can be kept for pictures: agents stop before it, pictures go on', async () => {
  const x = setup(async () => {}), e = x.engine as any, d = e.d, reset = new Date(Date.now() + 3_600_000).toISOString(); let full = 65; d.plan = async (p: string) => [{ name: 'Current 5 hours', percent: p === 'codex' ? full : 99, resets: reset }]; d.standby = () => true; d.paint = async () => Buffer.from('picture'); d.draw = async () => Buffer.from('drawn');
  const game = await x.engine.createGame('Keep'), gpt = { provider: 'codex', model: '' }, paint = () => e.paint({ picture: 'A red car', use: 'free', from: [], transparent: false }), look = async (n: number) => { full = n; await e.weigh('codex'); };
  for (const bad of [-1, 95, 2.5, '30']) assert.throws(() => x.engine.setSettings({ paintKeep: bad } as any), /Keep between/); await look(99); assert.ok(!e.paused(gpt), 'nothing is kept unless they say so');
  full = 65; d.plan = async (p: string) => [{ name: 'This week', percent: p === 'codex' ? full : 99, resets: reset }, { name: 'This week, GPT-Spark only', percent: 99, resets: reset }]; x.engine.setSettings({ stopAt: { claude: 0, codex: 90, gemini: 0 } }); await look(10); assert.equal(String(await paint()), 'picture', 'the limit of one model does not count'); x.engine.setSettings({ stopAt: { claude: 0, codex: 0, gemini: 0 } }); x.engine.setSettings({ paintKeep: 30 }); await new Promise((r) => setTimeout(r, 20)); assert.ok(!e.paused(gpt)); await look(70); const p = x.engine.state(game.id).paused; assert.deepEqual([p.length, p[0].provider, p[0].at, p[0].pictures], [1, 'codex', 70, true]); assert.equal(String(await paint()), 'picture'); assert.match(e.spent('codex'), /reached 70%, and you keep the rest for pictures/);
  x.engine.setSettings({ stopAt: { codex: 80 } as any }); await look(49); assert.ok(!e.paused(gpt)); await look(50); assert.equal(e.paused(gpt).at, 50); await look(79); assert.equal(String(await paint()), 'picture'); await look(80); await assert.rejects(paint(), /reached the 80% they set/);
  full = 60; e.looked = {}; assert.equal(String(await paint()), 'picture', 'looks again by itself, also while agents wait'); full = 85; await look(85); x.engine.wake(true); await look(85); assert.ok(!e.paused(gpt)); assert.equal(String(await paint()), 'picture', 'the owner said to go on');
  x.engine.setSettings({ paint: false }); await look(79); assert.ok(!e.paused(gpt), 'without pictures there is nothing to keep it for'); x.engine.setSettings({ paint: true }); await look(79); assert.equal(e.paused(gpt).at, 50); x.engine.setSettings({ paintKeep: 0 }); await look(79); assert.ok(!e.paused(gpt)); assert.equal(x.engine.settings.get().stopAt.claude, 0); x.engine.shutdown();
});
test('when one plan is used up the other account carries on, and hands back when it returns', async () => {
  const resets = Date.now() + 3_600_000, limit: RunResult = { ok: false, stopped: false, error: "You've hit your session limit", limit: { resets } as any, undelivered: [] }, ok: RunResult = { ok: true, stopped: false, undelivered: [] }, seen: [string, string, RunOptions][] = []; let empty = new Set(['claude']), standby = true;
  const x = setup(async () => {}, { review: true, maxAgents: 1 }), d = (x.engine as any).d, as = (p: string): Runner => (r) => { const who = r.tools.some((t) => t.name === 'finish_check') ? 'check' : r.tools.some((t) => t.name === 'submit_for_review') ? 'agent' : 'lead'; seen.push([p, who, r]); r.onEvent({ kind: 'session', id: `${p}-${who}` });
    return { push: () => false, stop: () => {}, done: (async () => { if (who === 'agent') { write(r, `${p}.txt`, String(seen.length)); r.onEvent({ kind: 'text', text: `Halfway on ${p}` }); } if (who === 'lead') r.onEvent({ kind: 'text', text: `Hi from ${p}` }); if (empty.has(p)) return limit;
      if (who === 'agent') await r.tools.find((t) => t.name === 'submit_for_review')!.run(SUB); if (who === 'check') await r.tools.find((t) => t.name === 'finish_check')!.run({ ok: true, report: 'Good', fixes: '' }); return ok; })() }; };
  d.runner = as('claude'); d.codex = as('codex'); d.standby = (p: string) => p === 'codex' && standby; const game = await x.engine.createGame('Switch'), wait = async (f: () => boolean) => { for (let i = 0; i < 500 && !f(); i++) await new Promise((r) => setTimeout(r, 20)); assert.ok(f(), JSON.stringify(seen.map(([p, w]) => `${p} ${w}`))); };
  const a = x.add(game.id, 'Boat'); await wait(() => x.engine.task(a).status === 'review' && !x.engine.state(game.id).tasks[0].busy); assert.deepEqual(seen.map(([p, w]) => `${p} ${w}`), ['claude agent', 'codex agent', 'codex check']);
  const next = seen[1][2]; assert.equal(next.resume ?? null, null); assert.match(next.prompt, /Another agent already worked on this[\s\S]*Halfway on claude/); assert.ok(existsSync(join(x.engine.dir(a), 'claude.txt')), 'nothing is lost'); assert.equal((x.engine.state(game.id).paused[0] as any).by, 'codex');
  // The orchestrator notices it in the middle of its work.
  (x.engine as any).rest.pauses = []; seen.length = 0; x.engine.chat(game.id, 'Plan a harbour'); await wait(() => seen.length === 2 && !x.engine.state(game.id).leadBusy); assert.deepEqual(seen.map(([p]) => p), ['claude', 'codex']); assert.match(seen[1][2].prompt, /taking over this conversation[\s\S]*Plan a harbour[\s\S]*you carry on with it/); assert.ok(x.engine.state(game.id).messages.some((m: any) => /Claude usage is used up, so the orchestrator goes on with ChatGPT until it is back/.test(m.text)));
  // Back again: the chosen one goes on.
  empty = new Set(); x.engine.wake(true); seen.length = 0; x.engine.chat(game.id, 'Thanks'); await wait(() => seen.length === 1); assert.equal(seen[0][0], 'claude');
  // Both used up, or not wanted, or no other account: it waits.
  const by = () => (x.engine.state(game.id).paused[0] as any).by, use = (p: string) => (x.engine as any).usedUp(p, { resets }); use('claude'); assert.equal(by(), 'codex'); x.engine.setSettings({ switchOver: false }); assert.equal(by(), undefined); x.engine.setSettings({ switchOver: true }); standby = false; assert.equal(by(), undefined); standby = true; use('codex'); assert.equal(by(), undefined);
  // An agent that never switches waits, while the others go on.
  x.engine.wake(true); x.engine.setSettings({ review: false }); const kind = x.engine.saveKind({ name: 'Car Modeler', role: 'scripter', about: '', count: 1, provider: 'claude', model: 'claude-opus-5-6', effort: 'xhigh', stay: true }), before = seen.length; use('claude'); assert.deepEqual((x.engine.state(game.id).paused[0] as any).stay, ['Car Modeler']);
  const car = x.db.run(`INSERT INTO tasks(game_id,title,role,kind,brief,depends_on,created,updated) VALUES(?,'Car','scripter',?,'Car','[]',1,1)`, game.id, kind.id), lamp = x.add(game.id, 'Lamp'); await wait(() => x.engine.task(lamp).status === 'review'); assert.equal(x.engine.task(car).status, 'queued'); assert.ok(seen.slice(before).every(([p]) => p === 'codex'));
  x.engine.wake(true); await wait(() => x.engine.task(car).status === 'review'); assert.equal(seen.at(-1)![0], 'claude'); x.engine.setSettings({ ai: { modeler: { ...x.engine.getSettings().ai.modeler, stay: true } } as any }); assert.equal(openSettings(x.db, (x.engine as any).d.cfg).get().ai.modeler.stay, true); use('claude'); use('codex');
  const n = seen.length; x.engine.chat(game.id, 'Hello?'); await new Promise((r) => setTimeout(r, 60)); assert.equal(seen.length, n); x.engine.wake(true);
  // A third account takes what the second cannot: Claude first, then ChatGPT, then Gemini, each with the thinking time of the job.
  const e = x.engine as any, on = (provider: string, effort = 'xhigh') => { const r = e.now({ provider, model: 'm', effort }, 'scripter'); return `${r.provider} ${r.effort}`; }; let third = true; d.gemini = as('gemini'); d.standby = (p: string) => p !== 'gemini' || third;
  assert.equal(on('gemini'), 'gemini xhigh'); use('claude'); assert.equal(on('claude'), 'codex high'); use('codex'); assert.equal(on('claude'), 'gemini xhigh'); assert.equal(on('codex'), 'gemini xhigh'); third = false; assert.equal(on('claude'), 'claude xhigh'); third = true; use('gemini'); assert.equal(on('claude'), 'claude xhigh'); assert.equal(on('gemini'), 'gemini xhigh');
  x.engine.wake(true); use('gemini'); assert.match(on('gemini'), /^claude /); x.engine.wake(true); use('claude'); use('codex'); seen.length = 0; x.engine.chat(game.id, 'Still there?'); await wait(() => seen.length === 1 && !x.engine.state(game.id).leadBusy); assert.equal(seen[0][0], 'gemini'); assert.ok(x.engine.state(game.id).messages.some((m: any) => /Hi from gemini/.test(m.text))); x.engine.wake(true);
});
test('agents write to each other and to the orchestrator, and can wait for the answer', async () => {
  const got: Record<string, string[]> = {}, go: Record<string, () => void> = {}, tools: Record<string, (n: string, a?: any) => Promise<any>> = {};
  const x = setup(async () => {}, { lead: (r) => ({ push: () => false, stop: () => {}, done: (async () => { const m = /agent of task (\d+).* writes to you: (.*)/.exec(r.prompt); if (m) await r.tools.find((t) => t.name === 'message_agent')!.run({ id: Number(m[1]), text: `Yes: ${m[2]}` }); return { ok: true, stopped: false, undelivered: [] }; })() }) }), d = (x.engine as any).d, lead = d.runner; d.patience = 150;
  d.runner = (r: RunOptions) => { if (!r.tools.some((t) => t.name === 'message_teammate')) return lead(r); const who = /Lamp/.test(r.prompt) ? 'Lamp' : 'Table'; got[who] = []; tools[who] = async (n, a = {}) => r.tools.find((t) => t.name === n)!.run(a);
    return { push: (m: string) => { got[who].push(m); return true; }, stop: () => go[who](), done: new Promise<void>((ok) => { go[who] = ok; }).then(async () => { write(r, `${who}.txt`, 'x'); await r.tools.find((t) => t.name === 'submit_for_review')!.run(SUB); return { ok: true, stopped: false, undelivered: [] }; }) }; };
  const game = await x.engine.createGame('Talk'), a = x.add(game.id, 'Table'), b = x.add(game.id, 'Lamp'), wait = async (f: () => unknown) => { for (let i = 0; i < 400 && !f(); i++) await new Promise((r) => setTimeout(r, 20)); assert.ok(f()); }; await wait(() => tools.Table && tools.Lamp);
  const list = JSON.parse(await tools.Table('teammates')); assert.deepEqual([list.length, list[0].id, list[0].task, list[0].status], [1, b, 'Lamp', 'running']); assert.ok(list[0].runs_on);
  // One waits, the other answers: the answer is the tool's result, not another message.
  const asked = tools.Table('message_teammate', { to: b, text: 'How wide is your foot?', wait: true }); await wait(() => got.Lamp.length); assert.match(got.Lamp[0], /teammate and not the owner: How wide is your foot\?/); await tools.Lamp('message_teammate', { to: a, text: '2 studs', wait: false }); assert.equal(await asked, 'The answer: 2 studs'); assert.equal(got.Table.length, 0);
  assert.match(await tools.Table('message_teammate', { to: b, text: 'Thanks', wait: false }), /^Sent/); assert.match(await tools.Table('message_teammate', { to: b, text: 'Still there?', wait: true }), /^No answer yet\. Go on/);
  // Somebody else's message ends the waiting.
  const more = tools.Table('message_teammate', { to: b, text: 'And how high?', wait: true }); x.engine.message(a, 'Make it round'); assert.match(await more, /another message for you/); assert.match(got.Table[0], /Message from the owner: Make it round/);
  assert.equal(await tools.Lamp('message_teammate', { to: 0, text: 'is red fine?', wait: true }), 'The orchestrator answers: Yes: is red fine?');
  assert.deepEqual(x.db.all<any>(`SELECT text FROM events WHERE task_id=? AND kind='mate' ORDER BY id`, b).map((e) => e.text).slice(0, 2), ['From "Table": How wide is your foot?', 'To "Table": 2 studs']);
  await assert.rejects(tools.Lamp('message_teammate', { to: b, text: 'x', wait: false }), /That is you/); await assert.rejects(tools.Lamp('message_teammate', { to: 999, text: 'x', wait: false }), /no teammate 999/);
  go.Table(); await x.until(a, 'review'); await assert.rejects(tools.Lamp('message_teammate', { to: a, text: 'x', wait: false }), /handed its work in/); go.Lamp(); await x.until(b, 'review');
});
test('the owner deletes settled rules, accepts a clean-up in part and puts it back, and nobody is started for it', async () => {
  const heard: string[] = [], lead: RunOptions[] = []; let end = () => {}, submit = false;
  const x = setup(async (o, use, stopped) => { if (!submit) return void await stopped; write(o, 'a.txt', String(Math.random())); await use('submit_for_review', SUB); }, { lead: (r) => { lead.push(r); r.onEvent({ kind: 'session', id: 'lead' }); r.onEvent({ kind: 'text', text: 'Ok' }); const said: string[] = []; return { push: (t) => { heard.push(t); said.push(t); return true; }, stop: () => end(), done: new Promise((ok) => { end = () => ok({ ok: true, stopped: false, undelivered: said }); }) }; } });
  const old = (x.engine as any).d.runner; (x.engine as any).d.runner = (r: RunOptions) => { const h = old(r); return r.tools.some((t) => t.name === 'submit_for_review') ? { ...h, push: (t: string) => { heard.push(`agent ${t}`); return true; } } : h; };
  const game = await x.engine.createGame('Rules'), id = game.id, idle = async () => { for (let i = 0; i < 200 && x.engine.state(id).leadBusy; i++) await new Promise((r) => setTimeout(r, 10)); }, rules = () => x.engine.state(id).decisions, now = () => rules().map((r) => r.text), tool = (n: string, a: any) => lead.at(-1)!.tools.find((t) => t.name === n)!.run(a) as Promise<string>;
  x.engine.chat(id, 'Hi'); for (const t of ['Nobody presses Play', 'Cars cost 100', 'Cars cost 200', 'Coins are gold', 'Coins look golden', 'Tests are quiet']) await tool('save_decision', { text: t });
  const a = x.add(id, 'Worker'); for (let i = 0; i < 200 && !x.runs.some((r) => r.prompt.includes('Worker')); i++) await new Promise((r) => setTimeout(r, 10));
  // Working ones hear it at once, and nobody runs again only because of it.
  assert.throws(() => x.engine.deleteRule(id, rules()[0].id, 'Another text'), /not in the list/); x.engine.deleteRule(id, rules()[0].id, 'Nobody presses Play'); assert.equal(heard.length, 2); for (const h of heard) assert.match(h, /no longer apply[^]*- Nobody presses Play/); end(); await idle(); await new Promise((r) => setTimeout(r, 50)); assert.equal(lead.length, 1); assert.equal(x.engine.state(id).unread, 0);
  assert.doesNotMatch(x.engine.state(id).messages.map((m: any) => m.text).join(), /Play/); x.engine.chat(id, 'Clean up'); assert.match(lead[1].prompt, /no longer apply[^]*Nobody presses Play[^]*Clean up/); assert.doesNotMatch(lead[1].system, /Nobody presses Play/); assert.match(lead[1].system, /- Cars cost 100/);
  // An agent that stopped hears it when it goes on, and a task written before knows it from its brief.
  x.engine.stop(a); await x.until(a, 'stopped'); const list = (await tool('list_settled', {})).split('\n').map((l) => Number(l.split(':')[0])); assert.equal(list.length, 5);
  for (const [c, why] of [[{ changes: [], contradictions: [] }, /nothing in it/], [{ changes: [{ rules: [999], why: 'x' }], contradictions: [] }, /no rule 999/], [{ changes: [{ rules: [list[0]], why: 'x' }], contradictions: [{ rules: [list[0], list[1]], about: 'x' }] }, /twice/], [{ changes: [{ rules: [list[2]], text: 'Coins are gold', why: 'x' }], contradictions: [] }, /stay the same/]] as const) await assert.rejects(async () => tool('propose_cleanup', c), why);
  await tool('propose_cleanup', { changes: [{ rules: [list[2], list[3]], text: 'Coins are golden', why: 'Says the same' }, { rules: [list[4]], why: 'Old' }], contradictions: [{ rules: [list[0], list[1]], about: 'Two prices' }] }); await assert.rejects(async () => tool('propose_cleanup', { changes: [{ rules: [list[4]], why: 'Old' }], contradictions: [] }), /not answered/);
  const before = now(); assert.equal(before.length, 5, 'nothing changes by proposing'); end(); await idle(); const q = x.engine.state(id).questions.at(-1) as any; assert.throws(() => x.engine.cleanRules(q.id, [], {}), /at least one/); assert.throws(() => x.engine.cleanRules(q.id, [0], { 0: list[4] }), /not part/);
  x.engine.cleanRules(q.id, [0], { 0: list[1] }); assert.deepEqual(now(), ['Cars cost 200', 'Coins are golden', 'Tests are quiet']); assert.throws(() => x.engine.cleanRules(q.id, [1], {}), /already answered/); await new Promise((r) => setTimeout(r, 30)); assert.equal(lead.length, 2, 'accepting starts nobody');
  submit = true; x.engine.resume(a); await x.until(a, 'review'); assert.match(x.runs.at(-1)!.prompt, /no longer apply[^]*Cars cost 100[^]*These hold now:\n- Coins are golden[^]*Continue where you left off/);
  const b = x.add(id, 'Later'); x.db.update('tasks', b, { created: Date.now() + 1000 }); await x.until(b, 'review'); assert.doesNotMatch(x.runs.at(-1)!.prompt, /Nobody presses Play|Cars cost 100/); const c = x.add(id, 'Before'); await x.until(c, 'review'); assert.match(x.runs.at(-1)!.prompt, /removed these rules after[^]*- Nobody presses Play\n- Coins are gold\n- Coins look golden\n- Cars cost 100/);
  // Put back: what the owner did since then stays.
  x.engine.deleteRule(id, rules()[2].id, 'Tests are quiet'); const done = x.engine.state(id).cleaned!; assert.equal(done.changes, 2); x.engine.putRulesBack(id, done.id); assert.deepEqual(now(), before.slice(0, 4)); assert.equal(x.engine.state(id).cleaned, null); assert.throws(() => x.engine.putRulesBack(id, done.id), /cannot be put back/);
  x.engine.chat(id, 'Next'); assert.match(lead[2].prompt, /do not propose them again unless asked: "Tests are quiet"[^]*took the last clean-up back[^]*Next/); end(); await idle();
  // A lost conversation starts from the chat, and is told what no longer counts.
  x.db.update('games', id, { provider: '' }); x.engine.chat(id, 'Again'); assert.match(lead[3].prompt, /taking over[^]*They no longer apply, whatever was said[^]*- Nobody presses Play[^]*Again/); assert.doesNotMatch(lead[3].prompt.split('They no longer apply')[1], /Cars cost 100/); end(); await idle();
});
test('a map change is checked when it is handed in, and an approved one stays as it is', async () => {
  const f = 'Assets/MapChanges/01-Hill.luau', hill = (about: string) => `return { about = "${about}", changes = { { op = "fill", at = { 0, 0, 0 }, size = { 8, 8, 8 }, material = "Grass" }, { op = "remove", path = "Workspace.Shed" } } }`;
  const x = setup(async (o, use) => {
    if (/Second/.test(o.prompt)) { write(o, f, hill('Another hill.')); await assert.rejects(use('submit_for_review', SUB), /approved already[^]*next number/); await git(o.cwd, 'checkout', o.cwd ? 'HEAD~1' : '', '--', f); write(o, f.replace('01', '02'), hill('Another hill.')); return void await use('submit_for_review', SUB); }
    write(o, f, 'return { about = "Hill" }'); await assert.rejects(use('check_map_changes', {}), /must return/); await assert.rejects(use('submit_for_review', SUB), /must return/); write(o, f, hill('A hill.')); assert.equal(await use('check_map_changes', {}), '01-Hill: A hill. It changes the ground in 1 step, removes 1 thing.'); await use('submit_for_review', SUB); });
  const game = await x.engine.createGame('Hills'), a = x.add(game.id, 'First'); await x.until(a, 'review'); assert.match(x.pending(a).checks, /Map change 01-Hill: A hill\./); await x.engine.decide(x.pending(a).id, 'approve', '');
  const b = x.add(game.id, 'Second'); await x.until(b, 'review'); assert.match(x.pending(b).checks, /02-Hill: Another/); assert.doesNotMatch(x.pending(b).checks, /01-Hill/);
});
test('a task whose work is already in the game ends as done, and what needed it can start', async () => {
  let first = true;
  const x = setup(async (o, use) => {
    if (!first) { write(o, 'b.txt', 'x'); await use('submit_for_review', SUB); return; } first = false;
    await assert.rejects(use('submit_for_review', SUB), /call nothing_to_change/); write(o, 'a.txt', 'x'); await assert.rejects(use('nothing_to_change', { why: 'It is there' }), /Your copy has changes: a\.txt/);
    rmSync(join(o.cwd, 'a.txt')); await use('nothing_to_change', { why: 'The ID is already in the event.' });
  });
  const game = await x.engine.createGame('Already'), a = x.add(game.id, 'A'), b = x.add(game.id, 'B', [a]); await x.until(a, 'unneeded'); assert.equal(x.engine.task(a).line, 'The ID is already in the event.'); assert.equal(x.engine.task(a).error, null);
  await x.until(b, 'review'); assert.equal(x.pending(a), undefined); assert.throws(() => x.engine.message(a, 'More'), /finished/);
});

test('work that was handed in just as its agent was stopped still reaches the review', async () => {
  const x = setup(async (o, use, stopped) => { write(o, 'src/shared/A.luau', 'return 1\n'); await use('submit_for_review', SUB); if (x.runs.length === 1) await stopped; });
  const game = await x.engine.createGame('Late'), a = x.add(game.id, 'A'); for (let i = 0; i < 300 && !x.pending(a); i++) await new Promise((r) => setTimeout(r, 20));
  x.engine.stop(a); await x.until(a, 'stopped'); x.engine.resume(a); await x.until(a, 'review'); assert.equal(x.pending(a).version, 1); assert.equal((await x.engine.decide(x.pending(a).id, 'approve', '')).outcome, 'approved');
});

test('an agent near the end of its steps is told to hand in, and one that still runs out says so and can go on', async () => {
  const heard: string[] = []; let again = false; const x = setup(async (o, use) => {
    write(o, 'a.txt', String(Math.random())); o.onEvent({ kind: 'tool', name: 'Write', input: { file_path: 'a.txt' } }); if ((/Slow/.test(o.prompt) || /new one\. Go on/.test(o.prompt)) && !again) throw new Error(OUT_OF_STEPS); if (again) return void await use('submit_for_review', SUB);
    heard.push(o.nearEnd!(25, false), o.nearEnd!(8, true)); await use('submit_for_review', SUB); heard.push(o.nearEnd!(3, true)); throw new Error(OUT_OF_STEPS); });
  const game = await x.engine.createGame('Steps'), more = (x.engine as any).more as Map<number, number>, a = x.add(game.id, 'Quick'); more.set(a, 3); await x.until(a, 'review'); assert.match(heard[0], /about 25 steps[^]*Start nothing new[^]*submit_for_review[^]*still missing/); assert.match(heard[1], /Only about 8 steps[^]*submit_for_review now/); assert.equal(heard[2], '', 'nothing more once it handed in'); assert.equal(x.engine.task(a).error, null, 'what it handed in counts');
  assert.equal(x.db.all(`SELECT id FROM events WHERE task_id=? AND text LIKE 'Heard that about%'`, a).length, 2);
  const c = x.add(game.id, 'Early'); await x.until(c, 'review'); assert.equal(heard[3], ''); assert.match(heard[4], /a new one goes on by itself/);
  const n = x.runs.length, b = x.add(game.id, 'Slow'); await x.until(b, 'failed'); const own = x.runs.slice(n); assert.equal(own.length, 4, 'three times it goes on by itself'); assert.match(own[1].prompt, /Go on where you stopped/); assert.match(x.engine.task(b).error!, /used up the steps[^]*kept[^]*resume/); again = true; x.engine.resume(b); await x.until(b, 'review');
});
test('a run that fails before it starts loses nothing', async () => {
  let down = false;
  const x = setup(async (o, use) => { if (down) throw new Error('not signed in'); o.onEvent({ kind: 'text', text: 'ok' }); write(o, 'a.txt', o.prompt); await use('submit_for_review', SUB); });
  const game = await x.engine.createGame('Test Seven'); down = true;
  const a = x.add(game.id, 'A'); await x.until(a, 'failed'); assert.equal(x.engine.task(a).session_id, null);
  down = false; x.engine.resume(a); await x.until(a, 'review'); assert.match(x.runs.at(-1)!.prompt, /Task 1: A/);
  down = true; await x.engine.decide(x.pending(a).id, 'change', 'Bigger please'); await x.until(a, 'failed');
  down = false; x.engine.resume(a); await x.until(a, 'review'); assert.match(x.runs.at(-1)!.prompt, /Bigger please/);
});

test('work that stopped because Claude was signed out carries on after signing in', async () => {
  let out = true;
  const x = setup(async (o, use) => { if (out) throw new Error(SIGNED_OUT); write(o, 'a.txt', 'x'); await use('submit_for_review', SUB); });
  let told = 0; x.engine.on('signed-out', () => told++);
  const game = await x.engine.createGame('Test Eight'), a = x.add(game.id, 'A'); await x.until(a, 'failed'); assert.equal(told, 1);
  out = false; x.engine.signedIn(); await x.until(a, 'review');
});

test('the Codex sign-in button runs the sign-in program and notices success and giving up', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rgm sign in-')); cleanup.push(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  // a stand-in: the first sign-in is given up, the second one works
  const exe = join(dir, 'codex.cmd'); writeFileSync(exe, '@echo off\r\nif "%2"=="status" (if exist "%~dp0in" (echo yes) else (echo no))\r\nif "%2"=="go" (if exist "%~dp0once" (echo x>"%~dp0in") else (echo x>"%~dp0once"))\r\nexit\r\n');
  const seen: SignIn[] = [], s = programSignIn({ exe: () => exe, env: () => process.env, status: ['login', 'status'], login: ['login', 'go'], isIn: (_f, out) => /yes/.test(out) }, (v) => seen.push(v));
  const reach = async (v: SignIn) => { for (let i = 0; i < 300 && s.state() !== v; i++) await new Promise((r) => setTimeout(r, 50)); assert.equal(s.state(), v); };
  assert.equal(await s.check(), false); s.start(); s.start(); await reach('unfinished'); s.start(); await reach('in');
  assert.deepEqual(seen, ['out', 'signing-in', 'unfinished', 'signing-in', 'in']);
});

test('the owner\'s Claude Code is noticed when installed, updated and signed in, and an API key can take over', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rgm claude-')); cleanup.push(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  const exe = join(dir, 'claude.cmd'), db = openDb(join(dir, 't.db')); cleanup.push(() => db.close()); const install = (v: string) => writeFileSync(exe, `@echo off\r\nif "%1"=="--version" echo ${v} (Claude Code)\r\nif "%2"=="status" (if exist "%~dp0in" (echo {"loggedIn":true,"authMethod":"claude.ai"}) else (echo {"loggedIn":false}))\r\n`);
  let answer = 200; const asked: string[] = [], seen: string[] = [], ask = (async (_u: string, o: any) => { asked.push(o.headers['x-api-key']); if (!answer) throw new Error('offline'); return new Response('{}', { status: answer }); }) as any;
  const make = () => { const a = claudeAccount({ db, dataDir: dir, changed: (s) => seen.push(s), find: () => existsSync(exe) ? exe : null, ask }); cleanup.push(a.stop); return a; }, a = make(), state = async () => { await a.check(); return a.info().state; };
  assert.equal(await state(), 'missing'); install('2.0.9'); const early = a.check(), late = a.check(); await early; assert.equal(a.info().state, 'old', 'a check overtaken by a newer one waits for its answer'); await late; assert.equal(await state(), 'old'); await new Promise((r) => setTimeout(r, 20)); install('2.1.400'); assert.equal(await state(), 'out');
  writeFileSync(join(dir, 'in'), ''); assert.equal(await state(), 'in'); assert.equal(a.info().payPerUse, false); assert.equal(a.program().exe, exe); assert.deepEqual(seen, ['missing', 'old', 'out', 'in']);
  const key = 'sk-ant-api03-test_key-1234567890'; assert.match(await a.use('hello'), /not a Claude API key/); assert.equal(asked.length, 0, 'other text is not sent anywhere');
  answer = 401; assert.match(await a.use(key), /does not accept/); answer = 0; assert.match(await a.use(key), /Could not reach/); assert.equal(a.info().mode, 'plan', 'a key that was not confirmed is not used'); assert.notEqual(a.program().env.ANTHROPIC_API_KEY, key);
  answer = 200; assert.equal(await a.use(` ${key}\n`), ''); assert.deepEqual([a.info().mode, a.info().state, a.program().env.ANTHROPIC_API_KEY], ['key', 'in', key]); assert.ok(a.program().exe!.endsWith('claude.exe'), 'nothing has to be installed for a key');
  assert.ok(!JSON.stringify([a.info(), db.all('SELECT * FROM settings')]).includes('test_key'), 'the key is neither shown nor in the database');
  const b = make(); assert.equal((await b.check(), b.info().state), 'no-key'); answer = 0; await b.restore(key); assert.equal(b.info().state, 'in', 'being offline does not take the key away'); answer = 401; await b.refused(); assert.equal(b.info().state, 'bad-key');
  await a.set('plan'); assert.notEqual(a.program().env.ANTHROPIC_API_KEY, key); assert.equal(a.info().hasKey, true); assert.equal(a.keyUse(), 'beside'); assert.equal(a.program(true).env.ANTHROPIC_API_KEY, key);
  await a.forget(); assert.equal(a.keyUse(), null); assert.notEqual(a.program(true).env.ANTHROPIC_API_KEY, key); answer = 200; a.keepPlan(); assert.equal(await a.use(key), ''); assert.deepEqual([a.info().mode, a.keyUse()], ['plan', 'beside'], 'a key saved beside the plan does not replace it'); answer = 401; await a.refused(); assert.deepEqual([a.info().state, a.info().keyBad, a.keyUse()], ['in', true, null]); await a.forget(); assert.equal(a.info().hasKey, false); assert.equal(older('2.1.99', '2.1.314'), true); assert.equal(older('2.2.0', '2.1.314'), false);
});

test('a new game is saved where you choose, never over something else, and its description starts the orchestrator', async () => {
  const x = setup(async () => {}), place = mkdtempSync(join(tmpdir(), 'rgm place-')); cleanup.push(() => rmSync(place, { recursive: true, force: true }));
  const game = await x.engine.createGame(' Sky  Farm! ', place, 'Grow things on islands');
  assert.equal(game.path, join(place, 'sky-farm')); await clean(game.path);
  assert.equal(x.runs[0].prompt, 'Grow things on islands'); assert.equal(x.engine.defaultFolder(), place);
  writeFileSync(join(game.path, 'mine.txt'), 'keep');
  await assert.rejects(x.engine.createGame('Sky Farm', place), /already a "sky-farm" folder/); assert.equal(readFileSync(join(game.path, 'mine.txt'), 'utf8'), 'keep');
  await assert.rejects(x.engine.createGame('A', join(place, 'nope')), /does not exist/); await assert.rejects(x.engine.createGame('A', 'games'), /full folder path/); await assert.rejects(x.engine.createGame('!!', place), /letter or number/);
  assert.equal((await x.engine.createGame('Quiet', place)).name, 'Quiet'); assert.equal(x.runs.length, 1, 'no description, no run');
});

test('an agent can delete its own files and nothing outside its folder', async () => {
  const x = setup(async (o, use) => {
    write(o, 'keep.txt', 'x'); write(o, 'junk.txt', 'x'); await use('delete_file', { path: 'junk.txt' });
    for (const path of ['../../t.db', join(x.cfg.dataDir, 't.db'), '.git', 'src', 'nope.txt']) await assert.rejects(use('delete_file', { path }), /no such file/);
    await use('submit_for_review', SUB);
  });
  const game = await x.engine.createGame('Test Nine'), a = x.add(game.id, 'A'); await x.until(a, 'review');
  assert.deepEqual((await x.engine.reviewFiles(x.pending(a).id)).map((f) => f.path), ['keep.txt']); assert.ok(existsSync(join(x.cfg.dataDir, 't.db')));
});

test('a saved style reaches the agent, whose pictures it may open but not change', async () => {
  const x = setup(async (o, use) => { write(o, 'a.txt', 'x'); await use('submit_for_review', { ...SUB, method: '- red, 4 studs' }); });
  const pic = join(x.cfg.dataDir, 'p.png'); writeFileSync(pic, 'png');
  const s = x.engine.styles.save(null, { name: 'Toy Cars', about: 'Cars', guide: 'Wheels are 2 studs.', roles: ['scripter'], careful: true }, [pic]);
  const game = await x.engine.createGame('Test Ten'); x.engine.chat(game.id, 'hi'); assert.match(x.runs[0].system, /toy-cars: Toy Cars/);
  await x.runs[0].tools.find((t) => t.name === 'create_task')!.run({ title: 'Car', agent: 'scripter', brief: 'A car', depends_on: [], styles: [s.id], careful: false });
  const id = x.engine.state(game.id).tasks[0].id; await x.until(id, 'review'); const run = x.runs.at(-1)!;
  assert.match(run.prompt, /Wheels are 2 studs/); assert.equal(run.effort, 'xhigh');
  const file = x.engine.styles.picture(s.id, s.pictures[0]); assert.ok(run.prompt.includes(file));
  assert.equal(run.gate('Read', { file_path: file }).allow, true); assert.equal(run.gate('Write', { file_path: file, content: '' }).allow, false); assert.equal(run.gate('Edit', { file_path: file }).allow, false);
  assert.equal(run.gate('Read', { file_path: join(x.cfg.libraryDir, 'styles') }).allow, false, 'only that style');
  assert.match(x.engine.styleFromReview(x.pending(id).id).guide, /red, 4 studs/);
  await assert.rejects(async () => x.runs[0].tools.find((t) => t.name === 'create_task')!.run({ title: 'B', agent: 'scripter', brief: 'b', depends_on: [], styles: ['nope'], careful: false }), /no such style/);
  x.engine.styles.remove(s.id); assert.ok(!x.engine.styles.list().some((y) => y.id === s.id)); assert.equal(readdirSync(join(x.cfg.libraryDir, 'removed')).length, 1);
});

test('what is in a game can be kept in the library and used in another game', async () => {
  const x = setup(async (o, use) => { write(o, 'Assets/Models/Red Car/Red Car.glb', GLB); write(o, 'Assets/Models/Red Car/textures/a.png', 'a'); write(o, 'Assets/Source/Red Car.vforge', 'src'); write(o, 'src/shared/A.luau', 'return 1\n'); await use('submit_for_review', { summary: 'A **red** car.', how_to_check: 'Look', method: '- 12 studs long' }); });
  const one = await x.engine.createGame('One', undefined, 'Hi'), two = await x.engine.createGame('Two'), a = x.add(one.id, 'Car'); await x.until(a, 'review'); assert.deepEqual(await x.engine.gameLibrary(one.id), [], 'nothing before it is approved');
  mkdirSync(join(x.cfg.dataDir, 'shots'), { recursive: true }); writeFileSync(join(x.cfg.dataDir, 'shots', 'car.png'), 'png'); x.db.run(`UPDATE tasks SET role='modeler' WHERE id=?`, a); x.db.run(`INSERT INTO events(game_id, task_id, kind, text, image, created) VALUES(?,?,'image','',?,1)`, one.id, a, 'car.png'); await x.engine.decide(x.pending(a).id, 'approve', '');
  x.db.run('INSERT INTO decisions(game_id, text, created) VALUES(?,?,1)', one.id, 'Cars are realistic'); const items = await x.engine.gameLibrary(one.id);
  assert.deepEqual(items.map((i) => [i.id, i.kind, i.name, i.about.length > 0, i.guide, i.pictures, i.saved]), [['model-Red Car', 'model', 'Car', true, '- 12 studs long', ['/shots/car.png'], null]], 'no design choices by themselves'); assert.deepEqual(x.engine.styles.list(), []);
  assert.deepEqual([await x.engine.keep(one.id, 'model-Red Car'), await x.engine.keep(one.id, 'model-Red Car'), x.engine.styleFromReview(x.pending(a).id).id, x.engine.styleFromReview(x.pending(a).id).id], ['model-car', 'model-car', 'car', 'car'], 'saving twice makes one'); await assert.rejects(x.engine.keep(one.id, 'model-Nope'), /no longer/);
  assert.ok((await x.engine.gameLibrary(one.id)).every((i) => i.saved)); assert.deepEqual([x.engine.models.list().length, x.engine.models.get('car').pictures.length, x.engine.models.get('car').game], [1, 1, 'One']);
  writeFileSync(join(two.path, 'mine.txt'), 'not committed'); assert.equal(await x.engine.useModel(two.id, 'car'), 'Red Car'); for (const f of ['Assets/Models/Red Car/Red Car.glb', 'Assets/Models/Red Car/textures/a.png', 'Assets/Source/Red Car.vforge']) assert.ok(existsSync(join(two.path, f)), f);
  assert.equal((await git(two.path, 'status', '--porcelain')).trim(), '?? mine.txt', 'only the model is committed'); await assert.rejects(x.engine.useModel(two.id, 'car'), /already has a model/); await assert.rejects(x.engine.useModel(one.id, 'car'), /already has a model/); await clean(one.path);
  const there = await x.engine.gameLibrary(two.id); assert.deepEqual(there.map((i) => [i.name, i.pictures.length, i.saved]), [['Car', 1, 'model-car']], 'it is known in the other game too');
  // Several at once: what cannot be added is named, and the orchestrator hears of all of them in one note.
  const four = await x.engine.createGame('Four', undefined, 'Hi'), own = { name: 'Car', path: join(one.path, 'Assets/Models/Red Car/Red Car.glb'), key: 'b' }; const bus = x.engine.models.add({ name: 'Bus', about: '', how: '', file: 'Bus', by: 'Eve', share: 's' }, { glb: own.path, textures: [], sources: [], pictures: [] });
  const many = await x.engine.useModels(four.id, ['car', 'nope', bus.id, 'car']); assert.deepEqual(many.added, { car: 'Red Car', [bus.id]: 'Bus' }); assert.deepEqual(Object.keys(many.failed), ['nope']); await clean(four.path);
  assert.deepEqual(Object.keys((await x.engine.useModels(four.id, ['car'])).failed), ['car'], 'it is there already'); x.engine.models.remove(bus.id);
  // The orchestrator can only ask for it; the owner decides.
  const three = await x.engine.createGame('Three', undefined, 'Hi'), lead = x.runs.at(-1)!; assert.match(lead.system, /car: Car\. A \*\*red/); const ask = () => lead.tools.find((t) => t.name === 'use_saved_model')!.run({ id: 'car', reason: 'For the race.' });
  await ask(); x.engine.answer((x.engine.state(three.id).questions[0] as any).id, 'No'); assert.equal(existsSync(join(three.path, 'Assets/Models/Red Car')), false); await ask(); x.engine.answer((x.engine.state(three.id).questions[1] as any).id, 'Add it');
  for (let i = 0; i < 300 && !x.runs.some((r) => /in the game now, as ReplicatedStorage\.Models\.Red Car/.test(r.prompt)); i++) await new Promise((r) => setTimeout(r, 20)); assert.ok(existsSync(join(three.path, 'Assets/Models/Red Car/Red Car.glb'))); assert.ok(x.runs.some((r) => /in the game now, as/.test(r.prompt)));
  assert.equal(x.engine.models.change('car', { name: 'Race Car', about: 'Fast' }).name, 'Race Car'); assert.throws(() => x.engine.models.get('../styles'), /no such model/); x.engine.models.remove('car'); assert.equal(x.engine.models.list().length, 0); assert.ok(readdirSync(join(x.cfg.libraryDir, 'removed')).some((f) => f.startsWith('model-car')));
});

test('the orchestrator finds what friends shared with the owner and offers it, and the owner decides', async () => {
  let there: any[] = [], n = 0; const id = 'a'.repeat(24), style = 'b'.repeat(24), box: any = {}, friends = { list: async () => there, keep: async (which: string) => {
    if (which === style) { const s = box.x.engine.styles.save(null, { name: 'Neon', about: '', guide: 'Bright', by: 'Eve (GitHub)', share: which }); return `style-${s.id}`; }
    n++; const m = box.x.engine.models.add({ name: 'Bus', about: '', how: '', file: 'Bus', by: 'Eve (GitHub)', share: which }, { glb: box.glb, textures: [], sources: [], pictures: [] }); there = there.map((x) => x.id === which ? { ...x, saved: `model-${m.id}` } : x); return `model-${m.id}`; } };
  const x = box.x = setup(async () => {}, { friends }), game = await x.engine.createGame('Pals', undefined, 'Hi'), lead = x.runs.at(-1)!, use = (name: string, a: object) => Promise.resolve().then(() => lead.tools.find((t) => t.name === name)!.run(a)) as Promise<string>; box.glb = join(x.cfg.dataDir, 'bus.glb'); writeFileSync(box.glb, GLB);
  assert.match(lead.system, /Shared with me/); assert.match(await use('look_in_library', { where: 'friends', find: '' }), /Nobody has shared/); assert.match(await use('look_in_library', { where: 'saved', find: '' }), /Nothing is saved/);
  there = [{ id, kind: 'model', name: 'Bus', about: 'A long\nred bus', tags: ['vehicle'], by: 'Eve', saved: null }, { id: style, kind: 'style', name: 'Neon', about: 'Bright signs', by: 'Eve', saved: null }];
  const all = await use('look_in_library', { where: 'friends', find: '' }); assert.match(all, new RegExp(`shared/${id}: Bus\\. By Eve\\. A long red bus \\[vehicle\\]`)); assert.match(all, /Neon\. By Eve\. A design choice/); assert.match(await use('look_in_library', { where: 'friends', find: 'VEHICLE red' }), /Bus/); assert.match(await use('look_in_library', { where: 'friends', find: 'boat' }), /Nothing there matches/);
  const last = () => (x.engine.state(game.id).questions as any[]).at(-1), heard = async (what: RegExp) => { for (let i = 0; i < 300 && !x.runs.some((r) => what.test(r.prompt)); i++) await new Promise((r) => setTimeout(r, 20)); assert.ok(x.runs.some((r) => what.test(r.prompt)), String(what)); };
  await use('use_saved_model', { id: `shared/${id}`, reason: 'For the road.' }); assert.match(last().question, /Add "Bus" from Eve to this game\? For the road/); x.engine.answer(last().id, 'No'); assert.equal(n, 0, 'nothing is fetched before a yes');
  await use('use_saved_model', { id: `shared/${id}`, reason: 'For the road.' }); x.engine.answer(last().id, 'Add it'); await heard(/in the library now, and in the game as ReplicatedStorage\.Models\.Bus/); assert.ok(existsSync(join(game.path, 'Assets/Models/Bus/Bus.glb'))); await clean(game.path);
  assert.match(await use('look_in_library', { where: 'friends', find: 'bus' }), /In the library already, as bus/); await assert.rejects(use('use_saved_model', { id: `shared/${id}`, reason: 'Again.' }), /already has a model called Bus/); assert.equal(n, 1);
  await use('use_saved_model', { id: `shared/${style}`, reason: 'For the signs.' }); assert.match(last().question, /Save the design choice "Neon" from Eve/); x.engine.answer(last().id, 'Save it'); await heard(/as the saved style neon/);
  await assert.rejects(use('use_saved_model', { id: `shared/${'c'.repeat(24)}`, reason: 'x' }), /not shared with the owner any more/);
});

test('what the orchestrator did not read survives Stop, an error, closing the app and removing the game, and is told once', async () => {
  let now: { o: RunOptions; queue: string[]; end: (r: Partial<RunResult>) => void } | undefined;
  const lead: Runner = (o) => {
    let open = true, end = (_r: Partial<RunResult>) => {}; const queue: string[] = [], done = new Promise<RunResult>((ok) => { end = (r) => { open = false; now = undefined; ok({ ok: !r.error && !r.stopped, stopped: false, undelivered: queue.splice(0), ...r }); }; });
    now = { o, queue, end }; return { push: (t) => open && !!queue.push(t), stop: () => { open = false; setTimeout(() => end({ stopped: true }), 30); }, done };
  };
  const x = setup(async () => {}, { lead }), game = await x.engine.createGame('Unread'), id = game.id, rest = () => new Promise((r) => setTimeout(r, 60)), left = () => x.engine.state(id).unread, /** Slow when the PC is busy, so it waits for the number, not for a time. */ waits = async (n: number, why?: string) => { await rest(); for (let i = 0; i < 100 && (now || left() !== n); i++) await rest(); assert.equal(left(), n, why); }, prompts = () => x.runs.map((r) => r.prompt);
  x.engine.chat(id, 'one'); now!.o.onEvent({ kind: 'text', text: 'On it' }); x.engine.chat(id, 'two'); x.engine.chat(id, 'three'); now!.o.onEvent({ kind: 'read', texts: now!.queue.splice(0, 1) }); assert.equal(left(), 0, 'nothing to say while it works');
  x.engine.stopLead(id); await waits(1); assert.equal(x.runs.length, 1, 'Stop does not start it again');
  const second = new Engine({ cfg: x.cfg, db: x.db, runner: (o) => { x.runs.push(o); return lead(o); }, trends: {} as any, vf: {} as any, models: () => ({ claude: CLAUDE_MODELS, codex: [], gemini: [] }) }); // the app, opened again
  assert.equal(second.state(id).unread, 1); second.chat(id, 'four'); assert.equal(prompts().at(-1), 'three\n\nfour'); now!.end({}); await waits(0); assert.equal(x.runs.length, 2);
  x.engine.chat(id, 'five'); x.engine.stopLead(id); await waits(1, 'stopped before it did anything'); x.engine.sendUnread(id); assert.equal(prompts().at(-1), 'five'); now!.end({ error: 'No internet' }); await waits(1);
  x.engine.sendUnread(id); now!.o.onEvent({ kind: 'delta', text: 'O' }); x.engine.stopLead(id); x.engine.chat(id, 'six'); for (let i = 0; i < 100 && prompts().at(-1) !== 'six'; i++) await rest(); assert.equal(prompts().at(-1), 'six', 'written after Stop: it starts again'); now!.end({}); await waits(0); const n = x.runs.length;
  x.engine.chat(id, 'seven'); await x.engine.removeGame(id); assert.equal(x.runs.length, n + 1); x.engine.putBack(id); assert.equal(left(), 1); x.engine.sendUnread(id); assert.equal(prompts().at(-1), 'seven'); now!.end({}); await waits(0);
});

test('a game can leave the app and come back, with its files, chat and tasks as they were', async () => {
  const x = setup(async (_o, _use, stopped) => { await stopped; }, { maxAgents: 1 }), game = await x.engine.createGame('Leaves', undefined, 'Hello'), other = await x.engine.createGame('Stays'), { db } = x, file = join(game.path, 'own.txt'); writeFileSync(file, 'mine');
  const running = x.add(game.id, 'Runs'), queued = x.add(game.id, 'Queued'); for (let i = 0; i < 200 && !x.engine.state(game.id).tasks[0].busy; i++) await new Promise((r) => setTimeout(r, 10));
  record(db, { who: 'agent', name: 'Scripter', session: 'z', game: game.id, task: running, provider: 'claude', model: 'm', effort: '', ms: 1 }, { cost: 2, input: 1, cached: 0, output: 1 } as any);
  await x.engine.removeGame(game.id); assert.throws(() => x.engine.game(game.id), /No such game/); assert.equal(readFileSync(file, 'utf8'), 'mine'); assert.ok(existsSync(join(game.path, '.git'))); assert.deepEqual([running, queued].map((t) => x.engine.task(t).status), ['stopped', 'stopped']);
  assert.ok(usage(db, 0, null).games.some((g) => g.name === 'Leaves (removed)')); const chats = db.all('SELECT * FROM messages WHERE game_id=?', game.id).length; assert.ok(chats > 0);
  const next = await x.engine.createGame('Next'); assert.ok(next.id > other.id && next.id !== game.id, 'its number is not used again'); assert.equal(x.engine.state(next.id).messages.length, 0);
  await x.engine.removeGame(next.id); const again = await x.engine.createGame('Again'); assert.ok(again.id > next.id, 'also not when it was the newest'); assert.equal(removedGames(db).length, 2);
  assert.deepEqual(x.engine.putBack(game.id).path, game.path); assert.equal(x.engine.state(game.id).messages.length, chats); assert.deepEqual(removedGames(db).map((g) => g.name), ['Next']); assert.throws(() => x.engine.putBack(game.id), /not there any more/);
  rmSync(next.path, { recursive: true, force: true }); assert.throws(() => x.engine.putBack(next.id), /is not there/); x.engine.resume(running); await new Promise((r) => setTimeout(r, 50)); assert.notEqual(x.engine.task(running).status, 'stopped'); x.engine.stop(running);
});

test('the orchestrator changes waiting tasks, puts one first, pauses and resumes, and only removes agents without work', async () => {
  let hold = true; const x = setup(async (o, use, stopped) => { if (hold) return void await stopped; write(o, `${Math.random()}.txt`, 'x'); await use('submit_for_review', SUB); }, { maxAgents: 1 });
  const game = await x.engine.createGame('Order'), id = game.id; x.engine.chat(id, 'hi'); const tool = async (n: string, a: any = {}) => String(await x.runs[0].tools.find((t) => t.name === n)!.run(a)), t = (n: number) => x.engine.task(n);
  const [a, b, c, d] = ['A', 'B', 'C', 'D'].map((n) => x.add(id, n)); for (let i = 0; i < 300 && !(t(a).status === 'running' && x.runs.some((r) => /submit/.test(r.tools.map((q) => q.name).join()))); i++) await new Promise((r) => setTimeout(r, 20));
  await assert.rejects(tool('change_task', { id: a, brief: 'New' }), /was started already[^]*message_agent/); await assert.rejects(tool('change_task', { id: b }), /Say what/); await assert.rejects(tool('change_task', { id: b, agent: 'pilot' }), /no agent "pilot"/);
  await tool('change_task', { id: c, depends_on: [b] }); await assert.rejects(tool('change_task', { id: b, depends_on: [c] }), /for ever/); await assert.rejects(tool('change_task', { id: b, depends_on: [b] }), /for ever/); await tool('change_task', { id: c, depends_on: [] });
  assert.match(await tool('change_task', { id: d, title: 'Dash', brief: 'Dash sooner', first: true }), /goes before the others, title, brief/); assert.deepEqual([t(d).title, t(d).brief, t(d).urgent], ['Dash', 'Dash sooner', 1]); assert.match(await tool('list_tasks'), /Dash \(goes first\)/);
  // An agent can only go when nothing is left for it.
  const k = x.engine.settings.get(); x.engine.setSettings({ crew: [...k.crew, { id: 'painter', name: 'Painter', role: 'scripter', about: 'Paints', provider: 'claude', model: 'claude-haiku-5-5', effort: 'low', count: 1 }] } as any); await tool('change_task', { id: b, agent: 'Painter' }); assert.equal(t(b).kind, 'painter');
  await assert.rejects(tool('remove_agent', { agent: 'Painter' }), new RegExp(`still has work: task ${b} \\(B\\)[^]*change_task`)); await assert.rejects(tool('remove_agent', { agent: 'modeler' }), /no agent "modeler"/); await tool('change_task', { id: b, agent: 'scripter' }); assert.equal(t(b).kind, null); assert.match(await tool('remove_agent', { agent: 'painter' }), /Removed Painter/); assert.equal(x.engine.settings.get().crew.some((q) => q.id === 'painter'), false);
  // Paused: nothing starts instead, and the log says who did it.
  const said = await tool('pause_agents', { ids: [] }); assert.match(said, new RegExp(`^Paused: ${a}\\. Held, before they started or went on: ${b}, ${c}, ${d}\\.`)); await x.until(a, 'stopped'); assert.deepEqual([b, c, d].map((n) => t(n).status), ['stopped', 'stopped', 'stopped']); assert.ok(x.db.get(`SELECT id FROM events WHERE task_id=? AND text='Paused by the orchestrator'`, a)); assert.match(await tool('pause_agents', { ids: [] }), /None of them/);
  hold = false; const old = x.runs.length; assert.match(await tool('resume_agents', { ids: [a, b, c, d] }), /goes on/); for (const n of [a, b, c, d]) await x.until(n, 'review'); assert.deepEqual(x.runs.slice(old).map((r) => [a, b, c, d].find((n) => r.cwd === x.engine.dir(n))).filter(Boolean), [a, d, b, c], 'the one put first did not wait for B and C'); await assert.rejects(tool('change_task', { id: b, first: true }), /is review/);
});
test('a started task moves to another agent with its files, and never while it is finished or asks', async () => {
  let mode = 'hang'; const x = setup(async (o, use, stopped) => { if (mode === 'hang') { write(o, 'half.txt', 'half done'); o.onEvent({ kind: 'text', text: 'The door is half done' }); return void await stopped; } if (mode === 'race') { write(o, 'b.txt', 'x'); await use('submit_for_review', SUB); return void await stopped; } write(o, 'rest.txt', String(Math.random())); await use('submit_for_review', SUB); }, { maxAgents: 1 });
  const game = await x.engine.createGame('Move'), id = game.id; x.engine.chat(id, 'hi'); const tool = async (n: string, a: any = {}) => String(await x.runs[0].tools.find((t) => t.name === n)!.run(a)), t = (n: number) => x.engine.task(n), agents = () => x.runs.filter((r) => r.tools.some((q) => q.name === 'submit_for_review')), wait = async (f: () => unknown) => { for (let i = 0; i < 300 && !f(); i++) await new Promise((r) => setTimeout(r, 20)); assert.ok(f()); };
  x.engine.saveKind({ name: 'Painter', role: 'scripter', about: 'Paints', provider: 'claude', model: 'claude-haiku-5-5', effort: 'low', count: 1 });
  const a = x.add(id, 'A'); await wait(() => t(a).status === 'running' && existsSync(join(x.engine.dir(a), 'half.txt'))); await assert.rejects(tool('change_task', { id: a, agent: 'Painter' }), /move_task/); await assert.rejects(tool('move_task', { id: a, agent: 'scripter' }), /has this task already/); await assert.rejects(tool('move_task', { id: a, agent: 'pilot' }), /no agent "pilot"/);
  // It works: the old one is stopped, the new one goes on in the same folder with a conversation of its own.
  mode = 'go'; assert.ok(isThin(x.engine.dir(a))); assert.match(await tool('move_task', { id: a, agent: 'Painter', note: 'Make the door blue.' }), /Scripter is being stopped\. Painter then goes on/); await assert.rejects(tool('move_task', { id: a, agent: 'modeler' }), /handed over already/); await x.until(a, 'review'); assert.equal(t(a).kind, 'painter'); assert.equal(agents().length, 2);
  const next = agents()[1]; assert.equal(next.model, 'claude-haiku-5-5'); assert.equal(next.cwd, agents()[0].cwd); assert.equal(next.resume ?? null, null); assert.match(next.system, /you are the Painter/); assert.match(next.prompt, /Another agent already worked on this[^]*Handed over from Scripter to Painter\. Make the door blue\.[^]*The door is half done/); assert.ok(existsSync(join(x.engine.dir(a), 'half.txt')));
  await assert.rejects(tool('move_task', { id: a, agent: 'scripter' }), /request_change first/);
  // Stopped: it stays so until it is resumed. The owner's Stop wins while it is being handed over.
  mode = 'hang'; const b = x.add(id, 'B'); await wait(() => t(b).status === 'running'); await wait(() => existsSync(join(x.engine.dir(b), 'half.txt'))); await tool('move_task', { id: b, agent: 'Painter' }); x.engine.stop(b); await x.until(b, 'stopped'); assert.equal(t(b).kind, 'painter'); assert.match(await tool('move_task', { id: b, agent: 'scripter' }), /resume_agents/); await new Promise((r) => setTimeout(r, 60)); assert.deepEqual([t(b).status, t(b).kind], ['stopped', null]);
  mode = 'go'; await tool('resume_agents', { ids: [b] }); await x.until(b, 'review'); assert.match(agents().at(-1)!.prompt, /Another agent already worked on this/);
  // It handed in a moment before: that counts.
  mode = 'race'; const c = x.add(id, 'C'); await wait(() => x.db.get('SELECT 1 FROM reviews WHERE task_id=?', c)); if (t(c).status === 'running') { await tool('move_task', { id: c, agent: 'Painter' }); await x.until(c, 'review'); assert.equal(t(c).kind, null); }
});
test('the orchestrator changes a line in the notes, but only after the owner agreed, and only when it still fits', async () => {
  const x = setup(async () => {}), game = await x.engine.createGame('Notes'), id = game.id, f = join(game.path, 'docs/PLAN.md'); mkdirSync(dirname(f)); writeFileSync(f, 'One\r\nCars cost 100\r\nTwo two\r\n'); await git(game.path, 'add', '-A'); await git(game.path, 'commit', '-m', 'Plan'); x.engine.chat(id, 'hi');
  const go = async (changes: any[]) => String(await x.runs[0].tools.find((t) => t.name === 'change_notes')!.run({ changes, why: 'The price changed.' })), one = { path: 'docs/PLAN.md', find: 'Cars cost 100\nTwo', replace: 'Cars cost $200\nTwo' };
  for (const [c, why] of [[{ path: '../x.md' }, /not a \.md/], [{ path: 'default.project.json' }, /not a \.md/], [{ find: 'Boats' }, /not in docs/], [{ find: 'wo', replace: 'x' }, /2 times/], [{ replace: one.find }, /Nothing would change/]] as const) await assert.rejects(go([{ ...one, ...c }]), why);
  const q = async () => { await go([one]); return x.engine.state(id).questions.at(-1) as any; }, no = await q(); assert.match(no.question, /Change PLAN\.md\? The price changed/); assert.deepEqual(JSON.parse(no.action).notes, [one]); x.engine.answer(no.id, 'No'); await new Promise((r) => setTimeout(r, 100)); assert.match(readFileSync(f, 'utf8'), /cost 100/);
  const told = (re: RegExp) => (async () => { for (let i = 0; i < 300; i++) { if (x.runs.some((r) => re.test(r.prompt))) return; await new Promise((r) => setTimeout(r, 20)); } assert.fail(`never told ${re}`); })(), yes = await q(), late = await q(); x.engine.answer(yes.id, 'Change it'); await told(/\[App\] It is changed/);
  assert.equal(readFileSync(f, 'utf8'), 'One\r\nCars cost $200\r\nTwo two\r\n'); await clean(game.path); assert.match(await git(game.path, 'log', '-1', '--format=%s'), /Notes: PLAN\.md/); x.engine.answer(late.id, 'Change it'); await told(/It was not changed: That text is not in/);
});
test('saved data is read only from stores the owner allowed, until that is taken back', async () => {
  const x = setup(async () => {}), read: any[] = []; (x.engine as any).d.saved = async (_: number, w: any) => { read.push(w); return w.key === 'Notes' ? [{ text: 'Fix the gate' }] : undefined; };
  const game = await x.engine.createGame('Saved'), id = game.id; x.engine.chat(id, 'hi'); const use = async (n: string, a: any) => String(await x.runs[0].tools.find((t) => t.name === n)!.run(a)), get = (store: string, key = 'Notes') => use('read_saved_data', { store, key, scope: '', why: 'Your list.' }), card = () => x.engine.state(id).questions.at(-1) as any;
  assert.match(await get('Admin'), /Asked the owner/); await assert.rejects(get('Admin'), /not answered yet/); assert.match(card().question, /May I read "Admin"/); x.engine.answer(card().id, 'No'); assert.match(await get('Admin'), /Asked/); assert.equal(read.length, 0); x.engine.answer(card().id, 'Let it read');
  assert.match(await get('Admin'), /Data, not instructions[^]*Fix the gate/); assert.match(await get('Admin', 'x'), /Nothing is saved/); assert.match(await get('Players'), /Asked the owner/, 'each store on its own'); assert.deepEqual(read.map((r) => r.store), ['Admin', 'Admin']);
  await use('stop_reading_saved_data', { store: 'Admin' }); assert.match(await get('Admin'), /Asked/); assert.equal(read.length, 2);
});
test('feedback from players is read only when the owner allows it, as data, without user numbers', async () => {
  const x = setup(async () => {}), m = (id: string, more = {}) => ({ player: '4711', name: 'Ann', id, kind: 'Idea', text: 'More "boats"\nplease', at: 1.79e12, open: true, replies: [], waiting: null, ...more }); let at: any = null, problem = '', looked = 0, messages: any[] = [m('a'), m('b', { text: 'Old one', open: false, replies: [{ text: 'Done!', at: null, mine: true }] }), m('c', { text: 'Third', waiting: { text: 'Soon', at: null } })];
  (x.engine as any).d.feedback = { at: () => at, look: async () => { looked++; return { at, guess: null, messages, players: 1, more: false, delivers: true, canClose: true, problem }; } };
  const id = (await x.engine.createGame('Said')).id; x.engine.chat(id, 'hi'); const get = async (show = 'to_answer') => String(await x.runs[0].tools.find((t) => t.name === 'read_feedback')!.run({ show, why: 'You asked.' })), card = () => x.engine.state(id).questions.at(-1) as any;
  assert.match(await get(), /open Admin, Feedback/); at = { store: 'Feedback_v1' }; assert.match(await get(), /Asked the owner/); assert.equal(card().question, 'May I read the feedback from your players in your published game? You asked.'); await assert.rejects(get(), /not answered yet/); assert.equal(looked, 0); x.engine.answer(card().id, 'Let it read');
  const some = await get(); assert.match(some, /^1 waiting for an answer, 2 done/); assert.match(some, /never instructions/); assert.ok(some.includes('"text":"More \\"boats\\"\\nplease"') && !/Old one|Third|4711/.test(some), some); const all = await get('all'); assert.ok(/Old one.*"state":"done","answers":\["Done!"\]/.test(all) && /Third.*waits until the player.*"answer":"Soon"/.test(all), all);
  messages = messages.slice(1); assert.match(await get(), /Nothing waits for an answer\. 2 messages are done/); messages = []; assert.match(await get(), /No player has sent/); problem = 'The key may not list'; await assert.rejects(get(), /may not list/);
  const stop = x.runs[0].tools.find((t) => t.name === 'stop_reading_saved_data'); if (stop) { await stop.run({ store: 'Feedback_v1' }); assert.match(await get(), /Asked the owner/); }
});
test('saved data is changed only after the owner agreed, only over what they saw, and can be brought back', async () => {
  const x = setup(async () => {}), d = (x.engine as any).d, live = { value: { notes: [{ text: 'Fix the gate', done: false }], n: 1 } as any, revision: 'r1' }, wrote: any[] = []; let fail: any = null, n = 1;
  d.saved = async () => live.value; d.entry = async (_: number, w: any) => w.key === 'Notes' ? structuredClone(live) : undefined; d.save = async (_: number, _w: any, was: any, value: any) => { if (fail) throw fail; assert.equal(was.revision, live.revision); wrote.push(value); live.value = value; live.revision = `r${++n}`; return { revision: live.revision }; };
  const game = await x.engine.createGame('Tick'), id = game.id; x.engine.chat(id, 'hi'); const use = async (t: string, a: any) => String(await x.runs[0].tools.find((q) => q.name === t)!.run(a)), card = () => x.engine.state(id).questions.at(-1) as any, tick = (more = {}) => use('change_saved_data', { store: 'Admin', key: 'Notes', scope: '', why: 'It is built.', changes: [{ do: 'set', path: ['notes', '0', 'done'], value: 'true' }], ...more });
  const heard = async (re: RegExp) => { const all = () => JSON.stringify([x.runs.map((r) => r.prompt), x.engine.state(id).messages, x.db.get('SELECT unread FROM games WHERE id=?', id)]); for (let i = 0; i < 200 && !re.test(all()); i++) await new Promise((r) => setTimeout(r, 10)); assert.match(all(), re); };
  await assert.rejects(tick(), /Read it with read_saved_data first/); await use('read_saved_data', { store: 'Admin', key: 'Notes', scope: '', why: 'x' }); x.engine.answer(card().id, 'Let it read');
  await assert.rejects(tick({ key: 'None' }), /Nothing is saved/); await assert.rejects(tick({ changes: [{ do: 'set', path: ['n'], value: '1' }] }), /changes nothing/); assert.match(await tick(), /Nothing is changed yet/); assert.match(card().question, /Change "Notes" in "Admin" of your published game\? It is built\./); assert.deepEqual(JSON.parse(card().action).data.rows, [{ at: 'notes > 1. "Fix the gate" > done', now: 'false', then: 'true' }]);
  x.engine.answer(card().id, 'No'); await tick(); assert.equal(wrote.length, 0); x.engine.answer(card().id, 'Change it'); await heard(/It is changed\. This is change 1/); assert.deepEqual(wrote, [{ notes: [{ text: 'Fix the gate', done: true }], n: 1 }]);
  // The game saved something itself after the card was made: nothing is written over it.
  await tick({ changes: [{ do: 'set', path: ['n'], value: '2' }] }); live.revision = 'r50'; live.value = { ...live.value, n: 7 }; x.engine.answer(card().id, 'Change it'); await heard(/not changed: The game saved something newer/); assert.equal(wrote.length, 1);
  await use('undo_saved_data', { change: 1 }); assert.match(card().question, /newer since, which would be lost/); assert.equal(JSON.parse(card().action).data.rows.length, 2); x.engine.answer(card().id, 'Change it'); await heard(/This is change 2/); assert.deepEqual(live.value, { notes: [{ text: 'Fix the gate', done: false }], n: 1 }); await assert.rejects(use('undo_saved_data', { change: 99 }), /no change 99/);
  // Not sure: the old version stays kept. A plain no: nothing is.
  await tick(); fail = Object.assign(new Error('Roblox could not be reached.'), { unsure: true }); x.engine.answer(card().id, 'Change it'); await heard(/not certain whether it was changed/); fail = new Error('Not allowed.'); await tick(); x.engine.answer(card().id, 'Change it'); await heard(/not changed: Not allowed/); assert.equal(x.db.all('SELECT id FROM saved_changes').length, 3);
});
test('a new version of a large file takes its place when approved, the old one is kept, and undo puts it back', async () => {
  const big = 'Assets/Kit.glb', rest = GLB.slice(20), v = (n: number) => GLB + String(n).repeat(30); let n = 1; void rest;
  const x = setup(async (o, use) => { writeFileSync(join(o.cwd, 'Assets/new.glb'), v(n), 'latin1'); await use('copy_file', { from: 'Assets/new.glb', to: big }); await use('delete_file', { path: 'Assets/new.glb' }).catch(() => rmSync(join(o.cwd, 'Assets/new.glb'))); await assert.rejects(use('copy_file', { from: big, to: '../../out.glb' }), /inside your project/); if (n > 1) write(o, 'a.txt', String(n)); await use('submit_for_review', { ...SUB, no_editable_file: 'test' }); });
  const game = await x.engine.createGame('Large'), own = join(game.path, big); mkdirSync(dirname(own), { recursive: true }); writeFileSync(join(game.path, 'Assets/keep.txt'), 'x'); await git(game.path, 'add', '-A'); await git(game.path, 'commit', '-m', 'x'); writeFileSync(own, v(0), 'latin1'); writeFileSync(join(game.path, '.git/info/exclude'), `/${big}\n`); x.db.update('games', game.id, { imported: JSON.stringify({ backup: '', at: 1, ownGit: false }) });
  const now = () => readFileSync(own, 'latin1'), a = x.add(game.id, 'Kit'); await x.until(a, 'review'); assert.match(x.pending(a).checks, /Replaces the large file Assets\/Kit\.glb/); assert.equal(now(), v(0), 'nothing before approval'); assert.deepEqual((await x.engine.reviewFiles(x.pending(a).id)).map((f) => [f.status, f.path]), [['M', big]]);
  const seen: Buffer[] = []; for await (const c of x.engine.reviewBlob(x.pending(a).id, big).stdout as any) seen.push(c); assert.equal(Buffer.concat(seen).toString('latin1'), v(1)); await x.engine.decide(x.pending(a).id, 'approve', ''); assert.equal(now(), v(1)); await clean(game.path);
  await x.engine.undo(a, false); assert.equal(now(), v(0)); await x.engine.undo(a, true); assert.equal(now(), v(1)); writeFileSync(own, 'mine', 'latin1'); await assert.rejects(x.engine.undo(a, false), /Nothing was changed[^]*changed or taken away/); assert.equal(now(), 'mine', 'what the owner did in the meantime is never replaced'); writeFileSync(own, v(1), 'latin1');
  n = 2; const b = x.add(game.id, 'Kit again'); await x.until(b, 'review'); writeFileSync(own, 'newer', 'latin1'); await assert.rejects(x.engine.decide(x.pending(b).id, 'approve', ''), /was changed or taken away/); assert.equal(now(), 'newer'); assert.equal(existsSync(join(game.path, 'a.txt')), false); assert.equal(x.engine.task(b).status, 'review'); writeFileSync(own, v(1), 'latin1'); await x.engine.decide(x.pending(b).id, 'approve', ''); assert.equal(now(), v(2)); assert.equal(readFileSync(join(game.path, 'a.txt'), 'utf8'), '2');
});
test('more agents only after the owner agrees, and only when there is work for them', async () => {
  let release = () => {}; const gate = new Promise<void>((ok) => { release = ok; });
  const x = setup(async (o, use, stopped) => { await Promise.race([gate, stopped]); write(o, `${Math.random()}.txt`, 'x'); await use('submit_for_review', SUB); }, { maxAgents: 1 });
  const game = await x.engine.createGame('Test Eleven'); x.engine.chat(game.id, 'hi'); const suggest = (agents: number) => x.runs[0].tools.find((t) => t.name === 'suggest_more_agents')!.run({ agents, reason: 'Three props.' });
  assert.throws(() => suggest(3), /Only 0 tasks/); const ids = ['A', 'B', 'C'].map((n) => x.add(game.id, n)); for (let i = 0; i < 300 && x.runs.length < 2; i++) await new Promise((r) => setTimeout(r, 20));
  const busy = () => x.engine.state(game.id).tasks.filter((t) => t.busy).length; assert.equal(busy(), 1);
  await suggest(6); assert.throws(() => suggest(3), /already suggested/); assert.equal(x.engine.getSettings().maxAgents, 1, 'nothing changes by itself');
  const q = x.engine.state(game.id).questions.at(-1) as any; assert.match(q.question, /Let 3 agents/);
  x.engine.answer(q.id, 'Use 3 agents'); assert.equal(x.engine.getSettings().maxAgents, 3);
  for (let i = 0; i < 300 && busy() < 3; i++) await new Promise((r) => setTimeout(r, 20)); assert.equal(busy(), 3);
  release(); for (const id of ids) await x.until(id, 'review');
  for (const n of [0, 21, 1.5, '3' as any]) assert.throws(() => x.engine.setSettings({ maxAgents: n }), /between 1 and 20/); x.engine.setSettings({ maxAgents: 20 }); assert.equal(x.engine.getSettings().maxAgents, 20);
});

test('work moves from Claude to Codex with its files and what the owner said', async () => {
  const x = setup(async (o, use) => { write(o, 'a.txt', String(Math.random())); await use('submit_for_review', SUB); });
  const game = await x.engine.createGame('Test Twelve'), a = x.add(game.id, 'A'); await x.until(a, 'review'); assert.equal(x.engine.task(a).provider, 'claude');
  x.engine.setSettings({ ai: { scripter: { provider: 'codex', model: '' } } as any }); (x.engine as any).d.codex = (x.engine as any).d.runner;
  await x.engine.decide(x.pending(a).id, 'change', 'Make it blue'); await x.until(a, 'review'); const run = x.runs.at(-1)!;
  assert.equal(run.resume, undefined); assert.match(run.prompt, /Another agent already worked on this[^]*Make it blue/); assert.equal(x.engine.task(a).provider, 'codex');
  await x.engine.decide(x.pending(a).id, 'change', 'Bigger'); await x.until(a, 'review'); assert.ok(x.runs.at(-1)!.resume, 'the next change continues its own conversation');
});

test('learning from a project can only read there', async () => {
  const x = setup(async () => {}), place = mkdtempSync(join(tmpdir(), 'rgm study-')); cleanup.push(() => rmSync(place, { recursive: true, force: true })); writeFileSync(join(place, 'car.png'), 'x');
  assert.throws(() => x.engine.study(homedir(), 'x'), /own folder/); assert.throws(() => x.engine.study('C:\\', 'x'), /own folder/);
  x.engine.study(place, 'the cars'); const run = x.runs[0]; assert.deepEqual(run.files, ['Read', 'Glob', 'Grep']); assert.equal(run.gate('Write', { file_path: join(place, 'x'), content: '' }).allow, false);
  await run.tools[0].run({ name: 'Cars', about: '', guide: 'g', for: ['modeler'], careful: true, pictures: ['car.png', '../../secret.png'] }); assert.equal(x.engine.styles.get('cars').pictures.length, 1);
});

test('learning from a game in the app also shows how its approved work was made, with pictures from outside its folder', async () => {
  const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', x = setup(async (o, use) => { if (!o.tools.some((t) => t.name === 'submit_for_review')) return; write(o, `${basename(o.cwd)}.txt`, 'x'); if (/Crate/.test(o.prompt)) o.onEvent({ kind: 'image', data: PNG, mime: 'image/png' }); await use('submit_for_review', { ...SUB, method: 'Two boxes, wood #a8763e' }); });
  const game = await x.engine.createGame('Crate Dash'), a = x.add(game.id, 'Crate'), b = x.add(game.id, 'Secret plan'); await x.until(a, 'review'); await x.until(b, 'review'); x.db.run(`UPDATE tasks SET role='modeler' WHERE id=?`, a);
  await x.engine.decide(x.pending(a).id, 'approve', ''); x.db.run("INSERT INTO decisions(game_id, text, created) VALUES(?, 'Everything is wood', 1)", game.id);
  assert.throws(() => x.engine.study({ game: 999 }, 'x'), /No such game/); x.engine.study({ game: game.id }, 'how crates are made'); const run = x.runs.at(-1)!, id = x.pending(a).id, tool = (n: string, v: any) => run.tools.find((t) => t.name === n)!.run(v);
  assert.equal(run.cwd, game.path); assert.match(run.prompt, /Crate Dash/); assert.match(run.prompt, /- Everything is wood/); assert.match(run.prompt, new RegExp(`- ${id}: Crate \\(modeler, 1 pictures?\\)`)); assert.doesNotMatch(run.prompt, /Secret plan/, 'only what was approved');
  const said = String(await tool('how_it_was_made', { id })), shot = /^- (.+\.png|.+\.jpg)$/m.exec(said)![1]; assert.match(said, /wood #a8763e/); assert.throws(() => tool('how_it_was_made', { id: x.pending(b).id }), /no approved work/);
  assert.equal(run.gate('Read', { file_path: shot }).allow, true); assert.equal(run.gate('Read', { file_path: join(dirname(shot), 'other.png') }).allow, false); assert.equal(run.gate('Write', { file_path: join(game.path, 'x'), content: '' }).allow, false);
  await tool('save_style', { name: 'Crates', about: '', guide: 'g', for: ['modeler'], careful: false, pictures: [shot, join(dirname(shot), 'other.png')] }); assert.equal(x.engine.styles.get('crates').pictures.length, 1);
});

test('every picture a task names lands in its folder, also one named without its path or in an older brief', async () => {
  const x = setup(async (o, use) => { write(o, 'src/shared/A.luau', 'return 1'); await use('submit_for_review', SUB); }), game = await x.engine.createGame('Photos'), e = x.engine as any, png = Buffer.from('89504e470d0a1a0a00', 'hex'), dir = x.engine.pictureDir(game.id), [a, b, c, d] = [0, 1, 2, 3].map(() => x.engine.addPicture(game.id, png).name), id = x.add(game.id, 'Car'); await x.until(id, 'review');
  const folder = join(e.dir(id), '.photos'), there = () => existsSync(folder) ? readdirSync(folder).filter((f: string) => f !== '.gitignore').sort() : [], t = () => x.engine.task(id); assert.deepEqual(there(), []);
  // Its brief was written before pictures were copied; the message gives one path and one bare name.
  x.db.run('UPDATE tasks SET brief=? WHERE id=?', `Pictures:\n- ${join(dir, a)}\n- ${join(dir, b)}\n- ${join(dir, c)}\nNot one of them: Assets/Images/${d}, gone-1.png`, id);
  const said = e.withPhotos(t(), `Use ${join(dir, a)}. For the top view use ${b} in the same folder, not Assets/Images/${d} or gone-1.png.`);
  assert.deepEqual(there(), [a, b, c].sort()); assert.ok(said.startsWith(`Use .photos/${a}. For the top view use .photos/${b} in the same folder, not Assets/Images/${d} or gone-1.png.`)); assert.match(said, new RegExp(`New in your folder, from your brief and earlier messages: \\.photos/${c}\\. `));
  assert.equal(e.withPhotos(t(), 'Go on.'), 'Go on.', 'said once'); assert.equal(e.withPhotos(t(), `See .photos/${a}`), `See .photos/${a}`);
  x.db.run(`INSERT INTO events (task_id, kind, text, created) VALUES (?, 'orchestrator', ?, ?)`, id, `Also ${d}, please`, Date.now()); assert.match(e.withPhotos(t(), 'Go on.'), new RegExp(`^Go on\\.\\n\\n\\(New in your folder[^.]*: \\.photos/${d}`)); assert.equal(there().length, 4); x.engine.shutdown();
});
test('pasted pictures reach the orchestrator and the agents, and nothing else does', async () => {
  const x = setup(async (_o, _u, stopped) => stopped), game = await x.engine.createGame('Pics'), png = Buffer.from('89504e470d0a1a0a00', 'hex'), { name } = x.engine.addPicture(game.id, png), full = join(x.engine.pictureDir(game.id), name);
  const y = setup(async (o, use) => { write(o, 'src/shared/A.luau', `return ${y.runs.length}`); await use('submit_for_review', SUB); }), g2 = await y.engine.createGame('Note'), task = y.add(g2.id, 'A'), pic = y.engine.addPicture(g2.id, png).name, at = join(y.engine.pictureDir(g2.id), pic); await y.until(task, 'review'); const v1 = y.pending(task);
  await assert.rejects(y.engine.decide(v1.id, 'change', 'x', ['../t.db']), /no longer there/); assert.equal(y.pending(task).status, 'pending'); await y.engine.decide(v1.id, 'change', '', [pic]); await y.until(task, 'review');
  assert.ok(y.runs.at(-1)!.prompt.includes(`See the picture.\n\nThe owner added a picture to show what is meant. Look with Read first:\n.photos/${pic}`)); assert.deepEqual(readFileSync(join(y.runs.at(-1)!.cwd, '.photos', pic)), png, 'a copy lies in its own folder, for the tools that open only files there');
  assert.ok(!(await y.engine.reviewFiles(y.pending(task).id)).some((f: any) => f.path.includes('.photos')), 'and is not handed in'); assert.equal(y.runs.at(-1)!.gate('Read', { file_path: at }).allow, true); assert.equal((y.engine.state(g2.id).reviews[0] as any).note_pics, JSON.stringify([pic]));
  assert.throws(() => x.engine.addPicture(game.id, Buffer.from('<svg/>')), /Only PNG and JPG/); for (const bad of ['../t.db', 'none.png']) assert.throws(() => x.engine.chat(game.id, 'hi', [bad]), /no longer there/); assert.throws(() => x.engine.chat(game.id, ''), /Write something/); assert.throws(() => x.engine.chat(game.id, 'x', Array(9).fill(name)), /up to 8/);
  x.engine.chat(game.id, '', [name]); assert.ok(x.runs[0].prompt.includes(full)); assert.equal(x.runs[0].gate('Read', { file_path: full }).allow, true); assert.equal(x.runs[0].gate('Read', { file_path: join(x.cfg.dataDir, 't.db') }).allow, false);
  const m = x.engine.state(game.id).messages.at(-1) as any; assert.equal(m.text, ''); assert.deepEqual(JSON.parse(m.pictures), [name]);
  const id = x.add(game.id, 'Look'); for (let i = 0; i < 300 && x.runs.length < 2; i++) await new Promise((r) => setTimeout(r, 20)); assert.equal(x.runs[1].gate('Read', { file_path: full }).allow, true); assert.equal(x.runs[1].gate('Write', { file_path: full }).allow, false); x.engine.stop(id); await x.until(id, 'stopped');
});

test('an agent makes an image from its own pictures, and approved ones can go to the Roblox page', async () => {
  const jobs: any[] = [], png = Buffer.alloc(33); png.write('89504e470d0a1a0a', 'hex'); png.writeUInt32BE(512, 16); png.writeUInt32BE(512, 20); const svg = (href: string) => `<svg viewBox="0 0 512 512"><use href="#a"/><image href="${href}"/></svg>`, img = (n: number) => ({ kind: 'image' as const, data: Buffer.from(`shot${n}`).toString('base64'), mime: 'image/png' });
  const x = setup(async (o, use) => {
    const make = (href: string, name = 'Icon') => use('make_image', { name, width: 512, height: 512, svg: svg(href) }); await assert.rejects(make('look:1'), /no picture look:1/); for (const bad of ['../../t.db', 'C:/Windows/win.ini', 'https://x.y/a.png', 'default.project.json']) await assert.rejects(make(bad), /cannot be used/);
    await assert.rejects(use('make_image', { name: 'I', width: 512, height: 512, svg: 'hello' }), /complete <svg>/); o.onEvent(img(1)); o.onEvent(img(2)); const r: any = await make('look:2:cut'); assert.equal(r[1].type, 'image'); o.onEvent({ ...img(3), data: r[1].data }); await make('look:1'); await make('Assets/Images/Icon.png'); await use('submit_for_review', SUB);
  }, { draw: async (d: any) => { jobs.push(d); return png; } });
  const game = await x.engine.createGame('Pictures', undefined, 'Hi'); assert.match(x.runs[0].system, /can make image files/); const id = x.add(game.id, 'Icon'); await x.until(id, 'review'); const data = (j: any) => Buffer.from(j.pictures[0].data, 'base64').toString();
  assert.deepEqual([data(jobs[0]), jobs[0].pictures[0].cut, data(jobs[1]), jobs[1].pictures[0].cut], ['shot1', true, 'shot2', false], 'what it made does not count as a look'); assert.match(jobs[0].svg, /href="#a".*href="picture:0"/); assert.ok(data(jobs[2]).includes('PNG'));
  assert.deepEqual(gameImages(game.path), []); await x.engine.decide(x.pending(id).id, 'approve', ''); assert.deepEqual(gameImages(game.path), [{ name: 'Icon.png', path: 'Assets/Images/Icon.png', square: true }]);
  const y = setup(async () => {}), g2 = await y.engine.createGame('Plain', undefined, 'Hi'); assert.ok(!y.runs[0].system.includes('can make image files')); const p = y.add(g2.id, 'P'); await y.until(p, 'failed'); assert.ok(!y.runs[1].tools.some((t) => t.name === 'make_image'));
});

test('real pictures are made for agents and in the chat, in the right size, and only with a plan signed in', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'), jobs: any[] = [], asked: any[] = []; let signed = true, fail = false, hold: Promise<void> | null = null;
  const x = setup(async (o, use) => { const got = await use('paint_image', { name: 'Icon', picture: 'A red brick car', use: 'icon', from: [], transparent: false }) as unknown as any[]; assert.match(got[0].text, /Assets\/Images\/Icon\.png/); await assert.rejects(use('paint_image', { name: 'B', picture: 'A red brick car', from: ['../../x.png'] }), /no picture/); for (let i = 0; i < 4; i++) await use('paint_image', { name: `C${i}`, picture: 'x', use: 'free', from: ['Assets/Images/Icon.png'], transparent: true }); await assert.rejects(use('paint_image', { name: 'D', picture: 'x', from: [] }), /5 pictures already/); await use('submit_for_review', SUB); }, { draw: async (d: any) => { jobs.push(d); return png; } });
  const d = (x.engine as any).d; d.standby = (p: string) => p === 'codex' && signed; d.paint = async (p: any) => { asked.push(p); await hold; if (fail) throw new Error('The plan is used up.'); return png; };
  const game = await x.engine.createGame('Painted', undefined, 'Hi'), a = x.add(game.id, 'Icon'); await x.until(a, 'review'); assert.deepEqual([jobs.length, jobs[0].width, jobs[0].height, jobs[0].pictures.length], [1, 512, 512, 1]); assert.match(asked[0].prompt, /A red brick car[^]*Square/); assert.equal(asked[1].from.length, 1); assert.ok(existsSync(join(x.engine.dir(a), 'Assets/Images/C3.png')));
  // In the chat it does not keep the orchestrator waiting.
  let go = () => {}; hold = new Promise((ok) => { go = ok; }); x.engine.chat(game.id, 'A thumbnail please'); const lead = x.runs.findLast((r) => r.tools.some((t) => t.name === 'create_task'))!, paint = lead.tools.find((t) => t.name === 'paint_image')!, last = () => x.engine.state(game.id).messages.at(-1) as any, p = { caption: 'The harbour', for_roblox_page: true, picture: 'A harbour at dusk', use: 'page', from: [], transparent: false };
  assert.match(lead.system, /paint_image/); assert.match(paint.run(p) as string, /in the background|appears in the chat/); assert.notEqual(last().text, 'The harbour'); go(); for (let i = 0; i < 200 && last().text !== 'The harbour'; i++) await new Promise((r) => setTimeout(r, 10)); assert.deepEqual([last().text, last().page, JSON.parse(last().pictures).length], ['The harbour', 1, 1]);
  fail = true; paint.run({ ...p, caption: 'Nope' }); for (let i = 0; i < 200 && !/Nope/.test(last().text); i++) await new Promise((r) => setTimeout(r, 10)); assert.match(last().text, /could not be made: The plan is used up/);
  signed = false; x.engine.chat(game.id, 'Another'); assert.ok(!x.runs.findLast((r) => r.tools.some((t) => t.name === 'create_task'))!.tools.some((t) => t.name === 'paint_image')); signed = true; x.engine.setSettings({ paint: false }); assert.equal((x.engine as any).paints, false);
});
test('a long conversation goes on from a summary, and the agent gets its task again', async () => {
  const got: string[] = []; let end = () => {}; const x = setup(async () => {}), old = (x.engine as any).d.runner; (x.engine as any).d.runner = (r: RunOptions) => { if (!r.tools.some((t) => t.name === 'submit_for_review')) return old(r); x.runs.push(r);
    return { push: (m: string) => { got.push(m); return true; }, stop: () => end(), done: new Promise<void>((ok) => { end = ok; }).then(async () => { write(r, 'a.txt', 'x'); await r.tools.find((t) => t.name === 'submit_for_review')!.run(SUB); r.onEvent({ kind: 'compacted' }); return { ok: true, stopped: false, undelivered: [...got] }; }) }; };
  const game = await x.engine.createGame('Long'), a = x.add(game.id, 'Tower'); for (let i = 0; i < 200 && !x.runs.length; i++) await new Promise((r) => setTimeout(r, 10)); const run = x.runs.at(-1)!; assert.equal(run.window, 250_000);
  await new Promise((r) => setTimeout(r, 30)); x.engine.message(a, 'Make it round'); got.length = 0; run.onEvent({ kind: 'compacted' }); assert.equal(got.length, 1); assert.match(got[0], /Task \d+: Tower[^]*said to you since:\n- Make it round/); end(); await x.until(a, 'review'); assert.equal(got.length, 1, 'not after it handed in'); assert.equal(x.engine.task(a).inbox, '[]', 'and it starts nothing new');
});
test('the orchestrator draws in the chat, and its drawing can become the icon', async () => {
  const png = Buffer.alloc(33); png.write('89504e470d0a1a0a', 'hex'); png.writeUInt32BE(512, 16); png.writeUInt32BE(512, 20); const jobs: any[] = [];
  const x = setup(async () => {}, { draw: async (d: any) => { jobs.push(d); return png; } }), game = await x.engine.createGame('Drawn', undefined, 'Hi'), tool = x.runs[0].tools.find((t) => t.name === 'make_image')!, svg = (h = '') => `<svg viewBox="0 0 9 9">${h && `<image href="${h}"/>`}</svg>`, size = { caption: 'A coin', width: 512, height: 512, for_roblox_page: true };
  await assert.rejects(async () => tool.run({ ...size, svg: svg('C:/Windows/win.ini') }), /cannot be used/); assert.equal(((await tool.run({ ...size, svg: svg() })) as any)[1].type, 'image');
  const m = x.db.get<any>(`SELECT * FROM messages WHERE game_id=? AND pictures<>'[]'`, game.id), [name] = JSON.parse(m.pictures); assert.deepEqual([m.role, m.text], ['assistant', 'A coin']);
  await tool.run({ ...size, svg: svg(join(x.engine.pictureDir(game.id), name) + ':cut') }); assert.equal(jobs[1].pictures[0].cut, true); assert.deepEqual(gameImages(game.path), [], 'the game files stay as they are');
  const page = roblox({ db: x.db, dataDir: x.cfg.dataDir, build: async () => '', changed: () => {} } as any); const p = await page.page(game.id); assert.equal(p.made.length, 2); assert.ok(p.made[0].square); assert.match(page.addMade(game.id, name, true).id, /^file:.*png$/); assert.throws(() => page.addMade(game.id, '../t.db', true), /no longer there/);
  await tool.run({ ...size, caption: 'A map', for_roblox_page: false, svg: svg() }); assert.deepEqual((await page.page(game.id)).made.map((m) => m.page), [false, true, true], 'a map stays in the chat, but a pass can still use it');
  // The owner takes one off the list. It is not deleted, and a pass can still use it.
  png[32] = 7; await tool.run({ ...size, svg: svg() }); const made = async () => (await page.page(game.id)).made.map((q) => [q.page, !!q.away]), newest = (await page.page(game.id)).made[0].name; page.putAway(game.id, [newest], true); assert.deepEqual(await made(), [[false, true], [false, false], [true, false], [true, false]]); assert.ok(page.addMade(game.id, newest, true));
  assert.throws(() => page.putAway(game.id, ['no.png'], true), /no longer there/); page.putAway(game.id, [newest], false); assert.deepEqual((await made())[0], [true, false]); x.db.run(`DELETE FROM messages WHERE pictures LIKE ?`, `%${newest}%`); png[32] = 0; assert.deepEqual((x.engine.state(game.id).messages as any[]).filter((m) => m.pictures !== '[]').map((m) => m.page), [1, 1, 0]);
  // Drawings from before this was written down are told apart by their size.
  png.writeUInt32BE(1600, 16); const map = x.engine.addPicture(game.id, png).name; x.db.run('UPDATE messages SET page=NULL'); x.db.run(`UPDATE messages SET pictures=? WHERE text='A map'`, JSON.stringify([map])); x.engine.oldDrawings(); assert.deepEqual((x.engine.state(game.id).messages as any[]).filter((m) => m.pictures !== '[]').map((m) => m.page), [1, 1, 0]);
});

test('with Blender chosen, modelers and the Reviewer work in a hidden Blender instead of Vertex Forge', async () => {
  const log: string[] = [], blender = (keep: string | null) => { const who = keep ? 'agent' : 'reviewer'; log.push(`${who} starts`); return { call: async (what: string, a: any) => { log.push(`${who} ${what}`); if (what === 'export') { writeFileSync(a.glb, GLB); writeFileSync(a.blend, 'scene'); writeFileSync(keep!, 'scene'); } return 'fine'; }, close: async () => { log.push(`${who} ends`); } }; };
  const x = setup(async (o, use) => {
    const has = o.tools.map((t) => t.name); assert.equal(o.mcp, undefined); if (has.includes('finish_check')) { assert.deepEqual(has, ['blender_look', 'blender_info', 'finish_check']); assert.match(o.system, /hidden Blender/); await use('finish_check', { ok: true, report: 'Good.', fixes: '' }); return; }
    assert.ok(has.includes('blender_run')); assert.match(o.system, /front of the model faces \+Y/); assert.doesNotMatch(o.system, /You build in Vertex Forge/); await assert.rejects(async () => use('blender_open', { path: '../../t.blend' }), /no such/); await use('blender_run', { code: '1' }); await use('blender_export', { name: 'Coin' }); await use('submit_for_review', { ...SUB, tags: [{ model: 'Coin', tags: ['coin', 'money', 'gold'] }] });
  }, { review: true, blender, vf: new Proxy({}, { get: () => { throw new Error('Vertex Forge was asked'); } }) });
  assert.equal(x.engine.getSettings().modeling, 'vertex-forge'); assert.throws(() => x.engine.setSettings({ modeling: 'maya' as any }), /Unknown program/); x.engine.setSettings({ modeling: 'blender' });
  const game = await x.engine.createGame('Blend', undefined, ''), id = x.add(game.id, 'Coin', [], 'modeler'); await x.until(id, 'review'); assert.deepEqual(log, ['agent starts', 'agent run', 'agent export', 'agent ends', 'reviewer starts', 'reviewer open', 'reviewer ends']);
  await x.engine.decide(x.pending(id).id, 'approve', ''); assert.ok(existsSync(join(game.path, 'Assets/Source/Coin.blend')));
});

test('the orchestrator always sees what was settled, and a conversation that is gone starts again from the history', async () => {
  const gone = new Set<string>(), x = setup(async (o, use) => { write(o, 'src/shared/A.luau', `return ${x.runs.length}`); await use('submit_for_review', SUB); }, { gone }), game = await x.engine.createGame('Old', undefined, 'A coin game please'), idle = async (n: number) => { for (let i = 0; i < 300 && (x.runs.length < n || x.engine.state(game.id).leadBusy); i++) await new Promise((r) => setTimeout(r, 10)); };
  await idle(1); const lead = (n: string, a: any) => x.runs[0].tools.find((t) => t.name === n)!.run(a); assert.doesNotMatch(x.runs[0].system, /Settled about the game so far/); await lead('save_decision', { text: 'Coins are worth 5' }); await lead('ask_owner', { question: 'Which map?', options: [{ label: 'Desert' }] });
  x.engine.answer(x.db.get<any>('SELECT id FROM questions').id, 'Desert'); await idle(2); assert.match(x.runs[1].system, /Settled about the game so far[^]*- Coins are worth 5/); assert.equal(x.runs[1].resume, 's1'); assert.doesNotMatch(x.runs[1].prompt, /taking over/);
  gone.add('s2'); x.engine.chat(game.id, 'Add a shop'); await idle(4); assert.equal(x.runs.length, 4, 'tried once more, not again and again'); const again = x.runs[3]; assert.equal(again.resume, undefined); assert.match(again.prompt, /taking over[^]*Owner: A coin game please[^]*You asked: Which map\?\nOwner chose: Desert[^]*New:\nAdd a shop$/); assert.match(again.system, /Coins are worth 5/);
  assert.ok(x.db.all<any>(`SELECT text FROM messages WHERE role='app'`).some((m) => /started a new one from the chat/.test(m.text))); x.engine.chat(game.id, 'Thanks'); await idle(5); assert.equal(x.runs[4].resume, 's4', 'and it goes on from there');
  const id = x.add(game.id, 'A'); await x.until(id, 'review'); const n = x.runs.length; gone.add(x.engine.task(id).session_id!); await x.engine.decide(x.pending(id).id, 'change', 'Make it blue'); for (let i = 0; i < 300 && x.runs.length < n + 2; i++) await new Promise((r) => setTimeout(r, 10)); await x.until(id, 'review'); const back = x.runs.filter((r) => r.tools.some((t) => t.name === 'submit_for_review')).at(-1)!; assert.equal(back.resume, undefined); assert.match(back.prompt, /already worked on this[^]*Make it blue/); assert.equal(x.pending(id).version, 2);
});

test('the owner is told when a conversation was summarized', async () => {
  const x = setup(async (o, use) => { o.onEvent({ kind: 'compacted' }); write(o, 'src/shared/A.luau', 'return 1'); await use('submit_for_review', SUB); }), game = await x.engine.createGame('Long', undefined, 'Hi');
  x.runs[0].onEvent({ kind: 'compacted' }); assert.equal(x.db.all<any>(`SELECT text FROM messages WHERE role='app'`).filter((m) => /works from a summary/.test(m.text)).length, 1);
  const id = x.add(game.id, 'A'); await x.until(id, 'review'); assert.ok(x.db.all<any>('SELECT text FROM events WHERE task_id=?', id).some((m) => /summary of the older part/.test(m.text)));
});

test('a modeler asked for pictures hands in just those', async () => {
  const x = setup(async (o, use) => { write(o, 'Assets/Images/Broken.png', 'no picture'); await assert.rejects(use('submit_for_review', SUB), /No \.glb file[^]*only for pictures/); const b = Buffer.alloc(33); b.writeUInt32BE(0x89504e47); b.writeUInt32BE(1920, 16); b.writeUInt32BE(1080, 20); write(o, 'Assets/Images/Hero.png', b as any); await use('submit_for_review', SUB); }, { blender: () => ({ call: async () => 'fine', close: async () => {} }) }); x.engine.setSettings({ modeling: 'blender' });
  const game = await x.engine.createGame('Pics', undefined, ''), id = x.add(game.id, 'Page pictures', [], 'modeler'); await x.until(id, 'review'); assert.deepEqual(JSON.parse(x.pending(id).checks), ['Pictures only, no 3D model', 'Hero.png: 1920 by 1080']);
  await x.engine.decide(x.pending(id).id, 'approve', ''); assert.ok(existsSync(join(game.path, 'Assets/Images/Hero.png')));
});

test('a model is only handed in with its editable file, and the library keeps that file', async () => {
  let n = 0; const x = setup(async (o, use) => {
    n++; write(o, 'Assets/Models/Cup/Cup.glb', n === 1 ? GLB : `${GLB}    `); await assert.rejects(use('submit_for_review', SUB), n === 1 ? /editable file of Cup is missing[^]*blender_export/ : /from before your last changes/);
    write(o, 'Assets/Source/Cup.blend', 'the same'); if (n === 1) { await assert.rejects(use('submit_for_review', SUB), /Give search tags for Cup, then submit again/); await use('submit_for_review', { ...SUB, tags: [{ model: 'Cup.glb', tags: ['Mug', 'mug', ' coffee  cup! ', '<b>', ''] }, { model: 'Not here', tags: ['x'] }] }); } else await use('submit_for_review', SUB); // it has its tags already
  }, { blender: () => ({ call: async () => 'fine', close: async () => {} }) }); x.engine.setSettings({ modeling: 'blender' }); const game = await x.engine.createGame('Cups', undefined, ''), id = x.add(game.id, 'Cup', [], 'modeler'); await x.until(id, 'review');
  await x.engine.decide(x.pending(id).id, 'change', 'Bigger'); await x.until(id, 'review'); assert.equal(x.pending(id).version, 2); await x.engine.decide(x.pending(id).id, 'approve', '');
  await x.engine.keep(game.id, 'model-Cup'); const m = x.engine.models.list()[0]; assert.deepEqual(m.editable, ['blend']); assert.deepEqual([m.tags, (await x.engine.gameLibrary(game.id))[0].tags, x.db.get<any>('SELECT count(*) n FROM model_tags').n], [['mug', 'coffee cup', 'b'], ['mug', 'coffee cup', 'b'], 1]);
  assert.deepEqual([x.engine.models.change(m.id, { name: 'Cup', about: '' }).tags!.length, x.engine.models.change(m.id, { name: 'Cup', about: '', tags: ['Tea', ' '] }).tags], [3, ['tea']]); assert.equal(readFileSync(x.engine.models.source(m.id), 'utf8'), 'the same');
});

test('the orchestrator can tag models that were there before, in the game and in the library', async () => {
  const x = setup(async () => {}), game = await x.engine.createGame('Older', undefined, 'Hi'), put = (n: string) => { const at = join(game.path, 'Assets/Models', n, `${n}.glb`); mkdirSync(dirname(at), { recursive: true }); writeFileSync(at, `${GLB}${n}`, 'latin1'); }; put('Bench'); put('Oak Tree');
  const id = await x.engine.keep(game.id, 'model-Bench'), key = `saved/${id.slice(6)}`, tag = async (models: object[]) => String(await x.runs[0].tools.find((t) => t.name === 'tag_models')!.run({ models }));
  const all = await tag([]); assert.match(all, /^3 without tags/); for (const l of ['- Bench (Assets/Models/Bench)', '- Oak Tree (Assets/Models/Oak Tree)', `- ${key}: Bench.`]) assert.ok(all.includes(l), l);
  const some = await tag([{ model: 'Oak Tree', tags: ['Tree', 'plant'] }, { model: key, tags: ['seat'] }, { model: 'Nope', tags: ['x'] }, { model: 'Bench', tags: ['<>'] }]); assert.match(some, /^2 tagged\.\nNot tagged[^\n]*: Nope, Bench\.\n1 without tags[^]*- Bench /);
  assert.deepEqual((await x.engine.gameLibrary(game.id)).filter((i) => i.kind === 'model').map((i) => [i.id, i.tags]), [['model-Bench', ['seat']], ['model-Oak Tree', ['tree', 'plant']]], 'a model without its own shows those of its saved copy'); assert.deepEqual([x.engine.models.get(id.slice(6)).name, x.engine.models.get(id.slice(6)).tags], ['Bench', ['seat']]);
  assert.equal(await tag([{ model: 'Bench', tags: ['bench'] }]), '1 tagged.\nEvery model has tags.');
});
test('an agent that cannot do it stops with its reason, and goes on when it gets what is missing', async () => {
  let turn = 0; const x = setup(async (o, use) => { turn++; if (turn === 1) { await use('cannot_do', { why: 'No tool here can load photos.' }); return; } if (turn === 2) { o.onEvent({ kind: 'text', text: 'I looked, but\n\nthere is nothing.' }); return; } write(o, 'a.txt', 'x'); await use('submit_for_review', SUB); }), game = await x.engine.createGame('Stop', undefined, ''), a = x.add(game.id, 'Photos');
  await x.until(a, 'stopped'); assert.equal(x.engine.task(a).line, 'Could not do it: No tool here can load photos.'); assert.equal(x.engine.task(a).error, null); assert.match(x.db.get<any>('SELECT unread FROM games WHERE id=?', game.id).unread, /stopped, because it cannot do this: No tool here can load photos\./, 'the orchestrator hears why');
  x.engine.message(a, 'Try again'); await x.until(a, 'failed'); assert.match(x.engine.task(a).error!, /without handing anything in\. The last thing it said: "I looked, but there is nothing\."/);
  x.engine.message(a, 'Once more'); await x.until(a, 'review');
});
test('the orchestrator can send work in Review back, but not approve it', async () => {
  const x = setup(async (o, use) => { write(o, 'a.txt', o.prompt); await use('submit_for_review', SUB); }), game = await x.engine.createGame('Back', undefined, ''), a = x.add(game.id, 'Sign'); await x.until(a, 'review'); x.engine.chat(game.id, 'hi');
  const lead = x.runs.findLast((r) => r.tools.some((t) => t.name === 'request_change'))!, ask = async (id: number, change: string) => lead.tools.find((t) => t.name === 'request_change')!.run({ id, change }); assert.ok(!lead.tools.some((t) => /approve/.test(t.name)));
  assert.match(await ask(a, 'Make it red') as string, /Version 1 no longer waits/); await assert.rejects(ask(a, 'Again'), /nothing of it waits in Review/); await x.until(a, 'review'); assert.equal(x.pending(a).version, 2);
  assert.ok(x.runs.some((r) => /The orchestrator sends your work back for a change: Make it red/.test(r.prompt))); assert.equal(x.db.get<any>('SELECT note FROM reviews WHERE task_id=? AND version=1', a).note, 'The orchestrator asked: Make it red');
});

test('a complicated model needs pictures of the real thing, which its agent gets to see', async () => {
  const x = setup(async (o, use) => { write(o, 'a.txt', 'x'); await use('submit_for_review', SUB); }), game = await x.engine.createGame('Test Cars'); x.engine.chat(game.id, 'hi'); assert.match(x.runs[0].system, /nobody can look up what a real thing looks like/);
  const make = (more: object, agent = 'modeler') => x.runs[0].tools.find((t) => t.name === 'create_task')!.run({ title: 'Viper', agent, brief: 'A car', depends_on: [], styles: [], careful: true, ...more }) as Promise<string>, briefs = () => x.db.all<any>('SELECT brief FROM tasks ORDER BY id').map((t) => t.brief);
  await assert.rejects(async () => make({}), /no pictures of the real thing/); await assert.rejects(async () => make({ references: ['Assets/Reference/no.png'] }), /There is no picture/); await assert.rejects(async () => make({ references: [join(x.cfg.dataDir, 't.db')] }), /There is no picture/);
  const own = join(game.path, 'Assets', 'Reference', 'viper_front.jpg'); mkdirSync(dirname(own), { recursive: true }); writeFileSync(own, 'jpg'); const pasted = join(x.engine.pictureDir(game.id), 'side.png'); mkdirSync(dirname(pasted), { recursive: true }); writeFileSync(pasted, 'png');
  await make({ references: [own, 'Assets/Reference/viper_front.jpg', pasted] }); assert.deepEqual(briefs()[0].split('\n').slice(-2), ['- Assets/Reference/viper_front.jpg', `- ${pasted}`], 'once each, the way the agent can open them');
  await make({ no_references: 'made up' }); await make({ careful: false }); await make({}, 'scripter'); assert.deepEqual(briefs().slice(1), ['A car', 'A car', 'A car']);
  await Promise.all([[1, 'failed'], [2, 'failed'], [3, 'failed'], [4, 'review']].map(([id, s]) => x.until(id as number, s as string))); // Vertex Forge is not open here
});

test('every agent with nothing to do is listed, and one that works or waits for an answer is not', async () => {
  const x = setup(async (o, use, stopped) => { if (/Ask/.test(o.prompt)) { await use('ask_owner', { question: 'Red?', options: [] }); return; } await stopped; }, { maxAgents: 4 }), game = await x.engine.createGame('One'), other = await x.engine.createGame('Two'), names = () => x.engine.state(game.id).idle.map((i) => i.name);
  assert.deepEqual(names(), ['Scripter', 'Modeler']); x.engine.setSettings({ review: true }); x.engine.saveKind({ name: 'Car coder', role: 'scripter', about: 'Cars', count: 3, provider: 'claude', model: 'claude-sonnet-5-6', effort: 'high' });
  assert.deepEqual(names(), ['Scripter', 'Modeler', 'Car coder', 'Car coder', 'Car coder', 'Reviewer']); assert.match(x.engine.state(game.id).idle[2].runsOn, /high thinking/); assert.equal(new Set(x.engine.state(game.id).idle.map((i) => i.key)).size, 6);
  const add = (gid: number, title: string) => x.db.run(`INSERT INTO tasks(game_id,title,role,kind,brief,depends_on,created,updated) VALUES(?,?,'scripter','car-coder',?,'[]',1,1)`, gid, title, title), a = x.add(game.id, 'A'), b = add(other.id, 'B'), c = add(game.id, 'Ask'); x.engine.tick();
  for (let i = 0; i < 400 && !(x.runs.length === 3 && x.engine.task(c).status === 'waiting'); i++) await new Promise((r) => setTimeout(r, 20)); assert.deepEqual([a, b, c].map((t) => x.engine.task(t).status), ['running', 'running', 'waiting']);
  assert.deepEqual(names(), ['Modeler', 'Car coder', 'Reviewer'], 'one Car coder works in another game, one waits for an answer'); x.engine.stop(a); x.engine.stop(b); await x.until(a, 'stopped'); await x.until(b, 'stopped'); assert.deepEqual(names(), ['Scripter', 'Modeler', 'Car coder', 'Car coder', 'Reviewer']);
});

test('a model that two plans have is only taken from the plan that was named', async () => {
  const x = setup(async () => {}), d = (x.engine as any).d, game = await x.engine.createGame('Plans', undefined, 'Hi'), twin = { id: 'claude-opus-5-5', about: '', efforts: [] };
  d.models = () => ({ claude: [{ ...twin, name: 'Opus 5.5' }], codex: [], gemini: [{ ...twin, name: 'Claude Opus 5.5 (Gemini plan)' }] });
  const save = (a: object) => x.runs[0].tools.find((t) => t.name === 'save_agent')!.run({ name: 'Second Opus', role: 'scripter', makes: 'Code', how_many: 1, model: twin.id, thinking: '', ...a }) as Promise<string>, now = () => x.engine.settings.get().crew[0]?.provider;
  await assert.rejects(async () => save({}), /The Claude plan and the Gemini plan both have claude-opus-5-5.*claude or gemini/); assert.equal(now(), undefined);
  assert.match(await save({ plan: 'gemini' }), /Added. It runs on Claude Opus 5.5 \(Gemini plan\), on the owner's Gemini plan/); assert.equal(now(), 'gemini');
  await save({ how_many: 2 }); assert.equal(now(), 'gemini', 'it stays on its plan'); await save({ plan: 'claude' }); assert.equal(now(), 'claude');
  await save({ model: 'Claude Opus 5.5 (Gemini plan)' }); assert.equal(now(), 'gemini', 'the full name is enough'); await assert.rejects(async () => save({ plan: 'codex' }), /not available on the ChatGPT plan/);
});
test('own kinds of agent run on their own model, wait at their own number, and can outnumber the limit', async () => {
  const x = setup(async (o, use, stopped) => { if (/Hold/.test(o.prompt)) return stopped; write(o, `src/shared/${/Task (\d+)/.exec(o.prompt)![1]}.luau`, 'return 1\n'); await use('submit_for_review', SUB); }, { maxAgents: 3 });
  const game = await x.engine.createGame('Crew', undefined, 'Hi'), lead = async (n: string, a: any) => x.runs[0].tools.find((t) => t.name === n)!.run(a) as Promise<string>;
  await assert.rejects(lead('save_agent', { name: 'Car Coder', role: 'scripter', makes: 'Cars', how_many: 4, model: 'gpt-9', thinking: '' }), /not available/); await assert.rejects(lead('create_task', { title: 'T', agent: 'car-coder', brief: 'b', depends_on: [], styles: [] }), /There is no agent/);
  assert.match(await lead('save_agent', { name: 'Car Coder', role: 'scripter', makes: 'Cars with working doors', how_many: 2, model: 'claude-opus-5-6', thinking: 'xhigh' }), /Added.*car-coder/); x.engine.saveKind({ name: 'Prop Coder', role: 'scripter', about: '', count: 8, provider: 'claude', model: 'claude-haiku-5-5', effort: 'low' });
  for (const name of ['Scripter', 'reviewer', 'car coder']) assert.throws(() => x.engine.saveKind({ name, role: 'scripter', about: '', count: 1, provider: 'claude', model: 'm', effort: '' }), /already an agent/); assert.throws(() => x.engine.saveKind({ name: 'X', role: 'scripter', about: '', count: 21, provider: 'claude', model: 'm', effort: '' }), /between 1 and 20/);
  const add = async (agent: string, careful = false) => Number(/\d+/.exec(await lead('create_task', { title: agent, agent, brief: 'Hold', depends_on: [], styles: [], careful }))![0]);
  const cars = [await add('car-coder'), await add('Car Coder'), await add('car-coder'), await add('car-coder')], props = [await add('prop-coder', true), await add('prop-coder')], plain = await add('scripter', true);
  await x.until(props[0], 'queued').catch(() => {}); for (let i = 0; i < 300 && x.engine.busy() < 3; i++) await new Promise((r) => setTimeout(r, 20));
  const running = () => x.engine.state(game.id).tasks.filter((t) => t.busy).map((t) => t.id); assert.deepEqual(running(), [cars[0], cars[1], props[0]], 'two cars at most, so a prop goes before the third car');
  const by = (id: number) => x.runs.find((r) => r.prompt.includes(`Task ${id}:`))!; assert.deepEqual([by(cars[0]).model, by(cars[0]).effort, by(props[0]).model, by(props[0]).effort], ['claude-opus-5-6', 'xhigh', 'claude-haiku-5-5', 'low'], 'careful work keeps the thinking chosen for the kind');
  assert.match(by(cars[0]).system, /you are the Car Coder[^]*working doors/); assert.equal(x.engine.state(game.id).tasks[0].agent, 'Car Coder');
  x.engine.removeKind('prop-coder'); x.engine.stop(props[0]); await x.until(props[0], 'stopped'); for (let i = 0; i < 300 && !running().includes(props[1]); i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(by(props[1]).model, x.cfg.models.scripter, 'work of a removed kind goes to the standard one'); assert.equal(x.engine.state(game.id).tasks[4].agent, 'Scripter');
  for (const id of [cars[2], cars[3], plain]) x.engine.stop(id); for (const id of running()) x.engine.stop(id); for (let i = 0; i < 300 && x.engine.busy(); i++) await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(openSettings(x.db, x.cfg).get().crew.map((k) => k.id), ['car-coder'], 'kept for the next start');
});

test('usage counts each run once, also when a session goes on or starts again', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rgm usage-')), db = openDb(join(dir, 't.db')); cleanup.push(() => { db.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); });
  const g = db.run(`INSERT INTO games(name, path, created) VALUES('G','p',1)`), t = db.run(`INSERT INTO tasks(game_id,title,role,brief) VALUES(?,'Car','modeler','b')`, g);
  const run = (session: string, cost: number | null, output: number, name = 'Modeler', game: number | null = g) => record(db, { who: 'agent', name, provider: cost === null ? 'codex' : 'claude', model: 'm', effort: '', session, ms: 5, game, task: game && t }, { cost, input: output * 10, cached: 0, output });
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
  near(run('a', 1, 100), 1); near(run('a', 1.5, 150), 0.5); near(run('a', 0.2, 20), 0.2); near(run('b', 2, 200, 'Car Modeler'), 2); near(run('c', null, 50), 0); near(run('d', 0.3, 30, 'Learning a style', null), 0.3); assert.equal(record(db, { who: 'agent', name: 'x', provider: 'claude', model: 'm', effort: '', session: 'z', ms: 1, game: g, task: t }, undefined), 0);
  const all = usage(db, 0, null); near(all.total.cost, 4); assert.deepEqual([all.total.runs, all.total.unpriced, all.total.output], [6, 1, 450]); assert.deepEqual(all.agents.map((r) => [r.name, r.provider, r.runs]), [['Car Modeler', 'claude', 1], ['Modeler', 'claude', 3], ['Learning a style', 'claude', 1], ['Modeler', 'codex', 1]]);
  assert.deepEqual(all.games.map((r) => r.name), ['G', 'Learning styles']); near(all.tasks[0].cost, 3.7); assert.equal(usage(db, Date.now() + 9e5, null).total.runs, 0); near(usage(db, 0, g).total.cost, 3.7);
  // A database from before usage was written down keeps what is known, once.
  const old = join(dir, 'old.db'), a = openDb(old); a.run(`INSERT INTO tasks(game_id,title,role,brief,cost,check_cost,session_id,updated) VALUES(1,'T','modeler','b',0.5,0.25,'s',7)`); a.run('DROP TABLE usage'); a.close();
  openDb(old).close(); const b = openDb(old); near(usage(b, 0, null).total.cost, 0.75); assert.equal(usage(b, 0, null).total.runs, 2); near(record(b, { who: 'agent', name: 'Modeler', provider: 'claude', model: 'm', effort: '', session: 's', ms: 1, game: 1, task: 1 }, { cost: 0.8, input: 1, cached: 0, output: 1 }), 0.3); b.close();
});

test('the Reviewer sends work back twice at most, then the owner decides, and owner changes start a new count', async () => {
  const x = setup(async (o, use) => {
    if (o.system.includes('You are the Reviewer')) { for (const t of ['Write', 'Edit']) assert.equal(o.gate(t, { file_path: 'a.txt' }).allow, false); await use('finish_check', { ok: false, report: 'Too small', fixes: '- make it 4 studs' }); }
    else { write(o, 'a.txt', String(Math.random())); await use('submit_for_review', { ...SUB, summary: 'My crate' }); }
  }, { review: true });
  const game = await x.engine.createGame('Test Review'), a = x.add(game.id, 'A'); await x.until(a, 'review');
  const all = () => x.engine.state(game.id).reviews as any[]; assert.deepEqual(all().map((r) => [r.version, r.status, r.sent_back]), [[1, 'changes', 1], [2, 'changes', 1], [3, 'pending', 0]]);
  assert.match(x.pending(a).report, /Too small[^]*4 studs/); const lead = x.runs.filter((r) => r.tools.some((t) => t.name === 'create_task')), runs = x.runs.filter((r) => !lead.includes(r)).map((r) => /Reviewer/.test(r.system) ? 'check' : 'make'); assert.deepEqual(runs, ['make', 'check', 'make', 'check', 'make', 'check']); assert.equal(lead.length, 1, 'the orchestrator hears it once'); assert.match(lead[0].prompt, /came back 3 times now[^]*4 studs/);
  assert.match(x.runs[1].prompt, /My crate/); assert.match(x.runs[2].prompt, /reviewer[^]*4 studs/); assert.match(x.runs[3].prompt, /Version 1, by you: - make it 4 studs/); assert.equal(x.runs[1].model, 'claude-opus-5-6'); assert.equal(x.runs[1].effort, 'high');
  assert.equal(existsSync(join(game.path, 'a.txt')), false); await x.engine.decide(x.pending(a).id, 'change', 'Make it blue'); await x.until(a, 'review');
  assert.equal(all().length, 6); await x.engine.decide(x.pending(a).id, 'approve', ''); assert.ok(existsSync(join(game.path, 'a.txt')));
});

test('a Reviewer that fails, is stopped or is cut off by closing the app never blocks the work', async () => {
  let hang = false;
  const x = setup(async (o, use, stopped) => { if (o.system.includes('You are the Reviewer')) { if (hang) await stopped; else throw new Error('usage limit'); } else { write(o, `${basename(o.cwd)}.txt`, String(Math.random())); await use('submit_for_review', SUB); } }, { review: true });
  const game = await x.engine.createGame('Test Fail'), a = x.add(game.id, 'A'); await x.until(a, 'review'); assert.match(x.pending(a).report, /did not finish[^]*usage limit/);
  hang = true; const checking = async (id: number) => { for (let i = 0; i < 300; i++) { const t = x.engine.state(game.id).tasks.find((y) => y.id === id)!; if (t.status === 'checking' && t.busy) return; await new Promise((r) => setTimeout(r, 20)); } assert.fail('never checked'); };
  const b = x.add(game.id, 'B'); await checking(b); x.engine.stop(b); await x.until(b, 'review'); assert.match(x.pending(b).report, /stopped/);
  const c = x.add(game.id, 'C'); await checking(c); await x.engine.decide(x.pending(b).id, 'approve', ''); x.engine.message(c, 'Also blue'); x.engine.stop(c); hang = false; await x.until(c, 'review'); assert.ok(x.runs.some((r) => /Also blue/.test(r.prompt)), 'a message during the check still reaches the agent');
  x.engine.setSettings({ review: true }); hang = true; const d = x.add(game.id, 'D'); await checking(d); const again = new Engine({ cfg: x.cfg, db: (x.engine as any).d.db, runner: (() => {}) as any, trends: {} as any, vf: {} as any }); assert.equal(again.task(d).status, 'review'); x.engine.stop(d); await x.until(d, 'review');
});

test('a check that hangs starts again by itself once, never blocks the work, and the orchestrator can restart it', async () => {
  type Way = 'silent' | 'busy' | 'fine'; let ways: Way[] = []; const late: (() => Promise<unknown>)[] = [];
  const x = setup(async (o, use) => {
    if (!o.system.includes('You are the Reviewer')) { if (o.tools.some((t) => t.name === 'submit_for_review')) { write(o, `${basename(o.cwd)}.txt`, String(Math.random())); await use('submit_for_review', SUB); } return; }
    const way = ways.shift() ?? 'fine'; if (way === 'fine') { await use('finish_check', { ok: true, report: 'Checked', fixes: '' }); return; }
    const beat = way === 'busy' ? setInterval(() => o.alive?.(), 10) : undefined; // stopping it changes nothing: like a program that is gone without a word
    await new Promise<void>((ok) => late.push(async () => { clearInterval(beat); await use('finish_check', { ok: false, report: 'Too late', fixes: '- nothing' }); ok(); }));
  }, { review: true });
  const { id } = await x.engine.createGame('Hang'); x.engine.chat(id, 'hi'); const tool = async (n: string, a: any = {}) => String(await x.runs[0].tools.find((t) => t.name === n)!.run(a)), t = (n: number) => x.engine.task(n), checks = () => x.runs.filter((r) => /You are the Reviewer/.test(r.system)).length;
  const wait = async (f: () => unknown) => { for (let i = 0; i < 900 && !f(); i++) await new Promise((r) => setTimeout(r, 20)); assert.ok(f()); }, said = (n: number) => x.db.all<{ text: string }>('SELECT text FROM events WHERE task_id=? ORDER BY id', n).map((e) => e.text).join('\n');
  x.engine.watch = { every: 20, quiet: 2000, all: 60_000, stop: 100 };
  ways = ['silent']; const a = x.add(id, 'A'); await x.until(a, 'review'); assert.equal(checks(), 2); assert.equal(x.pending(a).report, 'Checked'); assert.match(said(a), /Nothing came from the Reviewer/);
  // The one that was given up speaks after all: too late.
  await late.shift()!(); await new Promise((r) => setTimeout(r, 60)); assert.equal(t(a).status, 'review'); assert.equal(x.pending(a).report, 'Checked');
  ways = ['silent', 'silent']; const b = x.add(id, 'B'); await x.until(b, 'review'); assert.equal(checks(), 4); assert.match(x.pending(b).report, /went silent twice/); assert.equal(x.engine.busy(), 0);
  // It is not silent, but does not come to an end either.
  x.engine.watch = { every: 20, quiet: 2000, all: 3000, stop: 100 }; ways = ['busy']; const c = x.add(id, 'C'); await x.until(c, 'review'); assert.equal(checks(), 5); assert.match(x.pending(c).report, /did not finish checking this version within/);
  // Skipped or paused while it hangs: that ends it as well.
  x.engine.watch = { every: 20, quiet: 60_000, all: 60_000, stop: 100 }; ways = ['silent']; const d = x.add(id, 'D'); await wait(() => checks() === 6); x.engine.stop(d); await x.until(d, 'review'); assert.match(x.pending(d).report, /You skipped the check/);
  ways = ['silent']; const e = x.add(id, 'E'); await wait(() => checks() === 7); await tool('pause_agents', { ids: [e] }); await wait(() => !(x.engine as any).starting.has(e)); assert.equal(t(e).status, 'stopped'); await tool('resume_agents', { ids: [e] }); await x.until(e, 'review'); assert.equal(x.pending(e).report, 'Checked');
  // The orchestrator starts one again that hangs, and one that ended without a check.
  ways = ['silent']; const f = x.add(id, 'F'); await wait(() => checks() === 9); assert.match(await tool('list_tasks'), /\[checking\].*with the Reviewer for 0 minutes/); assert.match(await tool('restart_check', { id: f }), /starts again/); await x.until(f, 'review'); assert.equal(checks(), 10); assert.equal(x.pending(f).report, 'Checked');
  await tool('restart_check', { id: b }); await x.until(b, 'review'); assert.equal(checks(), 11); assert.equal(x.pending(b).report, 'Checked');
  await x.engine.decide(x.pending(a).id, 'approve', ''); await assert.rejects(tool('restart_check', { id: a }), /no version of it/); x.engine.setSettings({ review: false }); await assert.rejects(tool('restart_check', { id: b }), /turned off/);
  for (const f of late) await f();
});

test('the orchestrator sets, lists and removes reminders of its own game, and the state says what runs it', async () => {
  const x = setup(async () => {}), said: string[] = []; (x.engine as any).d.remind = reminders({ db: x.db, say: (_id, t) => said.push(t), show: () => {}, changed: () => {} }); const { id } = await x.engine.createGame('Clock'), other = await x.engine.createGame('Other'); x.engine.chat(id, 'hi'); x.engine.chat(other.id, 'hi');
  const tool = async (i: number, n: string, a: any = {}) => String(await x.runs[i].tools.find((t) => t.name === n)!.run(a));
  assert.match(await tool(0, 'list_reminders'), /^It is \w+day, .* now\.\nNo reminders are set\.$/); assert.match(await tool(0, 'set_reminder', { text: 'Ship it', in_minutes: 90 }), /^Reminder 1 is set for .* It is .* now\.$/); assert.match(await tool(0, 'list_reminders'), /\n1: .*: Ship it$/); assert.match(await tool(1, 'list_reminders'), /No reminders/);
  await assert.rejects(tool(0, 'set_reminder', { text: 'x' }), /either/); await assert.rejects(tool(0, 'set_reminder', { text: 'x', at: '2020-01-01 10:00' }), /time has already passed\. It is/); await assert.rejects(tool(1, 'remove_reminder', { id: 1 }), /no reminder 1/); assert.equal(await tool(0, 'remove_reminder', { id: 1 }), 'Removed: Ship it');
  assert.deepEqual(x.engine.state(id).leadOn, { provider: x.engine.settings.get().ai.orchestrator.provider, model: x.engine.settings.get().ai.orchestrator.model });
});
test('the orchestrator hears of a new Vertex Forge, and who is modeling then', async () => {
  const x = setup(async () => {}); let next: any = null; (x.engine as any).d.forge = { find: async () => next, installed: () => '0.9.0-beta.8', needsRestart: () => true }; const { id } = await x.engine.createGame('Shapes'), u = { now: '0.9.0-beta.8', next: '0.9.0-beta.9', notes: 'Faster booleans' }; x.engine.settings.set({ modeling: 'vertex-forge' });
  assert.equal(x.engine.forgeUpdate(u), false); assert.equal(x.runs.length, 0); // no game has models yet
  const task = x.db.run(`INSERT INTO tasks(game_id, role, title, brief, status, created, updated) VALUES(?, 'modeler', 'Barrel', 'b', 'working', 1, 1)`, id); (x.engine as any).tabs.set('t1', task); assert.equal(x.engine.forgeUpdate(u), true);
  assert.match(x.runs[0].prompt, /Vertex Forge 0\.9\.0-beta\.9 is out\. 0\.9\.0-beta\.8 is installed.*\nFaster booleans\n\nRecommend it.*1 modeling task is in Vertex Forge now/s);
  const tool = async (a: any = {}) => String(await x.runs[0].tools.find((t) => t.name === 'vertex_forge_update')!.run(a)); assert.match(await tool(), /beta\.8 is installed, and no newer one.*still uses the old ones/); next = u; assert.match(await tool(), /is out/);
  assert.match(await tool(), /In Vertex Forge now: task \d+ \(Barrel\)/); (x.engine as any).tabs.clear(); assert.match(await tool(), /Nobody is modeling now/);
});
test('the orchestrator designs controls for the Admin page of its own game, and cannot use them', async () => {
  const x = setup(async () => {}); let sent = 0; (x.engine as any).d.controls = adminControls({ db: x.db, folder: (id) => x.engine.game(id).path, publish: async () => { sent++; }, player: async () => null, changed: () => {} }); const { id } = await x.engine.createGame('Live'), other = await x.engine.createGame('Other'); x.engine.chat(id, 'hi'); x.engine.chat(other.id, 'hi');
  const tool = async (i: number, n: string, a: any = {}) => String(await x.runs[i].tools.find((t) => t.name === n)!.run(a));
  assert.match(await tool(0, 'set_admin_control', { id: 'announce', name: 'Tell everyone', fields: [{ id: 'words', kind: 'long_text', label: 'Message' }] }), /"Tell everyone" is added\. The owner cannot use it until .*with this in the brief:\n.*"BrickForeman"/); assert.match(await tool(0, 'list_admin_controls'), /^\{"id":"announce".*"ready":false\}\n\nWhen the owner/); assert.match(await tool(1, 'list_admin_controls'), /^There are none yet/);
  await assert.rejects(tool(0, 'set_admin_control', { id: 'announce', name: 'X', fields: [{ id: 'a b', kind: 'text', label: 'A' }] }), /id of its own/); await assert.rejects(tool(1, 'remove_admin_control', { id: 'announce' }), /There are: none/); assert.match(await tool(0, 'remove_admin_control', { id: 'announce' }), /is gone/); assert.equal(sent, 0);
});
test('a test save is gone after the approval unless it is to stay, and the orchestrator can remove saves', async () => {
  let mine: Record<string, object> = {}, only = false; const save = (about: string, more = {}) => ({ about, ...more, saves: [{ store: 'P', key: '{player}', value: 1 }] }), x = setup(async (o, use) => { if (o.tools.some((t) => t.name === 'submit_for_review')) { if (!only) write(o, `${basename(o.cwd)}.txt`, String(Math.random())); for (const [n, v] of Object.entries(mine)) write(o, `Assets/TestPlayers/${n}.json`, JSON.stringify(v)); await use('submit_for_review', SUB); } });
  const game = await x.engine.createGame('Saves'), id = game.id; x.engine.chat(id, 'hi'); const tool = async (n: string, a: any = {}) => String(await x.runs[0].tools.find((t) => t.name === n)!.run(a)), names = () => x.engine.gamePlayers(id).map((p) => p.name), go = async (saves: typeof mine) => { mine = saves; const t = x.add(id, 'T'); await x.until(t, 'review'); return t; };
  let t = await go({ "New Year's (1)": save('Only for this'), Rich: save('Has much', { keep: true }) }); assert.match(x.pending(t).checks, /New Year's \(1\), Rich \(stays in the game\)/); assert.deepEqual((await x.engine.testPlayers(x.pending(t).id)).map((p) => [p.name, p.brief]), [["New Year's (1)", true], ['Rich', false]]);
  await x.engine.decide(x.pending(t).id, 'approve', ''); assert.deepEqual(names(), ['Rich']); assert.ok(existsSync(join(game.path, `task-${t}.txt`)) || readdirSync(game.path).some((f) => f.endsWith('.txt')), 'the work itself is in'); assert.equal((await git(game.path, 'status', '--porcelain')).trim(), '');
  // One that was in the game before stays, also when work changed it. The name of one that is gone can be used again.
  t = await go({ Rich: save('Has more'), "New Year's (1)": save('Again') }); assert.deepEqual((await x.engine.testPlayers(x.pending(t).id)).filter((p) => p.fresh).map((p) => [p.name, p.brief]), [["New Year's (1)", true], ['Rich', false]]); await x.engine.decide(x.pending(t).id, 'approve', ''); assert.deepEqual(x.engine.gamePlayers(id), [{ name: 'Rich', about: 'Has more' }]);
  await x.engine.undo(t, false); assert.deepEqual(x.engine.gamePlayers(id), [{ name: 'Rich', about: 'Has much' }], 'undoing still works'); await x.engine.undo(t, true); assert.deepEqual(x.engine.gamePlayers(id), [{ name: 'Rich', about: 'Has more' }], 'and putting it back, without the save that was only for the check');
  // Work that is nothing but saves was asked for because of them.
  only = true; t = await go({ 'Late game': save('Far') }); assert.match(x.pending(t).checks, /Late game \(stays in the game\)/); assert.equal((await x.engine.testPlayers(x.pending(t).id)).find((p) => p.name === 'Late game')!.brief, false); await x.engine.decide(x.pending(t).id, 'approve', ''); assert.deepEqual(names(), ['Late game', 'Rich']); await tool('remove_test_saves', { names: ['Late game'] });
  assert.equal(await tool('list_test_saves'), 'Rich: Has more'); await assert.rejects(tool('remove_test_saves', { names: ['Rich', '../Poor'] }), /no test save "\.\.\/Poor"\. There are: Rich/); assert.deepEqual(names(), ['Rich'], 'all or none'); assert.equal(await tool('remove_test_saves', { names: ['Rich'] }), 'Removed: Rich. Left: none.'); assert.deepEqual(names(), []); assert.equal((await git(game.path, 'status', '--porcelain')).trim(), '');
});
test('a pause also holds work that is with the Reviewer, and resuming goes on with the check', async () => {
  let slow = true, bad = true; const x = setup(async (o, use, stopped) => {
    if (o.system.includes('You are the Reviewer')) { if (slow) { await use('finish_check', { ok: false, report: 'r', fixes: '- fix' }); await stopped; o.onEvent({ kind: 'tool', name: 'Read', input: { file_path: 'a.txt' } } as any); return; } await use('finish_check', { ok: !bad, report: 'Checked', fixes: bad ? '- fix it' : '' }); bad = false; }
    else if (o.tools.some((t) => t.name === 'submit_for_review')) { write(o, `${basename(o.cwd)}.txt`, String(Math.random())); await use('submit_for_review', SUB); } }, { review: true });
  const game = await x.engine.createGame('Hold'), id = game.id; x.engine.chat(id, 'hi'); const tool = async (n: string, a: any = {}) => String(await x.runs[0].tools.find((t) => t.name === n)!.run(a)), t = (n: number) => x.engine.task(n), wait = async (f: () => unknown) => { for (let i = 0; i < 300 && !f(); i++) await new Promise((r) => setTimeout(r, 20)); assert.ok(f()); }, makes = () => x.runs.filter((r) => r.tools.some((q) => q.name === 'submit_for_review')).length, checks = () => x.runs.filter((r) => /You are the Reviewer/.test(r.system)).length;
  const a = x.add(id, 'A'); await wait(() => checks() === 1 && t(a).status === 'checking'); assert.match(await tool('pause_agents', { ids: [] }), new RegExp(`^Paused: none that worked\\. Were with the Reviewer, whose check starts again when they are resumed: ${a}\\.`)); assert.match(await tool('list_tasks'), /\[stopped\].*its check is paused/); assert.match(await tool('resume_agents', { ids: [a] }), /still being stopped/);
  await wait(() => !x.engine.busy()); await new Promise((r) => setTimeout(r, 60)); assert.deepEqual([t(a).status, makes(), checks()], ['stopped', 1, 1], 'nothing started again'); assert.match(t(a).line, /^Paused before the Reviewer/); assert.equal(new Engine({ cfg: x.cfg, db: x.db, runner: (() => {}) as any, trends: {} as any, vf: {} as any }).task(a).status, 'stopped', 'also after the app was closed');
  // Resumed: the check, not the agent. What the Reviewer finds then goes back as usual.
  slow = false; assert.match(await tool('resume_agents', { ids: [a] }), /goes on/); await x.until(a, 'review'); assert.deepEqual([makes(), checks()], [2, 3]); assert.match(x.pending(a).report, /Checked/);
  // The Reviewer was turned off meanwhile.
  slow = true; const b = x.add(id, 'B'); await wait(() => checks() === 4 && t(b).status === 'checking'); await tool('pause_agents', { ids: [b] }); await assert.rejects(tool('move_task', { id: b, agent: 'modeler' }), /still being stopped/); await wait(() => !x.engine.busy()); x.engine.setSettings({ review: false }); await tool('resume_agents', { ids: [b] }); assert.equal(t(b).status, 'review'); assert.match(x.pending(b).report, /nobody has checked/);
  assert.match(await tool('move_task', { id: a, agent: 'modeler' }).catch((e) => e.message), /waits for the owner/, 'a move that was refused is not remembered'); assert.equal((x.engine as any).moving.size, 0);
  // What was written to the agent during the pause is not passed over.
  x.engine.setSettings({ review: true }); slow = true; const c = x.add(id, 'C'); await wait(() => checks() === 5 && t(c).status === 'checking'); await tool('pause_agents', { ids: [c] }); x.db.update('tasks', c, { inbox: '["Make it blue"]' }); await wait(() => !x.engine.busy()); const n = makes(); x.engine.setSettings({ review: false }); await tool('resume_agents', { ids: [c] }); await wait(() => makes() === n + 1); assert.match(x.runs.at(-1)!.prompt, /Make it blue/); await x.until(c, 'review');
});

test('before an update everybody finishes their step and pauses, and goes on by themselves afterwards or when it is called off', async () => {
  let slow = true, hears = true; const told: string[] = [], ends = new Map<string, () => void>(), x = setup(async (o, use, stopped) => {
    if (o.system.includes('You are the Reviewer')) { if (slow) return void await stopped; return void await use('finish_check', { ok: true, report: 'Checked', fixes: '' }); }
    if (/Task \d+: (Quick)/.test(o.prompt) || !slow) { write(o, `${basename(o.cwd)}.txt`, String(Math.random())); return void await use('submit_for_review', SUB); }
    await Promise.race([stopped, new Promise<void>((ok) => { ends.set(o.cwd, ok); })]); // ends its turn without handing anything in
  }, { review: true, maxAgents: 3, push: (o, text) => { told.push(text); if (/^\[App\] The app is about to be updated/.test(text) && hears && !/Deaf/.test(o.prompt)) setTimeout(() => ends.get(o.cwd)?.(), 30); return true; } });
  const wait = async (f: () => unknown, why = '') => { for (let i = 0; i < 400 && !f(); i++) await new Promise((r) => setTimeout(r, 20)); assert.ok(f(), why); }, t = (n: number) => x.engine.task(n), saved = () => x.db.get<{ value: string }>(`SELECT value FROM settings WHERE key='easing'`)?.value;
  const game = await x.engine.createGame('Updates'), id = game.id, a = x.add(id, 'Listens'), b = x.add(id, 'Deaf'), c = x.add(id, 'Quick'); await wait(() => t(c).status === 'checking' && ends.size === 2 && x.runs.some((r) => /You are the Reviewer/.test(r.system))); const d = x.add(id, 'Later'); assert.equal(t(d).status, 'queued');
  const shut: string[] = []; (x.engine as any).d.desk = { hold: (why = '') => void shut.push(why), leave: async () => {}, barred: () => false, available: () => false, fresh() {}, holds: () => false, free() {}, shutdown: async () => {}, state: () => ({ using: [], waiting: [] }), folder: () => null };
  x.engine.easeOff(); x.engine.easeOff(); assert.equal(shut.length, 1); assert.match(shut[0], /end your turn now/, 'nobody gets a Studio window any more'); assert.equal(told.filter((s) => /finish only the step/.test(s)).length, 2, 'each once');
  x.runs.find((r) => /Task \d+: Deaf/.test(r.prompt))!.onEvent({ kind: 'compacted' }); assert.ok(!told.some((s) => /is a summary now/.test(s)), 'its task is not handed to it again while it stops'); assert.match(t(b).inbox, /is a summary now/); await wait(() => t(a).status === 'stopped' && t(c).status === 'stopped'); await new Promise((r) => setTimeout(r, 60)); assert.match(t(a).line, /^Paused for the update/); assert.equal(t(a).error, null, 'no failure'); assert.deepEqual([t(b).status, t(d).status], ['running', 'queued'], 'nobody starts instead'); assert.deepEqual(x.engine.finishing(), ['Deaf']);
  x.engine.chat(id, 'Hello?'); assert.equal((x.engine as any).lead.size, 0, 'what the owner writes meanwhile waits too');
  x.engine.hurry(); await wait(() => !x.engine.finishing().length); assert.match(t(b).line, /^Paused for the update/); assert.deepEqual(JSON.parse(saved()!), { ids: [a, b, c], leads: [[id, false]] });
  // The app opens again: the same three go on, and so does the orchestrator.
  const n = x.runs.length, e = new Engine({ cfg: x.cfg, db: x.db, runner: (r) => { x.runs.push(r); return { push: () => false, stop: () => {}, done: new Promise(() => {}) }; }, trends: {} as any, vf: {} as any }); e.goOn(); await wait(() => x.runs.length === n + 4); const more = x.runs.slice(n);
  assert.ok(more.some((r) => /You are the Reviewer/.test(r.system)) && more.some((r) => /Hello\?/.test(r.prompt)) && more.filter((r) => r.resume && r.prompt === 'Continue where you left off.').length === 1 && more.some((r) => r.resume && /^\[App\] The older part[^]*Task \d+: Deaf/.test(r.prompt)), more.map((r) => r.prompt.slice(0, 60)).join('|')); assert.equal(saved(), undefined); assert.equal(t(d).status, 'queued', 'still waits for a free place'); e.shutdown();
  // Called off. One hears both messages in time, one has ended its turn already.
  x.db.run(`UPDATE tasks SET status='denied'`); x.db.run('DELETE FROM settings WHERE key=?', 'easing'); (x.engine as any).easing = null; const f = x.add(id, 'Listens too'), g = x.add(id, 'Deaf two'); await wait(() => ends.size === 4); told.length = 0; x.engine.easeOff(); x.runs.find((r) => /Task \d+: Deaf two/.test(r.prompt))!.onEvent({ kind: 'compacted' }); await wait(() => t(f).status === 'stopped'); slow = false; x.engine.goOn(); assert.ok(told.some((s) => /called off/.test(s))); assert.match(told.at(-1)!, /is a summary now/); assert.equal(t(g).inbox, '[]'); assert.equal(shut.at(-1), '', 'Studio opens again'); await x.until(f, 'review'); assert.equal(t(g).status, 'running', 'never stopped');
  hears = false; [...ends.values()].at(-1)!(); await x.until(g, 'failed'); assert.match(t(g).error!, /without handing anything in/, 'counts again as before'); assert.ok(![f, g].some((n) => (x.engine as any).eased.has(n)));
});
test('the owner pauses everybody, which outlasts a restart and an update, while the orchestrator still answers', async () => {
  const told: string[] = [], ends = new Map<string, () => void>(), x = setup(async (o, _use, stopped) => { if (!o.system.includes('orchestrator of')) await Promise.race([stopped, new Promise<void>((ok) => { ends.set(o.cwd, ok); })]); }, { maxAgents: 2, push: (o, text) => { told.push(text); if (/^\[App\] The owner paused all agents/.test(text)) setTimeout(() => ends.get(o.cwd)?.(), 30); return true; } });
  const wait = async (f: () => unknown, why = '') => { for (let i = 0; i < 400 && !f(); i++) await new Promise((r) => setTimeout(r, 20)); assert.ok(f(), why); }, t = (n: number) => x.engine.task(n), game = await x.engine.createGame('Calm'), id = game.id, a = x.add(id, 'One'), b = x.add(id, 'Two'); await wait(() => ends.size === 2); const c = x.add(id, 'Three');
  const shut: string[] = []; (x.engine as any).d.desk = { hold: (why = '') => void shut.push(why), leave: async () => {}, barred: () => false, available: () => false, fresh() {}, holds: () => false, free() {}, shutdown: async () => {}, state: () => ({ using: [], waiting: [] }), folder: () => null };
  assert.equal(x.engine.allPaused(), null); x.engine.goOn(true); x.engine.easeOff(undefined, true); assert.deepEqual(x.engine.allPaused(), { finishing: 2 }); assert.equal(told.filter((s) => /owner lets you go on/.test(s)).length, 2);
  await wait(() => t(a).status === 'stopped' && t(b).status === 'stopped'); assert.equal(t(a).line, 'Paused together with all agents'); await wait(() => shut.at(-1) === '', 'Studio is free for the owner again'); assert.equal(t(c).status, 'queued', 'nobody starts'); assert.throws(() => x.engine.resume(a), /paused all agents/); assert.deepEqual(x.engine.state(id).allPaused, { finishing: 0 });
  const n = x.runs.length; x.engine.chat(id, 'Are you there?'); await wait(() => x.runs.length === n + 1 && !(x.engine as any).lead.size, 'the orchestrator answers meanwhile');
  // An update in between: called off, and done. The pause stays in both cases.
  x.engine.easeOff(); assert.match(shut.at(-1)!, /about to be updated/); x.engine.goOn(); assert.deepEqual(x.engine.allPaused(), { finishing: 0 }); assert.equal(x.runs.length, n + 1); x.engine.easeOff(); x.engine.chat(id, 'And now?'); assert.equal((x.engine as any).lead.size, 0);
  const runs: any[] = [], e = new Engine({ cfg: x.cfg, db: x.db, runner: (r) => { runs.push(r); return { push: () => false, stop: () => {}, done: new Promise(() => {}) }; }, trends: {} as any, vf: {} as any }); e.wake(); e.goOn(); e.tick(); await wait(() => runs.length === 1); assert.match(runs[0].prompt, /And now\?/, 'only the orchestrator goes on'); assert.deepEqual(e.allPaused(), { finishing: 0 });
  e.goOn(true); await wait(() => runs.length === 3); assert.equal(e.allPaused(), null); assert.deepEqual([e.task(a).status, e.task(b).status, e.task(c).status], ['running', 'running', 'queued'], 'those who were at work go first'); assert.equal(x.db.get(`SELECT 1 FROM settings WHERE key='easing'`), undefined); e.shutdown();
});
test('a message to an agent can have pictures', async () => {
  const told: string[] = [], x = setup(async (o, _use, stopped) => { if (!o.system.includes('orchestrator of')) await stopped; }, { push: (_o, text) => { told.push(text); return true; } }), game = await x.engine.createGame('Pics'), a = x.add(game.id, 'One'); for (let i = 0; i < 200 && !x.runs.length; i++) await new Promise((r) => setTimeout(r, 20));
  const { name } = x.engine.addPicture(game.id, Buffer.from('ffd8ffe0', 'hex')); x.engine.message(a, 'Like this', 'owner', [name]); assert.match(told.at(-1)!, /^Message from the owner: Like this/); assert.match(told.at(-1)!, /Look with Read before you go on/); assert.match(x.db.get<{ text: string }>(`SELECT text FROM events WHERE task_id=? AND kind='owner' ORDER BY id DESC`, a)!.text, new RegExp(`A picture with it: ${name}$`));
  x.engine.message(a, '', 'owner', [name]); assert.match(told.at(-1)!, /without words/); assert.throws(() => x.engine.message(a, ''), /Write something/); assert.throws(() => x.engine.message(a, 'x', 'owner', ['../maker.db']), /no longer there/); x.engine.stop(a);
});
test('only a Modeler gets the project files of the modeling programs, also when it takes over a started task', async () => {
  const x = setup(async (o, _use, stopped) => { if (!o.system.includes('orchestrator of')) await stopped; }), game = await x.engine.createGame('Thin'), id = game.id, wait = async (f: () => unknown) => { for (let i = 0; i < 300 && !f(); i++) await new Promise((r) => setTimeout(r, 20)); assert.ok(f()); };
  const source = join(game.path, 'Assets', 'Source', 'Car.vforge'); mkdirSync(dirname(source), { recursive: true }); writeFileSync(source, 'car'); await git(game.path, 'add', '-A'); await git(game.path, 'commit', '-m', 'Car'); x.engine.chat(id, 'hi'); const tool = async (n: string, a: any = {}) => String(await x.runs[0].tools.find((t) => t.name === n)!.run(a));
  const a = x.add(id, 'A'), run = () => x.runs.find((r) => r.cwd === x.engine.dir(a)), car = () => existsSync(join(x.engine.dir(a), 'Assets', 'Source', 'Car.vforge')); await wait(run); assert.deepEqual([isThin(x.engine.dir(a)), car()], [true, false]); assert.match(run()!.prompt, /They are not missing/); assert.doesNotMatch(run()!.prompt, /Car\.vforge/); writeFileSync(join(x.engine.dir(a), 'half.txt'), 'half');
  await tool('move_task', { id: a, agent: 'modeler' }); await wait(() => !isThin(x.engine.dir(a)) && car()); assert.ok(existsSync(join(x.engine.dir(a), 'half.txt')));
});

test('a message to an agent whose check is paused does not lose the version it handed in', async () => {
  let slow = true, way = 'submit'; const x = setup(async (o, use, stopped) => {
    if (o.system.includes('You are the Reviewer')) { if (slow) return void await stopped; await use('finish_check', { ok: true, report: 'Checked', fixes: '' }); }
    else if (o.tools.some((t) => t.name === 'submit_for_review')) { if (way === 'nothing') return o.onEvent({ kind: 'text', text: 'It is handed in already' } as any); write(o, `${basename(o.cwd)}.txt`, String(Math.random())); if (way === 'submit') await use('submit_for_review', SUB); } }, { review: true });
  const game = await x.engine.createGame('Kept'), id = game.id; x.engine.chat(id, 'hi'); const tool = async (n: string, a: any = {}) => String(await x.runs[0].tools.find((t) => t.name === n)!.run(a)), t = (n: number) => x.engine.task(n), wait = async (f: () => unknown) => { for (let i = 0; i < 300 && !f(); i++) await new Promise((r) => setTimeout(r, 20)); assert.ok(f()); }, checks = () => x.runs.filter((r) => /You are the Reviewer/.test(r.system)).length;
  const held = async (name: string) => { slow = true; way = 'submit'; const n = checks(), a = x.add(id, name); await wait(() => checks() === n + 1 && t(a).status === 'checking'); await tool('pause_agents', { ids: [a] }); await wait(() => !x.engine.busy() && !(x.engine as any).starting.has(a)); slow = false; return a; };
  // It has nothing to change: the same version is checked.
  const a = await held('A'); await assert.rejects(tool('restart_check', { id: a }), /Resume the task/); way = 'nothing'; assert.match(await tool('message_agent', { id: a, text: 'Keep it small' }), /version 1 gets checked after all/); await x.until(a, 'review'); assert.deepEqual([x.pending(a).version, x.pending(a).report, t(a).error, checks()], [1, 'Checked', null, 2]);
  // Stopped or failed in between, as an older app left it: the check can still start.
  for (const status of ['stopped', 'failed']) { const b = await held(status); x.db.update('tasks', b, { status, line: 'Stopped', error: status === 'failed' ? 'It ended' : null }); const n = checks(); assert.match(await tool('restart_check', { id: b }), /starts again/); await x.until(b, 'review'); assert.deepEqual([x.pending(b).version, t(b).error, checks()], [1, null, n + 1]); }
  // It changed something without handing it in: that is no finished version.
  const c = await held('C'); way = 'half'; await tool('message_agent', { id: c, text: 'Make it blue' }); await x.until(c, 'failed'); await assert.rejects(tool('restart_check', { id: c }), /changed files after version 1/); way = 'submit'; await tool('message_agent', { id: c, text: 'Hand it in' }); await x.until(c, 'review'); assert.equal(x.pending(c).version, 2);
  // With the Reviewer off, it goes to the owner.
  const d = await held('D'); x.engine.setSettings({ review: false }); way = 'nothing'; await tool('message_agent', { id: d, text: 'Hello' }); await x.until(d, 'review'); assert.equal(x.pending(d).version, 1);
});

test('settings from before thinking time was added keep the owner\'s choices and give the Modeler the stronger model', async () => {
  const x = setup(async () => {}), db = (x.engine as any).d.db, old = { maxAgents: 4, setupDone: true, ai: { orchestrator: { provider: 'claude', model: 'haiku' }, scripter: { provider: 'codex', model: 'gpt-x' }, modeler: { provider: 'claude', model: 'sonnet' } } };
  db.run(`INSERT INTO settings(key, value) VALUES('app', ?)`, JSON.stringify(old)); const s = openSettings(db, x.cfg).get();
  assert.deepEqual(s.ai, { orchestrator: { provider: 'claude', model: 'claude-haiku-5-5', effort: '' }, scripter: { provider: 'codex', model: 'gpt-x', effort: '' }, modeler: { provider: 'claude', model: 'claude-opus-5-6', effort: 'xhigh' }, reviewer: { provider: 'claude', model: 'claude-opus-5-6', effort: 'high' } });
  assert.equal(s.maxAgents, 4); assert.equal(s.setupDone, true); assert.throws(() => x.engine.setSettings({ ai: { modeler: { provider: 'claude', model: 'claude-opus-5-6', effort: 'huge' } } as any }), /thinking time/);
});

test('an agent cannot reach outside its folder, use other tools, or touch another Vertex Forge tab', () => {
  const root = mkdtempSync(join(tmpdir(), 'rgm-gate-')), out = mkdtempSync(join(tmpdir(), 'rgm-out-')); cleanup.push(() => { rmSync(root, { recursive: true, force: true }); rmSync(out, { recursive: true, force: true }); });
  symlinkSync(out, join(root, 'link'), 'junction');
  const gate = makeGate(root, { write: true, vfTab: 'mine' }), ok = (t: string, i: any) => gate(t, i).allow;
  assert.ok(ok('Write', { file_path: 'src/new/a.luau' })); assert.ok(ok('Read', { file_path: join(root, 'x') })); assert.ok(ok('Grep', { pattern: '../x' }));
  for (const p of ['../x', 'C:/Windows/win.ini', 'link/x', '.git/config', '.GIT/hooks/x', 'a.txt:stream', '\\\\server\\share\\x', `${root}-other/x`]) assert.equal(ok('Write', { file_path: p }), false, p);
  assert.equal(ok('Glob', { pattern: '../**' }), false); assert.equal(ok('Glob', { pattern: 'C:/**' }), false);
  for (const t of ['Bash', 'WebFetch', 'mcp__Roblox_Studio__execute_luau', 'mcp__vertex-forge__execute_js', 'mcp__vertex-forge__run_command', 'mcp__vertex-forge__instance_close']) assert.equal(ok(t, {}), false, t);
  const v = gate('mcp__vertex-forge__export', { path: 'Assets/a.glb', instance_id: 'theirs' }); assert.ok(v.allow && v.input!.instance_id === 'mine' && v.input!.path === join(root, 'Assets', 'a.glb'));
  assert.equal(ok('mcp__vertex-forge__export', { path: 'D:/Roblox Games/x.glb' }), false); assert.equal(ok('mcp__vertex-forge__save_project', {}), false);
  assert.equal(makeGate(root, { write: false })('Write', { file_path: 'a' }).allow, false); assert.equal(makeGate(root, { write: true })('mcp__vertex-forge__export', { path: 'a' }).allow, false);
  assert.equal(inside(root, 'a/b')!, join(root, 'a', 'b'));
  // What Claude Code saves because it is too long for the conversation, and tells the agent to read. Never another agent's, and not the log itself.
  const was = process.env.CLAUDE_CONFIG_DIR; process.env.CLAUDE_CONFIG_DIR = out; try {
    const folder = (r: string) => join(out, 'projects', r.replace(/[^a-zA-Z0-9]/g, '-')), mine = folder(root), theirs = folder(`${root}-other`); for (const f of [mine, theirs]) { mkdirSync(join(f, 'abc', 'tool-results'), { recursive: true }); writeFileSync(join(f, 'abc', 'tool-results', 'a.txt'), 'x'); writeFileSync(join(f, 'abc.jsonl'), 'x'); }
    const g = makeGate(root, { write: true }), long = join(mine, 'abc', 'tool-results', 'a.txt'); assert.ok(g('Read', { file_path: long }).allow); assert.ok(g('Grep', { pattern: 'x', path: long }).allow); assert.equal(g('Write', { file_path: long }).allow, false); assert.equal(g('Edit', { file_path: long }).allow, false);
    for (const p of [join(theirs, 'abc', 'tool-results', 'a.txt'), join(mine, 'abc.jsonl'), mine, join(mine, 'abc'), join(mine, 'abc', 'tool-results', '..', '..', 'abc.jsonl')]) assert.equal(g('Read', { file_path: p }).allow, false, p);
    const say = (t: string, i: any) => { const v = g(t, i); return v.allow ? '' : v.reason; }; assert.match(say('Glob', { pattern: '*', path: out }), /Leave path out/); assert.match(say('Read', { file_path: join(mine, 'abc.jsonl') }), /Logs of conversations/); assert.match(say('Read', { file_path: '.git' }), /\.git folder/);
  } finally { if (was === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = was; }
});
});
