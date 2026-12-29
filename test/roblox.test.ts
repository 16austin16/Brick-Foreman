// The Roblox page against a stand-in for Roblox that answers as its documentation says. Nothing reaches the real one.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { loadConfig } from '../server/config.ts';
import { openDb } from '../server/db.ts';
import { Engine } from '../server/engine.ts';
import { imageSize } from '../server/images.ts';
import { editOnline } from '../server/desk.ts';
import { onlinePlace, roblox } from '../server/roblox.ts';

const cleanup: (() => void)[] = []; after(() => cleanup.reverse().forEach((f) => f()));
const KEY = 'made-up-roblox-key-1234567890', png = (w: number, h: number) => { const b = Buffer.alloc(33); b.writeUInt32BE(0x89504e47); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };
function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'rgm roblox-')), db = openDb(join(dir, 't.db')); cleanup.push(() => { db.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); });
  const path = join(dir, 'obby'); mkdirSync(path); const id = db.run(`INSERT INTO games(name, path, created) VALUES('Obby', ?, 1)`, path);
  const calls: { m: string; url: string; key: string | null; body: any }[] = [], live = { displayName: 'Baseplate', description: '', previews: [] as any[], icon: '', shown: 'https://tr.rbxcdn.com/180DAY-'+'a'.repeat(32)+'/512/i' as string | null, hidden: false, exists: false, uploads: 0 }, fail = new Map<RegExp, [number, any]>(); let scopes = [['universe', 'write'], ['universe-places', 'write'], ['universe.place', 'write'], ['asset', 'read'], ['asset', 'write'], ['group', 'read']];
  const sold: [string, string, any][] = [];
  const ask = (async (url: string, o: any = {}) => {
    if (o.body instanceof FormData && /(game-passes|developer-products)(\/\d+)?$/.test(url)) { sold.push([o.method, url, Object.fromEntries([...o.body.entries()].map(([k, v]: any) => [k, typeof v === 'string' ? v : v.size]))]); for (const [re, [s, v]] of fail) if (re.test(`${o.method} ${url}`)) return new Response(JSON.stringify(v), { status: s }); return o.method === 'PATCH' ? new Response(null, { status: 204 }) : new Response(JSON.stringify({ gamePassId: 77, productId: 77 })); }
    const form = o.body instanceof FormData, body = form ? { ...JSON.parse(String(o.body.get('request'))), file: o.body.get('fileContent')?.size } : typeof o.body === 'string' ? JSON.parse(o.body) : o.body ? Buffer.from(o.body).toString() : undefined, m = o.method ?? 'GET', key = o.headers?.['x-api-key'] ?? null; calls.push({ m, url, key, body });
    const say = (v: any, status = 200) => new Response(JSON.stringify(v), { status }); for (const [re, [s, v]] of fail) if (re.test(`${m} ${url}`)) return say(v, s);
    if (/introspect/.test(url)) return body.apiKey === KEY ? say({ name: 'Maker', authorizedUserId: '7', enabled: true, expired: false, scopes: scopes.map(([name, op]) => ({ name, operations: [op], groupIds: name === 'asset' ? ['31'] : undefined })) }) : say({ message: 'Invalid' }, 401);
    if (/universes\/100\/game-passes\?/.test(url)) return say({ gamePasses: [{ id: 1, displayName: 'VIP', price: 199, isForSale: true, displayIconImageAssetId: 71 }, { id: 2, displayName: 'Fast', price: 99, isForSale: true, displayIconImageAssetId: 70 }, { id: 3, displayName: 'Old', price: null, isForSale: false }], nextPageToken: '' });
    if (/developer-products\/creator/.test(url)) return say(/pageToken=two/.test(url) ? { developerProducts: [{ productId: 5, name: '1000 coins', isForSale: true, priceInformation: { defaultPriceInRobux: 200, enabledFeatures: ['RegionalPricing'] } }], nextPageToken: '' } : { developerProducts: [{ productId: 4, name: '100 coins', isForSale: true, priceInformation: { defaultPriceInRobux: 25, enabledFeatures: ['UserFixedPrice'] } }], nextPageToken: 'two' });
    if (/v1\/assets\?assetIds/.test(url)) return say({ data: [{ targetId: 70, state: 'Completed', imageUrl: 'https://tr.rbxcdn.com/pass' }, { targetId: 71, state: 'Pending', imageUrl: '' }] });
    if (/universes\/create/.test(url)) { live.exists = true; return say({ universeId: 100, rootPlaceId: 200 }); }
    if (/\/versions\?/.test(url)) return say({ versionNumber: 3 });
    if (/cloud\/v2\/universes\/\d+\/places/.test(url)) { Object.assign(live, body); return say({}); } if (/cloud\/v2\/universes\/\d+$/.test(url)) return say({ ...live, user: 'users/7', visibility: 'PRIVATE', rootPlace: 'universes/100/places/200' });
    if (/readMask=previews/.test(url)) return say({ previews: live.previews }); if (/updateMask=previews/.test(url)) { live.previews = body.previews; return say({ path: 'operations/p' }); } if (/updateMask=icon/.test(url)) { live.icon = body.icon; return say({ done: true, response: {} }); }
    if (/assets\/v1\/assets$/.test(url)) return say({ path: `operations/u${++live.uploads}` }); if (/operations\/p$/.test(url)) return say({ done: true, response: {} }); if (/operations\/u/.test(url)) return say(calls.filter((c) => c.url === url).length < 2 ? { path: url.split('/v1/')[1] } : { done: true, response: { assetId: 900 + Number(url.split('/u')[1]) } });
    if (/places\/200\/universe/.test(url)) return say({ universeId: 100 }); if (/games\.roblox\.com/.test(url)) return say({ data: [live.hidden ? { id: 0, rootPlaceId: 0, name: '[TITLE UNAVAILABLE]', creator: { name: '[UNKNOWN]' }, playing: 0 } : { rootPlaceId: 200, name: live.displayName, description: live.description, creator: { name: 'me' }, playing: 5, visits: 60, favoritedCount: 7 }] });
    if (/games\/icons/.test(url)) return say({ data: [{ targetId: 100, state: live.shown ? 'Completed' : 'Pending', imageUrl: live.shown }] }); if (/multiget/.test(url)) return say({ data: [{ thumbnails: live.previews.slice(0, 1).map((p) => ({ targetId: Number(p.asset.slice(7)), state: 'Completed', imageUrl: 'https://tr.rbxcdn.com/t' })) }] });
    if (/users\/7\/groups\/roles/.test(url)) return say({ data: [[30, 'Fan Club', 1, 'Fan'], [31, 'Studio Seven', 100, 'Builder'], [32, 'My Own', 255, 'Owner'], [31, 'Studio Seven', 1, 'Member'], [33, 'Another', 200, 'Admin'], [34, 'Two Roles', 50, 'Tester'], [35, 'Shy', 5, 'Guest star']].map(([id, name, rank, role]) => ({ group: { id, name }, role: { id: Number(id) * 100 + Number(rank), rank, name: role } })) });
    // As documented: the guest role always shows its permissions, your own roles do with group:read, other roles leave them out.
    const inGroup = /cloud\/v2\/groups\/(\d+)\/roles\?maxPageSize=20(&pageToken=(\w+))?$/.exec(url), gr = (g: number, rank: number, may?: boolean) => ({ id: String(g * 100 + rank), rank, ...(may === undefined ? {} : { permissions: { viewForums: true, manageGroupUniverses: may } }) });
    if (inGroup) { const g = Number(inGroup[1]); return say({ 30: { groupRoles: [gr(30, 0, true), gr(30, 1, false), gr(30, 200)] }, 31: inGroup[3] ? { groupRoles: [gr(31, 100, true)] } : { groupRoles: [gr(31, 0, false), gr(31, 1, false)], nextPageToken: 'more' }, 33: { groupRoles: [gr(33, 200, false)] }, 34: { groupRoles: [gr(34, 50, false), gr(34, 60, true)] }, 35: { groupRoles: [gr(35, 5), gr(35, 9)] } }[g] ?? {}); }     if (/users\/7$/.test(url)) return say({ name: 'maker7' }); if (/groups\/icons/.test(url)) return say({ data: [{ targetId: 31, state: 'Completed', imageUrl: 'https://tr.rbxcdn.com/g' }] });
    return say({ message: `unexpected ${url}` }, 404);
  }) as typeof fetch;
  let built = 0; const built1 = join(dir, 'built.rbxl'); writeFileSync(built1, 'from files');
  const r = roblox({ db, dataDir: join(dir, 'data'), build: async () => { built++; return built1; }, changed: () => {}, ask, wait: 1 }), rest = async () => { for (let i = 0; i < 400; i++) { const p = await r.page(id); if (!p.busy) return p; await new Promise((ok) => setTimeout(ok, 5)); } throw new Error('never finished'); };
  const pic = (name: string, w: number, h: number) => { const f = join(dir, name); writeFileSync(f, png(w, h)); return f; };
  return { sold, r, id, db, dir, path, calls, live, fail, rest, pic, built: () => built, scopes: (s: string[][]) => { scopes = s; }, sent: (re: RegExp) => calls.filter((c) => re.test(`${c.m} ${c.url}`)) };
}

test('a new game: prepared here, made once on Roblox, uploaded, then its page is filled in', async () => {
  const x = setup(), { r, id } = x; let p = await r.page(id); assert.deepEqual([p.linked, p.title, p.key.state, p.place.from], [null, 'Obby', 'none', 'files']); assert.deepEqual(await r.icons(), {}); assert.equal(x.calls.length, 0, 'nothing is asked for a game that is not there');
  assert.throws(() => r.push(id, true), /API key first/); assert.throws(() => r.addArt(id, x.pic('wide.png', 640, 360), true), /has to be square.*640 by 360/); assert.throws(() => r.save(id, { title: ' ', about: '' }), /title/); assert.throws(() => r.save(id, { title: 'A', about: '', images: ['file:../../x.png'] }), /Unknown picture/);
  const icon = r.addArt(id, x.pic('i.png', 512, 512), true), a = r.addArt(id, x.pic('a.png', 1920, 1080), false), b = r.addArt(id, x.pic('b.png', 1920, 1080), false); r.save(id, { title: 'Sky Obby', about: 'Jump!', icon: icon.id, images: [a.id, b.id] }); p = await r.page(id); assert.deepEqual([p.title, p.about, p.icon, p.images.length], ['Sky Obby', 'Jump!', icon.url, 2]); assert.equal(x.calls.length, 0, 'still only here');
  assert.match(await r.use('short'), /not a Roblox/); assert.match(await r.use(KEY + 'x'), /does not accept/); assert.equal(await r.use(KEY), ''); assert.deepEqual((await r.page(id)).key, { state: 'ok', name: 'Maker', missing: [] });
  writeFileSync(join(x.path, 'obby.rbxl'), 'from studio'); x.fail.set(/versions/, [500, { message: 'Oops' }]); r.push(id, false); assert.throws(() => r.push(id, false), /already/); p = await x.rest(); assert.match(p.problem, /Could not upload the game: Oops/); assert.deepEqual([p.linked, p.title], [{ universe: 100, place: 200 }, 'Sky Obby'], 'what was made is remembered, and so is the page');
  x.fail.clear(); x.fail.set(/updateMask=previews/, [400, { message: 'Bad picture' }]); r.push(id, false); p = await x.rest(); assert.equal(p.problem, 'Could not change the images: Bad picture'); assert.equal(x.sent(/universes\/create/).length, 1, 'never made twice'); assert.equal(x.sent(/versions/).at(-1)!.body, 'from studio'); assert.equal(x.built(), 0); assert.deepEqual([x.live.displayName, x.live.description, x.live.icon], ['Sky Obby', 'Jump!', 'assets/901']); assert.equal(p.pushed!.version, 3);
  x.fail.clear(); r.save(id, { title: 'Sky Obby', about: 'Jump!', images: p.images.map((i) => i.id) }); p = await x.rest(); assert.equal(p.problem, ''); assert.deepEqual(x.live.previews, [{ asset: 'assets/902' }, { asset: 'assets/903' }]); assert.equal(x.live.uploads, 3, 'pictures that arrived are not uploaded again');
  assert.deepEqual(p.images, [{ id: 'asset:902', url: 'https://tr.rbxcdn.com/t' }, { id: 'asset:903', url: null }], 'one Roblox is still checking stays in the list'); assert.equal(p.visibility, 'private'); assert.deepEqual([p.icon, p.iconWait, await r.icons()], [icon.url, true, { [id]: icon.url }], 'the old one is still up, so the new one is shown from here');
  const again = async (shown: string | null, ago = 0) => { x.live.shown = shown; const s = JSON.parse(x.db.get<any>('SELECT roblox FROM games WHERE id=?', id).roblox); s.sent.at = Date.now() - ago; x.db.update('games', id, { roblox: JSON.stringify(s) }); await r.use(KEY); const q = await r.page(id); return [q.icon, q.iconWait]; }, done = 'https://tr.rbxcdn.com/180DAY-' + 'b'.repeat(32) + '/512/i';
  assert.deepEqual(await again(null), [icon.url, true]); assert.deepEqual(await again(done), [icon.url, false]); assert.deepEqual(await again(done, 700_000), [done, false]); assert.deepEqual(await r.icons(), { [id]: done }); assert.deepEqual(await again(null, 4 * 86_400_000), [null, false]);
  x.live.hidden = true; await r.use(KEY); p = await r.page(id); assert.deepEqual([p.info, p.title, p.visibility], [null, 'Sky Obby', 'private'], 'the filler Roblox gives for private games is not shown');
  assert.ok(x.calls.every((c) => /apis\.roblox\.com/.test(c.url) || !c.key), 'the key only goes to the Open Cloud address'); assert.ok(!JSON.stringify([p, x.db.all('SELECT * FROM games')]).includes(KEY));
});

test('the page alone is updated without touching the place, and what did not arrive is sent next time', async () => {
  const x = setup(), { r, id } = x; await r.link(id, 'https://www.roblox.com/games/200/Old-Game'); await r.use(KEY); Object.assign(x.live, { displayName: 'Live name', description: 'Live text' }); const icon = r.addArt(id, x.pic('i.png', 512, 512), true), a = r.addArt(id, x.pic('a.png', 1920, 1080), false);
  x.fail.set(/updateMask=icon/, [400, { message: 'Bad icon' }]); r.save(id, { title: 'Wrong', about: '', icon: icon.id, text: false }); let p = await x.rest(); assert.match(p.problem, /Bad icon/); assert.deepEqual([x.live.displayName, x.live.description, p.unsent], ['Live name', 'Live text', true], 'words that were not changed are not sent');
  x.fail.clear(); r.save(id, { title: 'Live name', about: 'New text', images: [a.id] }); p = await x.rest(); assert.deepEqual([p.problem, p.unsent, x.live.description, x.live.previews.length, x.live.icon !== ''], ['', false, 'New text', 1, true], 'the icon came along'); assert.equal(x.sent(/versions/).length, 0); assert.equal(x.built(), 0);
});

test('one saved entry can be read, only with that permission, and nothing else is asked of the store', async () => {
  const x = setup(), { r, id } = x, what = { store: 'Notes v1', key: 'a/b', scope: '' }; await assert.rejects(r.read(id, what), /not on Roblox yet/); await r.link(id, 'https://www.roblox.com/games/200/Old-Game'); await assert.rejects(r.read(id, what), /not saved a Roblox API key/);
  await r.use(KEY); await assert.rejects(r.read(id, what), /universe-datastores[^]*only "read"/); assert.equal(x.sent(/data-stores/).length, 0);
  // Added on Roblox while the app is open: noticed by itself.
  x.scopes([['universe-datastores.objects', 'read']]); x.fail.set(/^GET .*universes\/100\/data-stores\/Notes%20v1\/entries\/a%2Fb$/, [200, { value: [{ text: 'Fix the gate' }] }]); assert.deepEqual(await r.read(id, what), [{ text: 'Fix the gate' }]);
  assert.equal(await r.read(id, { ...what, key: 'none' }), undefined, 'nothing saved there'); assert.match(x.sent(/data-stores/).at(-1)!.url, /entries\/none$/); await r.read(id, { ...what, scope: 'eu' }); assert.match(x.sent(/data-stores/).at(-1)!.url, /Notes%20v1\/scopes\/eu\/entries\/a%2Fb$/);
  x.fail.set(/data-stores/, [429, {}]); x.fail.delete([...x.fail.keys()][0]); await assert.rejects(r.read(id, what), /too often/); assert.ok(x.sent(/data-stores/).every((c) => c.m === 'GET'));
});
test('what players can buy: passes for everyone, developer products once the key may read them', async () => {
  const x = setup(), { r, id } = x; await assert.rejects(r.store(id), /not on Roblox/); await r.link(id, 'https://www.roblox.com/games/200/Old-Game');
  let s = await r.store(id); assert.deepEqual(s.passes.map((p) => [p.name, p.price, p.onSale, p.icon]), [['Fast', 99, true, 'https://tr.rbxcdn.com/pass'], ['VIP', 199, true, null], ['Old', null, false, null]]); assert.deepEqual([s.products, s.needs, s.problems], [[], true, []]); assert.ok(x.calls.every((c) => !c.key));
  assert.equal((await r.page(id)).known, true); x.fail.set(/games\.roblox\.com|cloud\/v2\/universes\/100$/, [500, {}]); await r.use(KEY); assert.equal((await r.page(id)).known, false); x.fail.clear();
  await r.use(KEY); assert.equal((await r.store(id)).needs, true); x.scopes([['developer-product', 'read']]); s = await r.store(id, true); assert.deepEqual([s.needs, s.products.map((p) => [p.name, p.price, p.varies])], [false, [['100 coins', 25, false], ['1000 coins', 200, true]]], 'both pages of the list');
  x.fail.set(/developer-products/, [403, { message: 'no' }]); s = await r.store(id, true); assert.match(s.problems[0], /not allowed/); assert.equal(s.passes.length, 3);
});

test('making and changing what players can buy: only what was given is sent, once', async () => {
  const x = setup(), { r, id } = x; await assert.rejects(r.sell(id, { kind: 'pass', name: 'A' }), /not on Roblox/); await r.link(id, 'https://www.roblox.com/games/200/Old-Game'); await assert.rejects(r.sell(id, { kind: 'pass', name: 'A' }), /API key first/); await r.use(KEY);
  assert.deepEqual((await r.store(id)).can, { pass: false, product: false }); x.scopes([['game-pass', 'write'], ['developer-product', 'write']]); assert.deepEqual((await r.store(id, true)).can, { pass: true, product: true });
  for (const [bad, says] of [[{ name: ' ' }, /name/], [{ name: 'A', price: 0 }, /whole number/], [{ name: 'A', price: 1.5 }, /whole number/], [{ name: 'A', onSale: true }, /price/], [{ name: 'A', icon: 'file:../x.png' }, /no longer/]] as const) await assert.rejects(r.sell(id, { kind: 'product', ...bad }), says);
  await assert.rejects(r.sell(id, { kind: 'pass', item: 5 }), /Nothing/); await assert.rejects(r.sell(id, { kind: 'other' as any, name: 'A' }), /pass or a product/); assert.equal(x.sold.length, 0);
  const icon = r.addArt(id, x.pic('c.png', 512, 512), true); assert.deepEqual(await r.sell(id, { kind: 'product', name: ' 100 coins ', about: '', price: 25, icon: icon.id }), { id: 77 });
  assert.deepEqual(x.sold.pop(), ['POST', 'https://apis.roblox.com/developer-products/v2/universes/100/developer-products', { name: '100 coins', price: '25', isForSale: 'false', imageFile: 33 }], 'not for sale unless asked');
  await r.sell(id, { kind: 'pass', item: 5, price: 149 }); assert.deepEqual(x.sold.pop(), ['PATCH', 'https://apis.roblox.com/game-passes/v1/universes/100/game-passes/5', { price: '149' }]);
  x.fail.set(/^POST .*game-passes$/, [409, { message: 'Name taken' }]); await assert.rejects(r.sell(id, { kind: 'pass', name: 'VIP' }), /Name taken/); x.fail.clear(); x.fail.set(/^POST .*game-passes$/, [503, { message: 'busy' }]); const n = x.sold.length; await assert.rejects(r.sell(id, { kind: 'pass', name: 'VIP' }), /may have worked anyway/); assert.equal(x.sold.length, n + 1, 'not tried again');
  x.fail.clear(); const two = await Promise.allSettled([r.sell(id, { kind: 'pass', name: 'B' }), r.sell(id, { kind: 'pass', name: 'B' })]); assert.deepEqual(two.map((t) => t.status), ['fulfilled', 'rejected']);
});

test('the orchestrator sees what is for sale with its ID, and only makes what the owner agreed to on a card', async () => {
  const x = setup(); await x.r.link(x.id, 'https://www.roblox.com/games/200/Old-Game'); const cfg = loadConfig({ dataDir: join(x.dir, 'data'), libraryDir: join(x.dir, 'library'), gamesDir: x.dir });
  const e = new Engine({ cfg, db: x.db, runner: (() => {}) as any, trends: {} as any, vf: {} as any, store: (id, fresh) => x.r.store(id, fresh), sell: (id, s) => x.r.sell(id, s), sellIcon: (id, name) => x.r.addMade(id, name, true) }), told: string[] = [], tools: any[] = (e as any).leadTools(x.id), said = await tools.find((t) => t.name === 'list_for_sale').run({});
  assert.match(said, /2 \| Fast \| 99 Robux \| for sale/); assert.match(said, /3 \| Old \| no price \| not for sale/); assert.match(said, /lacks developer-product \(read\)/);
  (e as any).tellLead = (_id: number, text: string) => told.push(text); const offer = (...items: any[]) => tools.find((t) => t.name === 'offer_for_sale').run({ items, reason: 'For the shop.' }), asked = () => e.state(x.id).questions.filter((q: any) => q.answer === null) as any[], answered = async (n: number) => { for (let i = 0; i < 200 && told.length < n; i++) await new Promise((r) => setTimeout(r, 10)); return told[n - 1]; };
  await assert.rejects(offer({ kind: 'pass', name: 'Club' }), /API key may not/); await x.r.use(KEY); x.scopes([['game-pass', 'write'], ['developer-product', 'write'], ['developer-product', 'read']]); await x.r.store(x.id, true);
  for (const [bad, says] of [[{ kind: 'pass' }, /a name/], [{ kind: 'pass', name: 'fast' }, /already is a pass/], [{ kind: 'pass', change_id: 999, price: 5 }, /no pass with ID 999/], [{ kind: 'pass', name: 'Club', for_sale: true }, /needs a price/], [{ kind: 'pass', change_id: 2, price: 99 }, /like that already/], [{ kind: 'pass', name: 'Club', icon: 'nope.png' }, /no longer there/]] as const) await assert.rejects(offer(bad), says);
  await assert.rejects(offer({ kind: 'pass', name: 'A' }, { kind: 'pass', name: 'a' }), /twice/); assert.equal(asked().length, 0);
  await offer({ kind: 'product', name: ' 500 coins ', about: 'Coins', price: 25 }, { kind: 'pass', change_id: 2, price: 149 }); await assert.rejects(offer({ kind: 'pass', name: 'B' }), /not answered/); assert.equal(x.sold.length, 0, 'nothing before the owner agrees');
  const q: any = asked()[0], act = JSON.parse(q.action); assert.deepEqual(act.sell.map((s: any) => [s.send, s.was?.price ?? null]), [[{ kind: 'product', name: '500 coins', about: 'Coins', price: 25, onSale: false }, null], [{ kind: 'pass', item: 2, price: 149 }, 99]]);
  e.answer(q.id, act.label); assert.match(await answered(1), /Made the developer product "500 coins": ID 77, 25 Robux, not for sale\.\nChanged the pass "Fast": ID 2, 149 Robux\./); assert.deepEqual(x.sold.map((s) => s[0]), ['POST', 'PATCH']); assert.throws(() => e.answer(q.id, act.label), /already answered/);
  for (const no of ['No', 'Make it 50 instead']) { await offer({ kind: 'pass', name: 'Club', price: 5 }); e.answer(asked()[0].id, no); } assert.equal(told.length, 3); assert.equal(x.sold.length, 2, 'another answer makes nothing');
  x.fail.set(/^POST .*game-passes$/, [503, { message: 'busy' }]); await offer({ kind: 'pass', name: 'One' }, { kind: 'pass', name: 'Two' }); e.answer(asked()[0].id, 'Make them on Roblox'); assert.match(await answered(4), /"One" did not work: .*may have worked anyway[^]*Not tried: "Two"[^]*list_for_sale/); assert.equal(x.sold.length, 3); x.fail.clear();
});

test('a linked game is edited in its place on Roblox, one this app made there stays a file here', async () => {
  const x = setup(), { r, id } = x, g = () => x.db.get<any>('SELECT * FROM games WHERE id=?', id); assert.equal(onlinePlace(g()), null); assert.equal((await r.page(id)).online, null);
  await r.link(id, 'https://www.roblox.com/games/200/Old-Game'); assert.deepEqual(onlinePlace(g()), { universe: 100, place: 200 }); assert.deepEqual((await r.page(id)).online, { possible: true });
  assert.deepEqual(editOnline(onlinePlace(g())!), ['--task', 'EditPlace', '--placeId', '200', '--universeId', '100']);
  x.db.update('games', id, { imported: '{"at":1}' }); assert.deepEqual((await r.page(id)).online, { possible: false }, 'there is no map here to publish'); writeFileSync(join(x.path, 'obby.rbxl'), 'a copy'); assert.deepEqual((await r.page(id)).online, { possible: true });
  r.unlink(id); assert.equal(onlinePlace(g()), null); x.db.update('games', id, { roblox: JSON.stringify({ universe: 100, place: 200, made: true }) }); assert.equal(onlinePlace(g()), null); assert.equal((await r.page(id)).online, null);
});

test('a game that is already on Roblox is connected, shown without a key, and only replaced after a yes', async () => {
  const x = setup(), { r, id } = x; Object.assign(x.live, { displayName: 'Old Game', description: 'Hi', previews: [{ asset: 'assets/5', altText: 'Hall' }, { asset: 'assets/6' }] });
  await assert.rejects(r.link(id, 'https://example.com'), /Paste the link/); await r.link(id, 'https://www.roblox.com/games/200/Old-Game?x=1'); let p = await r.page(id); assert.deepEqual([p.linked, p.title, p.about, p.info!.players, p.visibility, p.images.length], [{ universe: 100, place: 200 }, 'Old Game', 'Hi', 5, null, 1]); assert.throws(() => r.save(id, { title: 'A', about: '' }), /API key first/);
  x.scopes([['universe-places', 'write']]); assert.equal(await r.use(KEY), ''); p = await r.page(id); assert.equal(p.key.missing.length, 5); assert.equal(p.images.length, 2); assert.throws(() => r.push(id, false), /replace what is on Roblox/);
  r.push(id, true); p = await x.rest(); assert.equal(p.problem, ''); assert.equal(x.built(), 1); assert.equal(x.sent(/versions/)[0].body, 'from files'); assert.equal(x.sent(/PATCH/).length, 0, 'the title and pictures there are left alone'); r.save(id, { title: 'New', about: 'Hi', images: ['asset:6', 'asset:5'] }); p = await x.rest(); assert.deepEqual(x.live.previews, [{ asset: 'assets/6' }, { asset: 'assets/5', altText: 'Hall' }]);
  x.fail.set(/PATCH/, [401, { errors: [{ message: 'Invalid API Key' }] }]); r.save(id, { title: 'Newer', about: 'Hi' }); p = await x.rest(); assert.match(p.problem, /does not accept your API key/); assert.deepEqual([p.key.state, p.title], ['bad', 'Newer'], 'the text is not lost'); r.unlink(id); assert.equal((await r.page(id)).linked, null); await r.link(id, 'https://create.roblox.com/dashboard/creations/experiences/100/overview'); assert.equal((await r.page(id)).linked!.place, 200); r.forget(); assert.equal((await r.page(id)).key.state, 'none');
  x.db.update('games', id, { imported: '{}' }); await r.use(KEY); const before = x.sent(/versions/).length; r.push(id, true); p = await x.rest(); assert.match(p.problem, /map of this game is not in its files/); assert.equal(x.sent(/versions/).length, before, 'an imported game is never replaced by one without its map');
  assert.deepEqual(imageSize(Buffer.from('ffd8ffe000040000ffc0000b080168028003012200', 'hex')), [640, 360]);
});

test('finds the groups the owner can publish for, and makes the game there', async () => {
  const x = setup(), { r, id } = x; await assert.rejects(r.owners(), /API key first/); await r.use(KEY); let o = await r.owners();
  assert.deepEqual([o.me, o.checked, o.groups.map((g) => [g.name, g.role, g.can, g.pictures])], ['maker7', true, [['My Own', 'Owner', 'yes', false], ['Studio Seven', 'Builder', 'yes', true], ['Two Roles', 'Tester', 'yes', false], ['Shy', 'Guest star', 'unknown', false], ['Another', 'Admin', 'no', false], ['Fan Club', 'Fan', 'no', false]]]); assert.equal(o.groups[1].icon, 'https://tr.rbxcdn.com/g'); const asked = x.calls.length; await r.owners(); assert.equal(x.calls.length, asked, 'remembered');
  await assert.rejects(r.owner(id, 99), /not in that group/); await r.owner(id, 32); await r.owner(id, null); assert.equal((await r.page(id)).group, null); await r.owner(id, 31); assert.deepEqual((await r.page(id)).group, { id: 31, name: 'Studio Seven' });
  r.save(id, { title: 'Team Obby', about: '', images: [r.addArt(id, x.pic('a.png', 1920, 1080), false).id] }); assert.equal((await r.page(id)).group!.id, 31, 'saving the page keeps the choice');
  x.fail.set(/universes\/create/, [403, { message: 'No' }]); r.push(id, false); let p = await x.rest(); assert.match(p.problem, /make a new game in Studio Seven: your account or your API key is not allowed/); assert.equal(p.linked, null);
  x.fail.clear(); x.fail.set(/GET .*cloud\/v2\/universes\/100$/, [500, {}]); r.push(id, false); p = await x.rest(); assert.equal(p.problem, ''); assert.match(x.sent(/universes\/create/).at(-1)!.url, /create\?groupId=31$/); assert.deepEqual(x.sent(/POST .*v1\/assets$/)[0].body.creationContext.creator, { groupId: '31' }, 'pictures belong to the group, even when Roblox does not say whose game it is'); await assert.rejects(r.owner(id, null), /already on Roblox/);
  assert.ok(x.calls.every((c) => /apis\.roblox\.com/.test(c.url) || !c.key));
});

test('says so when the key cannot see roles, and notices when it gets that permission', async () => {
  const x = setup(), { r, id } = x; x.scopes([['universe', 'write']]); await r.use(KEY); let o = await r.owners(); assert.equal(x.sent(/groups\/\d+\/roles/).length, 0); assert.equal(o.checked, false); assert.deepEqual(o.groups.map((g) => `${g.name} ${g.can}`), ['My Own yes', 'Another unknown', 'Fan Club unknown', 'Shy unknown', 'Studio Seven unknown', 'Two Roles unknown']);
  await r.owner(id, 33); assert.equal((await r.page(id)).group!.name, 'Another'); assert.ok((await r.page(id)).key.missing.some((m) => m.startsWith('group (read)')));
  x.scopes([['group', 'read']]); o = await r.owners(true); assert.equal(o.checked, true); assert.equal(o.groups.find((g) => g.id === 31)!.can, 'yes', 'the same key, edited on Roblox'); assert.ok(!(await r.page(id)).key.missing.some((m) => m.startsWith('group')));
  x.fail.set(/groups\/33\/roles/, [500, {}]); o = await r.owners(true); assert.equal(o.groups.find((g) => g.id === 33)!.can, 'unknown', 'a failure is not taken for a no'); x.fail.set(/users\/7\/groups/, [500, {}]); await assert.rejects(r.owners(true), /could not list your groups/); x.fail.clear(); assert.equal((await r.owners()).groups.length, 6);
});
