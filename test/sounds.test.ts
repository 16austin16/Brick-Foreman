// Sounds from code: written as layers, made and measured by the app, picked by ear in Review, and put on Roblox only by the owner.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { loadConfig } from '../server/config.ts';
import { openDb } from '../server/db.ts';
import { Engine } from '../server/engine.ts';
import { phoneApp } from '../server/phoneapp.ts';
import { runLuau } from '../server/luau.ts';
import { readPlace } from '../server/place.ts';
import { ORCHESTRATOR, WORKER } from '../server/prompts.ts';
import { roblox } from '../server/roblox.ts';
import { findRojo } from '../server/rojo.ts';
import type { Runner, RunResult } from '../server/runner.ts';
import { HOW, keyOf, make, readSound, recipe, SOUND_IDS, soundIds, sounds, SOUNDS, withSounds } from '../server/sounds.ts';
import { measure, RATE, render, unwav, wav } from '../server/synth.ts';

const root = mkdtempSync(join(tmpdir(), 'rgm-sound-')); after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
const tone = (more = {}) => ({ pitch: 440, length: 0.5, ...more }), one = (layers: any[], more = {}) => readSound('f', { about: 'x', versions: [{ about: 'v', layers }], ...more }), made = (layers: any[], more = {}) => render(recipe(one(layers, more), 1));

test('mistakes in a sound are named', () => {
  const bad = (v: any, why: RegExp) => assert.throws(() => readSound('f', v), why), l = (layer: any, more = {}) => ({ about: 'x', versions: [{ about: 'v', layers: [layer] }], ...more }), loop = { loop: true, seconds: 1 };
  bad({ versions: [] }, /"about" is one plain sentence/); bad({ about: 'x', versions: [] }, /list of 1 to 4/); bad(l(tone(), { speed: 1 }), /does not know "speed"/); bad(l(tone({ tune: 1 })), /version 1, layer 1 does not know "tune"/); bad(l(tone({ wave: 'horn' })), /"wave" is one of/); bad(l({ pitch: 440 }), /"length" in seconds/);
  bad(l(tone({ wave: 'noise' })), /noise has no pitch/); bad(l(tone({ rpm: 900 })), /only for the wave "engine"/); bad(l(tone({ length: 40 })), /0\.002 to 30/); bad(l(tone({ pitch: [[0, 1000], [0, 500]] })), /point 2 comes at or before/); bad(l(tone({ every: { seconds: 10, times: 20 } })), /ends after 30 seconds/); bad(l(tone({ filter: { kind: 'notch', pitch: 5 } })), /low, high or band/);
  bad(l(tone(), { seconds: 2 }), /only for loops/); bad(l({ pitch: 440 }, { loop: true }), /how long a loop is/); bad(l({ pitch: [[0, 400], [1, 800]] }, loop), /has to end where it starts/); bad(l({ pitch: 440, decay: 1 }, loop), /need a "length"/); bad(l(tone({ length: 3 }), loop), /longer than the loop/);
  assert.throws(() => made([tone({ volume: 0 })]), /silent/);
});
test('the numbers say what is in a sound', () => {
  const x = made([tone()]), h = measure(x, false); assert.ok(Math.abs(h.pitch - 440) < 4, `${h.pitch}`); assert.ok(Math.abs(h.seconds - 0.5) < 0.02); assert.ok(Math.abs(Math.max(...x) - 0.9) < 0.01); assert.deepEqual(h.starts, [0]); assert.equal(h.bars.length, 72);
  assert.deepEqual(made([tone({ wave: 'noise', pitch: undefined })]), made([tone({ wave: 'noise', pitch: undefined })]), 'the same file always sounds the same');
  const beeps = measure(made([tone({ length: 0.05, every: { seconds: 0.2, times: 3 } })]), false); assert.deepEqual(beeps.starts.map((t) => Math.round(t * 10)), [0, 2, 4]);
  const low = measure(made([{ wave: 'noise', length: 1, filter: { kind: 'low', pitch: 300 } }]), false), high = measure(made([{ wave: 'noise', length: 1, filter: { kind: 'high', pitch: 6000 } }]), false); assert.ok(low.bright < 1500 && high.bright > 8000 && high.high > 0.9, `${low.bright} ${high.bright}`);
  const back = unwav(wav(x)); assert.equal(back.length, x.length); assert.ok(back.every((v, i) => Math.abs(v - x[i]) < 1e-4)); assert.equal(wav(x).readUInt32LE(24), RATE);
});
test('a loop has no seam and stays equally loud', () => {
  for (const [name, layer] of Object.entries({ hum: { pitch: 121.3, harmonics: [1, 0.5], vibrato: { rate: 5.3, depth: 0.4 } }, bell: { pitch: 300, fm: { ratio: 1.41, depth: 2 } }, saw: { wave: 'saw', pitch: 333.3, filter: { kind: 'low', pitch: 1500 } }, siren: { pitch: [[0, 600], [0.8, 1100], [1.7, 600]] }, engine: { wave: 'engine', rpm: 830, cylinders: 8, uneven: 0.4, filter: { kind: 'low', pitch: 900 } }, wind: { wave: 'pink', filter: { kind: 'band', pitch: 500, q: 1 } } })) {
    const x = made([layer], { loop: true, seconds: 1.7 }), n = x.length; assert.equal(n, Math.round(1.7 * RATE)); let bend = 0; for (let i = 2; i < n; i++) bend = Math.max(bend, Math.abs(x[i] - 2 * x[i - 1] + x[i - 2])); assert.ok(Math.abs(x[1] - 2 * x[0] + x[n - 1]) <= bend * 1.05 && Math.abs(x[0] - 2 * x[n - 1] + x[n - 2]) <= bend * 1.05, `${name} clicks where it starts again`);
    const part = (a: number) => Math.sqrt(x.slice(a, a + n / 4).reduce((s, v) => s + v * v, 0)), l = [0, n / 4, n / 2, n * 3 / 4].map(part); assert.ok(Math.max(...l) / Math.min(...l) < (name === 'wind' ? 1.5 : 1.25), `${name}: ${l}`);
  }
  const over = made([tone({ at: 0.9, length: 0.4 })], { loop: true, seconds: 1 }); assert.ok(Math.abs(over[4000]) + Math.abs(over[4020]) + Math.abs(over[4040]) > 0.1, 'what runs over the end goes on at the beginning');
});
test('nobody is told to stop at a number of steps', () => {
  assert.match(WORKER.scripter, /Do not count steps/); assert.match(ORCHESTRATOR('G', { maxAgents: 1, store: true, settled: [], crew: [], runsOn: { scripter: 'x', modeler: 'x' }, styles: [], models: [] } as any), /starts the next run by itself/);
});
test('from an agent to the owner to Roblox, and from there into the game', async () => {
  const file1 = 'return { about = "A chime.", versions = { { about = "soft", layers = { { pitch = 800, length = 0.3, decay = 0.3 } } }, { about = "bright", layers = { { pitch = 1600, length = 0.3, decay = 0.3 } } } } }\n', hum = 'return { about = "A fan.", loop = true, seconds = 0.5, versions = { { about = "low", layers = { { pitch = 90 } } } } }\n';
  const cfg = loadConfig({ dataDir: join(root, 'data'), libraryDir: join(root, 'library'), gamesDir: join(root, 'games'), review: false }), db = openDb(join(cfg.dataDir, 't.db')); let said: any[] = [], how = '', system = '', wrong = '', refused = '';
  const runner: Runner = (o) => { const tool = (n: string) => o.tools.find((t) => t.name === n), work = async () => {
    if (!tool('submit_for_review')) return; system = o.system; const put = (n: string, s: string) => { mkdirSync(join(o.cwd, SOUNDS), { recursive: true }); writeFileSync(join(o.cwd, SOUNDS, n), s); }, hand = () => tool('submit_for_review')!.run({ summary: 's', how_to_check: 'h', method: '', no_pictures: 'x' }), fails = async (f: () => any) => { try { await f(); } catch (e: any) { return e.message as string; } return 'worked'; };
    assert.match(await tool('how_to_measure')!.run({}) as string, /LogEconomyEvent/);
    how = await tool('make_sound')!.run({ name: '' }) as string; put('Chime.luau', file1); put('Fan.luau', hum.replace('loop = true', 'loop = 1 == 1')); wrong = await fails(() => tool('make_sound')!.run({ name: 'Fan' })); put('Fan.luau', hum); said = await tool('make_sound')!.run({ name: 'Chime.luau' }) as any[];
    put('ids.json', '{}'); refused = await fails(hand); rmSync(join(o.cwd, SOUND_IDS)); await hand(); };
    return { push: () => false, stop: () => {}, done: work().then((): RunResult => ({ ok: true, stopped: false, undelivered: [] }), (e): RunResult => ({ ok: false, stopped: false, error: e.stack, undelivered: [] })) }; };
  const engine = new Engine({ cfg, db, runner, rojo: findRojo(), trends: {} as any, vf: {} as any }), game = await engine.createGame('Snd'), id = db.run('INSERT INTO tasks(game_id,title,role,brief,depends_on,created,updated) VALUES(?,?,?,?,?,1,1)', game.id, 'Chime', 'scripter', 'x', '[]');
  engine.tick(); for (let i = 0; i < 900 && !['review', 'failed'].includes(engine.task(id).status); i++) await new Promise((r) => setTimeout(r, 20)); assert.equal(engine.task(id).status, 'review', engine.task(id).error ?? '');
  assert.equal(how, HOW); assert.match(system, /Call make_sound without a name first/); assert.match(wrong, /write "loop = true" just like that/); assert.match(refused, /belongs to the app/); assert.match(said[0].text, /1\. soft: 0\.3 s.*strongest pitch (799|80\d) Hz.*\n2\. bright: .*1\.6 kHz/); assert.equal(Buffer.from(said[1].data, 'base64').subarray(1, 4).toString(), 'PNG');
  const rev = db.get<{ id: number; checks: string }>('SELECT id, checks FROM reviews')!; assert.ok(JSON.parse(rev.checks).some((c: string) => /^Sound Chime: A chime\. 2 versions, made from code\. No agent can hear it\. After approving/.test(c)), rev.checks); assert.equal((engine.state(game.id) as any).reviews[0].sounds, 'yes', 'the page is not sent every recipe');
  const heard = await engine.reviewSounds(rev.id); assert.deepEqual(heard.map((s) => [s.name, s.loop, s.picked, s.takes.map((t) => t.about)]), [['Chime', false, null, ['soft', 'bright']], ['Fan', true, null, ['low']]]); assert.ok(existsSync(join(cfg.dataDir, 'sounds', `${heard[0].takes[1].key}.wav`)));
  // The same from the phone: what changed, every version as a file, and the pick. Only a linked phone gets here.
  const phone = phoneApp({ db, engine, dataDir: cfg.dataDir }), chime = `${SOUNDS}/Chime.luau`, seen: any = await phone('review', { review: rev.id }), file = async (path: string) => { const l: Uint8Array[] = []; for await (const c of await phone('file', { path }) as AsyncIterable<Uint8Array>) l.push(c); return Buffer.concat(l); };
  assert.deepEqual([seen.sounds, seen.models, seen.files.find((f: any) => f.path === chime)], [true, [], { status: 'A', path: chime, code: true }]); assert.equal(await engine.reviewSize(rev.id, chime), Buffer.byteLength(file1)); assert.match((await phone('code', { review: rev.id, path: chime }) as any).text, /^@@[^]*\+return \{ about = "A chime\."/); await assert.rejects(phone('code', { review: rev.id, path: '../../t.db' }) as Promise<any>, /on your PC/);
  assert.deepEqual(await phone('sounds', { review: rev.id }), heard); assert.equal((await file(`/sounds/${heard[0].takes[1].key}.wav`)).subarray(0, 4).toString(), 'RIFF'); for (const bad of ['/sounds/../t.db', '/sounds/0123456789abcdef.wav', `/sounds/${heard[0].takes[1].key}.wav/..`, `/review/${rev.id}/${chime}`]) await assert.rejects(file(bad), (e: any) => !!e.message, bad);
  await phone('decide', { review: rev.id, action: 'approve', note: '', sounds: { Chime: 2, Fan: 9, Odd: 'x' } }); assert.deepEqual(soundIds(game.path), { Chime: { version: 2 }, Fan: { version: 1 } }); assert.deepEqual((await engine.reviewSounds(rev.id)).map((s) => s.picked), [2, 1]);
  const list = await engine.soundList(game.id); assert.deepEqual(list.map((s) => [s.name, s.state, s.asset, s.key]), [['Chime', 'new', null, heard[0].takes[1].key], ['Fan', 'new', null, heard[1].takes[0].key]]);
  // Silent in the game until it is on Roblox, but there, so that scripts find it.
  const rojo = findRojo()!, inGame = () => { const out = join(root, 'p.rbxlx'); writeFileSync(join(root, 'x.project.json'), JSON.stringify({ name: 'x', tree: { $className: 'DataModel', ...withSounds({ tree: {} }, game.path).tree } })); execFileSync(rojo, ['build', join(root, 'x.project.json'), '-o', out]); return readPlace(readFileSync(out, 'utf8')).items[0].k[0].k.map((k) => [k.n, k.c, k.p?.Looped?.[1], k.p?.SoundId?.[1]]); };
  assert.deepEqual(inGame().map((x) => x.slice(0, 2)), [['Chime', 'Sound'], ['Fan', 'Sound']]); assert.ok(!inGame()[0][3]);
  // To a stand-in for Roblox.
  const sent: any[] = []; let start = '', full = false; const ask = (async (url: string, o: any = {}) => { const say = (v: any, status = 200) => new Response(JSON.stringify(v), { status }); if (/introspect/.test(url)) return say({ name: 'K', authorizedUserId: '7', enabled: true, scopes: [{ name: 'asset', operations: ['read', 'write'] }] }); if (/cloud\/v2\/universes\/100$/.test(url)) return say({ group: 'groups/31' }); if (/places\/200\/universe/.test(url)) return say({ universeId: 100 });
    if (/assets\/v1\/assets$/.test(url)) { if (full && sent.length) return say({ message: 'Monthly quota reached' }, 429); const f = o.body.get('fileContent'); start = Buffer.from(await f.arrayBuffer()).subarray(0, 4).toString(); sent.push({ ...JSON.parse(o.body.get('request')), type: f.type }); return say({ path: 'operations/x', done: true, response: { assetId: 77700 + sent.length } }); } return new Response('{}', { status: 404 }); }) as typeof fetch;
  const r = roblox({ db, dataDir: join(root, 'rb'), build: async () => '', changed: () => {}, ask, wait: 1, sounds: { list: (g) => engine.soundList(g), file: (g, n) => engine.soundFile(g, n), sent: (g, n, a, k) => engine.soundSent(g, n, a, k) } }), rest = async () => { for (let i = 0; i < 500; i++) { const p = await r.page(game.id); if (!p.busy) return p; await new Promise((ok) => setTimeout(ok, 10)); } throw new Error('never finished'); };
  assert.throws(() => r.sound(game.id, ['Chime']), /API key first/); await r.use('made-up-roblox-key-1234567890'); assert.throws(() => r.sound(game.id, ['Chime']), /game on Roblox first/); await r.link(game.id, 'https://www.roblox.com/games/200/X');
  full = true; r.sound(game.id, ['Chime', 'Fan']); let p = await rest(); assert.match(p.problem, /sound Fan on Roblox/); assert.deepEqual(p.sounds.map((s) => s.state), ['on', 'new'], 'what arrived is written down'); assert.deepEqual(sent, [{ assetType: 'Audio', displayName: 'Chime', description: 'A chime.', creationContext: { creator: { groupId: '31' } }, type: 'audio/wav' }]); assert.equal(start, 'RIFF');
  full = false; r.sound(game.id, ['Fan']); p = await rest(); assert.equal(p.problem, ''); assert.deepEqual(p.sounds.map((s) => [s.state, s.asset]), [['on', '77701'], ['on', '77702']]); assert.equal(execFileSync('git', ['status', '--porcelain'], { cwd: game.path, encoding: 'utf8' }).trim(), '', 'the IDs are part of the game now');
  assert.deepEqual(inGame().map((x) => String(x[3])), ['rbxassetid://77701', 'rbxassetid://77702']); assert.ok([true, 'true'].includes(inGame()[1][2] as any), `${inGame()[1]}`);
  writeFileSync(join(game.path, SOUNDS, 'Chime.luau'), file1.replace('1600', '1700')); assert.equal((await engine.soundList(game.id))[0].state, 'changed'); writeFileSync(join(game.path, SOUNDS, 'Chime.luau'), file1.replace('"bright"', '"clear"')); assert.equal((await engine.soundList(game.id))[0].state, 'on', 'another description is no other sound');
  db.close();
});
test('the example in the guide works, and its files are only made once', async () => {
  const text = HOW.slice(HOW.indexOf('{ about'), HOW.indexOf('\nGive 2 to 4')).replace(', { about = "brighter, like a real bell", layers = { ... } }', ''), dir = join(root, 'guide'); mkdirSync(join(dir, SOUNDS), { recursive: true }); writeFileSync(join(dir, SOUNDS, 'DoorChime.luau'), `return ${text}`); assert.ok((await runLuau(`return ${text}`, [])).ok);
  const [s] = await sounds(dir), r = recipe(s, 1), a = await make(join(root, 'out'), r), b = await make(join(root, 'out'), r); assert.deepEqual(a, b); assert.equal(a.key, keyOf(r)); assert.ok(a.seconds > 1 && a.starts.length >= 1);
});
