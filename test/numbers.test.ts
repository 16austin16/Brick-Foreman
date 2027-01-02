// The numbers of a published game, against a stand-in that answers as Roblox's documentation says. Nothing reaches the real one.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { openDb } from '../server/db.ts';
import { DAYS, HALF, inWords, readNumbers, startOf } from '../server/numbers.ts';
import { roblox } from '../server/roblox.ts';

const NOW = Date.UTC(2026, 11, 29, 14), DAY = 86_400_000, first = Math.floor(NOW / DAY) - DAYS, iso = (i: number) => new Date((first + i) * DAY).toISOString();
const days = (f: (i: number) => number | null) => Array.from({ length: DAYS }, (_, i) => f(i)).flatMap((value, i) => value === null ? [] : [{ time: iso(i), value }]), one = (value: number) => [{ time: iso(HALF), value }], by = (dimension: string, l: [string, number, string?][]) => l.map(([value, n, displayValue]) => ({ breakdowns: [{ dimension, value, ...(displayValue && { displayValue }) }], dataPoints: one(n) }));
/** percent: shares run to 100 instead of 1. */
function game(o: { percent?: boolean; players?: number; bad?: string[]; quiet?: boolean; funnel?: { value: string; displayValue?: string } } = {}) {
  const u = o.percent ? 100 : 1, many = o.players ?? 100, asked: any[] = [], answers: Record<string, any> = {
    DailyActiveUsers: [{ breakdowns: [], dataPoints: days((i) => i < HALF ? many * 2 : i === DAYS - 1 ? 0 : many) }], ForwardD1Retention: [{ breakdowns: [], dataPoints: days(() => 0.05 * u) }], ForwardD7Retention: [{ breakdowns: [], dataPoints: days((i) => i > DAYS - 6 ? 0 : 0.03 * u) }], AverageSessionLengthMinutes: [{ breakdowns: [], dataPoints: days(() => 12.5) }],
    DailyRevenue: [{ breakdowns: [], dataPoints: days(() => 640) }], PayingUsers: [{ breakdowns: [], dataPoints: days(() => many * 0.02) }], PayingUsersCVR: [{ breakdowns: [], dataPoints: days((i) => (i < HALF ? 0.01 : 0.02) * u) }], TotalSessionsEndedInBucket: by('SessionTimeBucket', [['10-30', 100], ['0-1', 300], ['1-5', 250], ['30+', 350]]),
    UniqueUsersWithImpressions: [{ breakdowns: [], dataPoints: one(50_000) }], UniqueUsersWithPlaySessions: [{ breakdowns: [], dataPoints: one(2_000) }], Visits: [{ breakdowns: [], dataPoints: one(4_000) }], ClientCrashCount: [{ breakdowns: [], dataPoints: days((i) => i > HALF ? 5 : null) }], ItemMonetizationRevenue: by('ProductKey', [['DeveloperProduct:55555', 900], ['GamePass:44444', 1500, 'Raw']]),
    FunnelUserTotalCount: by('FunnelStep', [['10', 90, 'First sale'], ['1', 1000, 'Joined'], ['2', 400, 'Got a car']]),
    EconomyTransactionAmount: ([['Source', 'Gameplay', 9000], ['Source', 'IAP', 500], ['Sink', 'Shop', -7000]] as const).map(([a, b, v]) => ({ breakdowns: [{ dimension: 'FlowType', value: a }, { dimension: 'TransactionType', value: b }], dataPoints: one(v) })), EconomyAverageWalletBalance: [{ breakdowns: [], dataPoints: one(1200) }], CustomEventCount: [{ breakdowns: [], dataPoints: one(310) }], CustomEventCountUser: [{ breakdowns: [], dataPoints: one(75) }] };
  const ask = async (path: string, body?: any) => {
    asked.push([path, body]); if (!body) return { done: true, response: { values: answers.ForwardD1Retention } }; const m = body.metric; if (/dimension-values$/.test(path)) { const d = body.dimensions[0]; return { done: true, response: { values: o.quiet && d !== 'FunnelName' ? [] : [{ dimension: d, values: [d === 'FunnelName' && o.funnel ? o.funnel : { value: ({ FunnelName: 'Onboarding', CurrencyType: 'Cash', CustomEventName: 'CarRepaired' } as any)[d] }] }] } }; }
    if (o.bad?.includes(m)) return { done: true, error: { code: 2001, message: 'no' } }; if (m === 'ForwardD1Retention') return { done: false, path: 'v1/universes/100/operations/metrics/abc' };
    return { done: true, response: { values: body.breakdown?.[0] === 'IsNewUser' ? [{ breakdowns: [{ dimension: 'IsNewUser', value: 'False' }], dataPoints: days(() => 1) }, { breakdowns: [{ dimension: 'IsNewUser', value: 'True' }], dataPoints: days(() => many * 0.4) }] : answers[m] } };
  };
  return { ask, asked, read: () => readNumbers({ ask, universe: 100, names: new Map([['55555', '100 coins'], ['44444', 'VIP']]), now: NOW, wait: 1 }) };
}
test('days become averages, and shares mean the same whether Roblox counts to 1 or to 100', async () => {
  for (const percent of [false, true]) {
    const g = game({ percent }), n = await g.read(), l = Object.fromEntries(n.lines.map((x) => [x.id, x])); assert.deepEqual(n.missing, []);
    assert.deepEqual([l.players.now, l.players.before, l.players.days.at(-1)], [100, 200, null], 'a last day that is not counted yet is left out'); const near = (a: number | null, b: number) => assert.ok(Math.abs(a! - b) < 1e-9, `${a} is not ${b}`); near(l.d1.now, 0.05); near(l.d7.now, 0.03); near(l.buyers.now, 0.02); near(l.buyers.before, 0.01); assert.equal(l.d7.days.at(-7), null, 'nobody can be back after a week yet');
    assert.deepEqual(n.leaving.map((x) => [x.label, x.minute, x.share]), [['0-1', 0, 0.3], ['1-5', 1, 0.25], ['10-30', 10, 0.1], ['30+', 30, 0.35]]); assert.deepEqual(n.funnels, [{ name: 'Onboarding', steps: [{ label: 'Joined', players: 1000 }, { label: 'Got a car', players: 400 }, { label: 'First sale', players: 90 }] }]);
    assert.deepEqual(n.sells, [{ name: 'VIP', robux: 1500 }, { name: '100 coins', robux: 900 }]); assert.deepEqual([n.page, n.crashes!.visits, n.newPlayers], [{ seen: 50_000, played: 2_000 }, 4_000, 1_120]);
    assert.deepEqual(n.fix.map((f) => f.id), ['crashes', 'start', 'step', 'd1', 'fewer']); assert.match(n.fix[2].title, /before "Got a car"/); assert.match(n.fix[1].why, /^55% of first visits/); assert.match(inWords(n), /Players a day: 100 \(28 days before: 200\)[^]*Joined 1,000 > Got a car 400[^]*1\. The game crashes too often/);
    const q = g.asked.map(([p, b]) => [p, b?.metric, b?.granularity]); assert.ok(q.some(([p]) => p === '/analytics-query-api/v1/universes/100/operations/metrics/abc'), 'a slow answer is fetched'); const crash = g.asked.find(([, b]) => b?.metric === 'ClientCrashCount')![1]; assert.ok(NOW - Date.parse(crash.startTime) < 28 * DAY, 'Roblox keeps crashes for 28 days'); assert.ok(g.asked.every(([, b]) => !b || /T00:00:00Z$/.test(b.startTime)));
  }
});
test('what the game reports about its money and events is read, and is not missed when it reports none', async () => {
  const g = game(), n = await g.read(); assert.deepEqual(n.money, [{ name: 'Cash', earned: [{ label: 'Gameplay', amount: 9000 }, { label: 'IAP', amount: 500 }], spent: [{ label: 'Shop', amount: 7000 }], wallet: 1200 }]); assert.deepEqual(n.events, [{ name: 'CarRepaired', times: 310, players: 75 }]);
  const q = g.asked.find(([, b]) => b?.metric === 'EconomyTransactionAmount' && b.breakdown)![1]; assert.deepEqual(q.filter, [{ dimension: 'CurrencyType', values: ['Cash'], operation: 'In' }], 'the currency may only be a filter'); assert.match(inWords(n), /Cash, over 28 days: earned Gameplay 9,000, IAP 500; spent Shop 7,000; 1,200 in a wallet[^]*CarRepaired 310 by 75/);
  const long = game(), ask = long.ask; const all = await readNumbers({ universe: 100, now: NOW, wait: 1, ask: async (p, b?: any) => b?.metric === 'EconomyTransactionAmount' && b.breakdown ? { done: true, response: { values: Array.from({ length: 11 }, (_, i) => ({ breakdowns: [{ dimension: 'FlowType', value: 'Source' }, { dimension: 'TransactionType', value: `Kind ${i}` }], dataPoints: one(i + 1) })) } } : ask(p, b) }); assert.equal(all.money![0].earned.length, 11, 'a game with many kinds of income shows them all');
  const none = await game({ quiet: true }).read(); assert.deepEqual([none.money, none.events, none.missing], [[], [], []]); assert.ok(!/Money of the game/.test(inWords({ ...none, money: undefined, events: undefined })), 'numbers kept by an older version still work');
});
test("the funnel Roblox only has a code word for gets a name, and others keep their own", async () => {
  const g = game({ funnel: { value: 'FUNNEL_TYPE_ONBOARDING' } }), n = await g.read(); assert.deepEqual(n.funnels.map((f) => [f.name, f.steps.length]), [["New players' first steps", 3]]); assert.ok(!/FUNNEL_TYPE/.test(inWords(n) + JSON.stringify(n.fix)));
  assert.deepEqual(g.asked.find(([, b]) => b?.metric === 'FunnelUserTotalCount' && b.filter)![1].filter, [{ dimension: 'FunnelName', values: ['FUNNEL_TYPE_ONBOARDING'], operation: 'In' }], 'Roblox is still asked by its own word');
  assert.equal((await game({ funnel: { value: 'FUNNEL_TYPE_ONBOARDING', displayValue: 'FUNNEL_TYPE_ONBOARDING' } }).read()).funnels[0].name, "New players' first steps"); for (const own of ['BuyCar', 'FUNNEL_TYPE_ONBOARDING_2']) assert.equal((await game({ funnel: { value: own } }).read()).funnels[0].name, own);
});
test('few players lead to no advice, and one missing answer does not hide the rest', async () => {
  const n = await game({ players: 3, bad: ['DailyRevenue', 'TotalSessionsEndedInBucket'] }).read(); assert.deepEqual([n.few, n.fix, n.missing, n.lines.some((l) => l.id === 'robux')], [true, [], ['what the game earns', 'when new players leave'], false]); await assert.rejects(game({ bad: ['DailyActiveUsers'] }).read(), /^Error: no$/);
  assert.deepEqual(['0-1', '<1 min', '60+', '5', '30s-60s', 'other'].map(startOf), [0, 0, 60, 5, 0.5, null]);
  await assert.rejects(readNumbers({ ask: async () => ({ done: false, path: '../../../api-keys/v1/introspect' }), universe: 1, wait: 1 }), /too long/, 'only follows its own kind of path');
});
test('the page says what is missing, keeps the answer, and never calls the key wrong', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rgm-numbers-')), db = openDb(join(dir, 't.db')); after(() => { db.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }); mkdirSync(join(dir, 'g')); const id = db.run(`INSERT INTO games(name, path, created) VALUES('G', ?, 1)`, join(dir, 'g')), KEY = 'made-up-roblox-key-1234567890', g = game(); let allowed = false, hits = 0;
  const ask = (async (url: string, o: any = {}) => { const say = (v: any, status = 200) => new Response(JSON.stringify(v), { status }); if (/introspect/.test(url)) return say({ name: 'K', authorizedUserId: '7', enabled: true, scopes: [] }); if (/places\/200\/universe/.test(url)) return say({ universeId: 100 }); if (!/analytics-query-api/.test(url)) return say({}, 404);
    hits++; assert.equal(o.headers['x-api-key'], KEY); if (!allowed) return say({ message: 'Invalid API key' }, 401); if (hits % 5 === 0) return say({ error: { code: 2002, message: 'busy' } }, 503); return say(await g.ask(url.replace('https://apis.roblox.com', ''), o.body && JSON.parse(o.body))); }) as typeof fetch;
  const r = roblox({ db, dataDir: dir, build: async () => '', changed: () => {}, ask, wait: 1 }); assert.deepEqual(await r.numbers(id), { needs: 'link', numbers: null }); await r.link(id, 'https://www.roblox.com/games/200/X'); assert.equal((await r.numbers(id)).needs, 'key'); await r.use(KEY);
  assert.equal((await r.numbers(id)).needs, 'permission'); assert.equal(hits, 1, 'one no is enough'); assert.equal((await r.page(id)).key.state, 'ok', 'the key is still good for the rest'); allowed = true;
  const [a, b] = await Promise.all([r.numbers(id), r.numbers(id)]); assert.equal(a.needs, null); assert.equal(a.numbers, b.numbers, 'asked once for both'); assert.deepEqual(a.numbers!.missing, [], 'a hiccup is tried again'); const before = hits; assert.deepEqual((await r.numbers(id)).numbers, JSON.parse(JSON.stringify(a.numbers))); assert.equal(hits, before, 'kept'); await r.numbers(id, true); assert.ok(hits > before); assert.ok(readdirSync(join(dir, 'roblox', String(id))).includes('numbers.json'));
});
