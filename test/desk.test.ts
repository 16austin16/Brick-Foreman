// Studio is shared: one agent at a time, in a window of its own, never one of the owner's.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { loadConfig } from '../server/config.ts';
import { openDb } from '../server/db.ts';
import { studioDesk, type DeskDeps } from '../server/desk.ts';
import { Engine } from '../server/engine.ts';
import { findRojo } from '../server/rojo.ts';
import type { RunOptions, Runner, RunResult } from '../server/runner.ts';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms)), cleanup: (() => void)[] = []; after(() => cleanup.forEach((f) => f()));
/** Studio as the desk sees it. The owner's own places are open all along. */
function fake(o: Partial<DeskDeps> & { deaf?: boolean } = {}) {
  const open = new Map<string, string>(), calls: { name: string; args: any }[] = [], log: string[] = []; let most = 0, n = 0;
  const desk = studioDesk({ found: () => true, changed: () => {}, ...o,
    start: (file) => { const id = `w${++n}`; assert.ok(existsSync(file)); open.set(id, file); most = Math.max(most, open.size); log.push(`open ${id}`); return { alive: () => open.has(id), close: async (force) => { await wait(15); if (open.delete(id)) log.push(`${force ? 'force' : 'close'} ${id}`); } }; },
    connect: async () => ({ close: () => {}, call: async (name, args: any) => { calls.push({ name, args });
      if (name === 'list_roblox_studios') return [{ type: 'text', text: JSON.stringify({ studios: [{ id: 'owner', name: 'My Game', placeId: 5 }, { id: 'owner2', name: null, file: 'agent-test-1.rbxl.rbxl' }, ...(o.deaf ? [] : [...open].map(([id, f]) => ({ id, name: null, file: basename(f) })))] }) }];
      if (name === 'screen_capture') return [{ type: 'image', data: 'aGk=', mime: 'image/jpeg' }]; if (name === 'get_console_output') return [{ type: 'text', text: 'a\na\na\nb' }]; return [{ type: 'text', text: 'ok' }]; } }) });
  cleanup.push(() => void desk.shutdown()); return { desk, open, calls, log, most: () => most, gone: (id: string) => open.delete(id) };
}
const dir = mkdtempSync(join(tmpdir(), 'desk-')); cleanup.push(() => rmSync(dir, { recursive: true, force: true })); let made = 0;
const seat = (task: number) => ({ task, title: `Task ${task}`, who: 'Scripter', game: 1, gameName: 'G' }), build = async () => { const f = join(dir, `agent-test-${++made}.rbxl`); writeFileSync(f, 'x'); return f; };

describe('studio desk', { concurrency: true }, () => {
test('one at a time, in order, and each call goes only to the agent\'s own window', async () => {
  const x = fake(), order: number[] = []; await assert.rejects(x.desk.call(1, 'start_stop_play', {}), /open_studio first/);
  await x.desk.open(seat(1), build); const two = x.desk.open(seat(2), build).then(() => order.push(2)), three = x.desk.open(seat(3), build).then(() => order.push(3));
  assert.equal(x.desk.state().using!.task, 1); assert.deepEqual(x.desk.state().waiting.map((w) => w.task), [2, 3]); await assert.rejects(x.desk.call(2, 'execute_luau', {}), /open_studio first/);
  await x.desk.call(1, 'execute_luau', { studio_id: 'owner', code: 'x' }); await x.desk.open(seat(1), build); assert.deepEqual(x.log, ['open w1', 'close w1', 'open w2'], 'opened again with the newest files'); assert.deepEqual(order, []);
  await x.desk.leave(1); await two; assert.equal(x.desk.state().using!.task, 2); await x.desk.leave(2); await three; await x.desk.leave(3);
  assert.deepEqual(order, [2, 3]); assert.equal(x.most(), 1); assert.equal(x.open.size, 0); assert.equal(x.desk.state().using, null);
  assert.ok(x.calls.filter((c) => c.name !== 'list_roblox_studios').every((c) => /^w\d$/.test(c.args.studio_id)), 'never the owner\'s windows'); assert.ok(x.calls.some((c) => c.name === 'save_place'));
});
test('nobody can keep it: stopped, idle, too long, window closed, or taken back', async () => {
  const x = fake({ idleMs: 200, turnMs: 100_000 }); await x.desk.open(seat(1), build); const two = x.desk.open(seat(2), build), stopped = assert.rejects(x.desk.open(seat(3), build), /Stopped/); await x.desk.leave(3); await stopped;
  await two; await assert.rejects(x.desk.call(1, 'x', {}), /did not use Studio for a while/); x.desk.free(); await assert.rejects(x.desk.call(2, 'x', {}), /owner took Studio back/); await assert.rejects(x.desk.open(seat(2), build), /owner took Studio back/); x.desk.fresh(2);
  await x.desk.open(seat(2), build); x.gone([...x.open.keys()][0]); await assert.rejects(x.desk.call(2, 'x', {}), /window was closed/); await x.desk.open(seat(4), build); await x.desk.leave(4);
  const y = fake({ idleMs: 400, turnMs: 100 }); await y.desk.open(seat(1), build); const next = y.desk.open(seat(2), build); for (const t0 = Date.now(); Date.now() - t0 < 5000 && y.desk.state().using!.task === 1;) { await y.desk.call(1, 'x', {}).catch(() => {}); await wait(20); } await next; await assert.rejects(y.desk.call(1, 'x', {}), /Another agent was waiting/);
});
test('a Studio that does not answer is closed again, explained, and does not block the next agent', async () => {
  const x = fake({ deaf: true, openMs: 100 }); const one = assert.rejects(x.desk.open(seat(1), build), /Enable Studio as MCP server/), two = assert.rejects(x.desk.open(seat(2), async () => { throw new Error('does not build'); }), /does not build/); await one; await two; assert.equal(x.open.size, 0); assert.equal(x.desk.state().using, null);
});
test('agents that write code get Studio, wait for each other, and always give it back', async () => {
  const root = mkdtempSync(join(tmpdir(), 'rgm-')), cfg = loadConfig({ dataDir: join(root, 'data'), libraryDir: join(root, 'library'), gamesDir: join(root, 'games'), maxAgents: 2, review: true }), db = openDb(join(cfg.dataDir, 't.db')), x = fake(), seen: RunOptions[] = [];
  const runner: Runner = (o) => {
    seen.push(o); let stop = () => {}; const stopped = new Promise<void>((r) => { stop = r; }), use = async (n: string, a: any = {}) => { const t = o.tools.find((t) => t.name === n); if (!t) throw new Error(`no tool ${n}`); return await t.run(a); };
    const id = Number(/Task (\d+)/.exec(o.prompt)?.[1]);
    const work = async () => {
      if (o.tools.some((t) => t.name === 'finish_check')) { await assert.rejects(use('open_studio'), /no tool/); await use('finish_check', { ok: true, report: 'Read it', fixes: '' }); return; }
      if (!o.tools.some((t) => t.name === 'submit_for_review')) return;
      mkdirSync(join(o.cwd, 'src/server'), { recursive: true }); writeFileSync(join(o.cwd, `src/server/A${id}.server.luau`), 'print(1)\n'); await use('open_studio'); if (/One/.test(o.prompt)) for (let i = 0; i < 300 && !x.desk.state().waiting.length; i++) await wait(10); await use('studio_play', { on: true });
      assert.deepEqual(await use('studio_output'), [{ type: 'text', text: 'a (3 times)\nb' }]); assert.equal(((await use('studio_look', { side: 'Client' })) as any)[0].type, 'image'); await assert.rejects(async () => use('studio_walk', {}), /Say where/);
      if (/Forgets/.test(o.prompt)) return void await wait(50); await use('submit_for_review', { summary: 's', how_to_check: 'h', method: '' }); assert.notEqual(x.desk.state().using?.task, id, 'handing in gives Studio back');
    };
    return { push: () => false, stop, done: Promise.race([work(), stopped]).then((): RunResult => ({ ok: true, stopped: false, undelivered: [] }), (e): RunResult => ({ ok: false, stopped: false, error: e.message, undelivered: [] })) };
  };
  const engine = new Engine({ cfg, db, runner, desk: x.desk, rojo: findRojo(), trends: {} as any, vf: {} as any }); cleanup.push(() => { db.close(); rmSync(root, { recursive: true, force: true, maxRetries: 5 }); });
  const game = await engine.createGame('Desk'), add = (title: string) => { const id = db.run('INSERT INTO tasks(game_id,title,role,brief,depends_on,created,updated) VALUES(?,?,?,?,?,1,1)', game.id, title, 'scripter', title, '[]'); engine.tick(); return id; };
  const ends = async (id: number, status: string) => { for (let i = 0; i < 600 && (engine.task(id).status !== status || engine.state(game.id).tasks.find((t) => t.id === id)!.busy); i++) await wait(20); assert.equal(engine.task(id).status, status, engine.task(id).error ?? ''); };
  const ids = ['One', 'Two', 'Forgets'].map(add); await ends(ids[0], 'review'); await ends(ids[1], 'review'); await ends(ids[2], 'failed'); assert.equal(x.most(), 1); assert.equal(x.open.size, 0); assert.deepEqual(engine.state(game.id).studio, { using: null, waiting: [] });
  assert.ok(db.all<{ text: string }>(`SELECT text FROM events WHERE text LIKE 'Waiting for Studio.%'`).length > 0); const reviewer = seen.find((o) => o.tools.some((t) => t.name === 'finish_check'))!; assert.ok(!/open_studio/.test(reviewer.system) && /only for bugs and syntax/.test(reviewer.system)); assert.deepEqual(reviewer.tools.map((t) => t.name), ['finish_check']);
  engine.setSettings({ studio: false }); seen.length = 0; const off = add('Off'); await ends(off, 'failed'); assert.match(engine.task(off).error!, /no tool open_studio/); assert.match(seen[0].system, /You cannot run the game/); assert.ok(!seen[0].system.includes('open_studio'));
});
});
