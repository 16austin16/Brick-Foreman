// The example game that fills the pages during the tour. Nothing of it reaches the app: answer() takes the place of every request, and changes are refused.
import type { AdminPage } from '../../server/admin.ts';
import type { FeedbackPage } from '../../server/feedback.ts';
import type { NotesPage } from '../../server/notes.ts';
import type { Line, LineId } from '../../server/numbers.ts';
import type { NumbersPage } from '../../server/roblox.ts';
import type { HeardSound } from '../../server/sounds.ts';
import { realApi, type History, type TrendGame, type Trends, type AgentEvent, type Example, type Game, type GameItem, type LiveTask, type Reminder, type Review, type ReviewFile, type RobloxPage, type SavedModel, type State, type Store, type Style, type Usage, type UsageRow, type TokenRow, type TokenUse, type CreditInfo } from './api.ts';
import bench from '../sample/bench.webp';
import cooler from '../sample/cooler.webp';
import flowers from '../sample/flowers.webp';
import icon from '../sample/icon.webp';
import lamp from '../sample/lamp.webp';
import trailer from '../sample/trailer.mp4?url';
import town from '../sample/page-town.webp';
import trucks from '../sample/page-trucks.webp';
import table from '../sample/table.webp';
import orderBell from '../sample/order-bell.wav?url';
import taco from '../sample/taco.webp';
import tipCoins from '../sample/tip-coins.wav?url';
import tipJar from '../sample/tip-jar.wav?url';
import trash from '../sample/trash.webp';
import truckModel from '../sample/truck.glb?url';
import truck from '../sample/truck.webp';

/** No real game or page has this number. */
export const ID = 999_999_999;
const NAME = 'Food Truck Town', MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR, OPUS = 'claude-opus-5-6', FILES: Record<string, string> = { 'truck.webp': truck, 'taco.webp': taco, 'table.webp': table, 'lamp.webp': lamp, 'Food%20Truck.glb': truckModel, 'tip-coins.wav': tipCoins, 'tip-jar.wav': tipJar, 'order-bell.wav': orderBell, 'trailer.mp4': trailer, 'trailer.webp': town };

export function example(): Example {
  const now = Date.now(), ago = (ms: number) => now - ms;
  const game: Game = { id: ID, name: NAME, path: 'An example', session_id: null, provider: 'claude', created: ago(9 * DAY), roblox: null, imported: null };
  const task = (id: number, title: string, role: 'scripter' | 'modeler', status: LiveTask['status'], x: Partial<LiveTask> = {}): LiveTask => ({ id, game_id: ID, title, role, brief: `${title}.`, depends_on: '[]', status, line: '', session_id: null, base: null, inbox: '[]', notes: '[]', cost: 0, shot: null, error: null, created: ago(2 * HOUR), updated: ago(5 * MIN), run_ms: 0, provider: 'claude', styles: '[]', careful: 0, check_cost: 0, kind: null, urgent: 0, pictures: null, trailer: 0, film: null, agent: role === 'modeler' ? 'Modeler' : 'Scripter', busy: status === 'running', since: null, ...x });
  const tasks = [
    task(1, 'Starting money', 'scripter', 'approved', { run_ms: 6 * MIN }), task(2, 'Picnic table', 'modeler', 'approved', { run_ms: 8 * MIN }), task(3, 'Street lamp', 'modeler', 'approved', { run_ms: 7 * MIN }), task(4, 'Drink cooler', 'modeler', 'approved', { run_ms: 11 * MIN }),
    task(5, 'Starter food truck', 'modeler', 'review', { shot: 'truck.webp', line: 'Ready for your review', run_ms: 18 * MIN }), task(6, 'Tips for fast orders', 'scripter', 'review', { line: 'Ready for your review', run_ms: 9 * MIN }),
    task(7, 'Customers walk up and order', 'scripter', 'running', { line: 'Playing in Studio', since: ago(4 * MIN), run_ms: 9 * MIN, brief: 'Customers walk to the truck, wait in line and show what they want in a speech bubble.\n\n- One new customer every 8 seconds\n- At most 5 in line' }),
    task(8, 'Taco truck', 'modeler', 'running', { shot: 'taco.webp', line: 'Shaping the awning', since: ago(6 * MIN) }), task(9, 'Shop for bigger trucks', 'scripter', 'queued', { depends_on: '[5,8]' }),
  ];
  const review = (id: number, task_id: number, x: Partial<Review>): Review => ({ id, task_id, version: 1, sha: `example${id}`, base: '', summary: '', how_to_check: '', checks: '[]', status: 'pending', note: null, created: ago(20 * MIN), method: null, details: null, report: null, sent_back: 0, pictures: null, note_pics: null, large: null, checked: null, joined: null, ...x });
  const reviews = [
    review(1, 1, { status: 'approved', summary: 'New players start with 100 coins.', how_to_check: 'Press Play as a new player and look at the top right.' }),
    review(2, 5, { status: 'changes', summary: 'An orange van with a striped awning.', how_to_check: 'Turn it around in 3D.', note: 'Put a big burger on the roof, so players see from far away what we sell.' }),
    review(3, 5, { version: 2, summary: 'The first truck players get: an orange van with a striped awning, a serving counter and a big burger on the roof.', how_to_check: 'Turn it around in 3D. Players stand behind the counter, customers in front.', checks: JSON.stringify(['Food Truck.glb: 1,070 triangles, 1 mesh, 0.04 MB']) }),
    review(4, 6, { sounds: 'yes', summary: 'Customers pay a tip when they are served quickly, and a sound plays:\n\n| Served within | Tip |\n|---|--:|\n| 10 seconds | 50% |\n| 20 seconds | 20% |\n| longer | none |', how_to_check: 'Serve one customer right away and let the next one wait. Only the first leaves a tip.', report: 'No problems found. The server works out the tip, so players cannot change it.', checks: JSON.stringify(['The game builds']) }),
  ];
  const state = (): State => ({
    game, leadOn: { provider: 'claude', model: OPUS }, leadBusy: false, unread: 0, leadSince: null, leadText: '', leadLine: null, maxAgents: 3, idle: [], allPaused: null, now: Date.now(), paused: [], studio: { using: [{ task: 7, title: 'Customers walk up and order', who: 'Scripter', game: ID, gameName: NAME, since: ago(2 * MIN) }], waiting: [] },
    messages: [
      { id: 1, role: 'user', text: 'I want a game where you run a food truck. Start with one truck, three foods and customers who walk up and order.', pictures: '[]', page: null, created: ago(64 * MIN) },
      { id: 2, role: 'assistant', text: 'Good start, that is something you can play soon. This is how I would build it:\n\n1. **The first truck**, with a counter players stand behind\n2. **Customers** who walk up, wait in line and order\n3. **Burgers, fries and shakes** with a short cooking time each\n\nThree agents can work on this at the same time.', pictures: '[]', page: null, created: ago(63 * MIN) },
      { id: 3, role: 'user', text: 'Yes! Make it bright and a bit silly.', pictures: '[]', page: null, created: ago(61 * MIN) },
      { id: 4, role: 'assistant', text: 'The truck has a **big burger on the roof** now. It is ready in Review, together with tips for fast orders. Two more agents are still working.', pictures: '[]', page: null, created: ago(5 * MIN) },
    ],
    tasks, reviews, together: [], decisions: ['Bright colors and simple shapes, nothing realistic', 'New players start with 100 coins', 'No more than 5 customers in line'].map((text, i) => ({ id: i + 1, text })), cleaned: null,
    questions: [{ id: 1, game_id: ID, task_id: null, question: 'What should happen when a customer waits too long?', options: JSON.stringify([{ label: 'They leave', detail: 'Simple, and players feel the rush' }, { label: 'They pay less', detail: 'Easier for young players' }, { label: 'They get angry first', detail: 'A red face at 20 seconds, then they leave' }]), answer: null, created: ago(4 * MIN), action: null }],
  });
  const event = (min: number, kind: string, text: string, image: string | null = null): AgentEvent => ({ id: 1000 - min, kind, text, image, created: ago(min * MIN) });
  const events: Record<number, AgentEvent[]> = {
    7: [event(13, 'text', 'Customers need a path to the counter, a place in line and a speech bubble with their order. I start with the line.'), event(12, 'tool', 'Reading src/shared/Recipes.luau'), event(10, 'tool', 'Writing src/server/Customers.luau'), event(7, 'tool', 'Playing in Studio'), event(6, 'text', 'The second customer walks **through** the first one. Each needs a fixed spot in line.'), event(5, 'tool', 'Changing src/server/Customers.luau'), event(2, 'tool', 'Playing in Studio')],
    8: [event(6, 'text', 'Same size as the first truck, so both fit the same parking spot.'), event(4, 'tool', 'Shaping the body'), event(1, 'tool', 'Shaping the awning', 'taco.webp')],
  };
  const files: Record<number, ReviewFile[]> = {
    1: [{ status: 'M', path: 'src/server/Money.luau', diff: '@@ -1,3 +1,3 @@\n local Money = {}\n-Money.START = 0\n+Money.START = 100\n return Money\n' }], ...Object.fromEntries([2, 3].map((id) => [id, [{ status: 'A' as const, path: 'Assets/Models/Food Truck.glb', diff: null }]])),
    4: [{ status: 'M', path: 'src/server/Orders.luau', diff: '@@ -12,6 +12,15 @@\n local Money = require(script.Parent.Money)\n \n+-- Part of the price that comes on top, by how long the customer waited.\n+local function tipFor(seconds: number): number\n+\tif seconds <= 10 then return 0.5 end\n+\tif seconds <= 20 then return 0.2 end\n+\treturn 0\n+end\n+\n function Orders.serve(player, order)\n-\tMoney.add(player, order.price)\n+\tlocal tip = math.floor(order.price * tipFor(os.clock() - order.asked))\n+\tMoney.add(player, order.price + tip)\n end\n' }],
  };
  const sounds: HeardSound[] = [{ name: 'TipSound', about: 'Plays when a customer leaves a tip.', loop: false, picked: null, takes: [
    { about: 'two coins', key: 'tip-coins', seconds: 0.59, says: '0.6 seconds', bars: [.78,.64,.55,.46,.39,.34,.28,.24,.21,.18,.15,1,.92,.84,.71,.6,.54,.48,.43,.38,.34,.31,.27,.24,.22,.19,.17,.16,.14,.12,.11,.1,.09,.08,.07,.06,.06,.05,.04,.04,.04,.03,.03,.03,.02,.02,.02,.02,.01,.01,.01,.01,.01,.01,.01,.01,.01,.01,0,0,0,0,0,0,0,0,0,0,0,0,0,0] },
    { about: 'a jar filling up', key: 'tip-jar', seconds: 0.52, says: '0.5 seconds', bars: [1,.87,.72,.59,.48,.39,.32,.27,.22,.18,.15,.12,.99,.98,.76,.63,.52,.43,.36,.3,.24,.19,.16,.13,.28,.96,.83,.66,.56,.45,.37,.31,.24,.21,.16,.14,.11,.94,.87,.7,.56,.46,.38,.31,.25,.21,.17,.14,.12,.1,.08,.06,.05,.04,.04,.03,.02,.02,.02,.01,.01,.01,.01,.01,0,0,0,0,0,0,0,0] }] }];
  const item = (name: string, about: string, picture: string, saved: string | null = null): GameItem => ({ id: `model-${name}`, kind: 'model', name, about, guide: '', pictures: [picture], roles: [], careful: false, saved });
  const items = [item('Drink cooler', 'Glass door, twelve cans.', cooler), item('Flower box', 'Four flowers in bright colors.', flowers), item('Picnic table', 'A wooden table with benches and a parasol.', table, 'model-table'), item('Street lamp', 'Lights the sidewalk at night.', lamp, 'model-lamp'), item('Town bench', 'Seats three customers.', bench), item('Trash can', 'Green, with a round lid.', trash)];
  const model = (id: string, name: string, about: string): SavedModel => ({ id, name, about, how: 'Made from simple blocks with one color each.', tags: ['town', 'outdoor'], file: name.replaceAll(' ', ''), pictures: [`${id}.webp`], key: id, game: NAME, created: ago(3 * DAY), cover: `${id}.webp`, drawn: `${id}.webp`, editable: [] });
  const style: Style = { id: 'bright', name: 'Bright toy look', about: 'Simple shapes, clear colors and no small details, so everything reads well on a phone.', roles: ['modeler'], careful: false, guide: 'Use one color for each part. Round the corners that players see up close.', pictures: [], created: ago(4 * DAY), updated: ago(4 * DAY) };
  const roblox: RobloxPage = {
    linked: { universe: ID, place: ID }, title: NAME, about: 'Run your own food truck!\n\nCook burgers, fries and shakes, serve hungry customers and earn tips for fast orders. Save up and buy bigger trucks.', icon, iconWait: false, images: [{ id: 'asset:1', url: town }, { id: 'asset:2', url: trucks }],
    made: [{ name: 'Town.png', url: town, square: false, page: true }, { name: 'Bigger Trucks.png', url: trucks, square: false, page: true }, { name: 'Icon.png', url: icon, square: true, page: true }], info: { by: 'You', players: 38, visits: 12_480, favorites: 316, updated: new Date(ago(DAY)).toISOString() }, visibility: 'public',
    place: { from: 'studio', saved: ago(40 * MIN), models: 0 }, pushed: { at: ago(DAY), version: 12 }, online: null, key: { state: 'ok', name: 'Example key', missing: [] }, busy: '', problem: '', group: null, animations: [], trailers: [{ name: 'Trailer for the game page', video: 'trailer.mp4', picture: 'trailer.webp', seconds: 6, at: ago(DAY) }], sounds: [{ name: 'OrderBell', about: 'The bell on the counter when an order is ready.', says: '0.9 seconds', state: 'new', asset: null, loop: false, seconds: 0.85, key: 'order-bell', bars: [1,.91,.79,.68,.57,.51,.45,.4,.35,.32,.29,.26,.23,.21,.19,.17,.16,.14,.13,.12,.11,.1,.09,.08,.07,.07,.06,.06,.05,.05,.04,.04,.03,.03,.03,.03,.02,.02,.02,.02,.02,.02,.01,.01,.01,.01,.01,.01,.01,.01,.01,.01,.01,.01,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0] }], unsent: false, known: true,
  };
  const sale = (id: number, name: string, price: number, about: string) => ({ id, name, about, price, onSale: true, icon: null, varies: false }), store: Store = { passes: [sale(1, 'Golden truck', 399, 'A shiny truck that earns 10% more.')], products: [sale(2, '500 coins', 49, 'Coins for the shop.')], needs: false, can: { pass: true, product: true }, problems: [] };
  const today = Math.floor(now / DAY), line = (id: LineId, start: number, end: number, sway: number): Line => { const days = Array.from({ length: 56 }, (_, i) => start + (end - start) * i / 55 + Math.sin(i * 2 * Math.PI / 7) * sway), mean = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length; return { id, days, now: mean(days.slice(28)), before: mean(days.slice(0, 28)) }; };
  const numbers: NumbersPage = { needs: null, numbers: {
    at: ago(5 * MIN), from: today - 56, lines: [line('players', 210, 520, 45), line('new', 130, 260, 30), line('d1', 0.14, 0.19, 0.01), line('d7', 0.03, 0.05, 0.004), line('minutes', 7, 9.5, 0.6), line('robux', 320, 1150, 140), line('buyers', 0.006, 0.011, 0.001)],
    leaving: [['Under 1', 0, 0.12], ['1 to 3', 1, 0.31], ['3 to 5', 3, 0.14], ['5 to 10', 5, 0.18], ['Over 10', 10, 0.25]].map(([label, minute, part]) => ({ label: String(label), minute: Number(minute), share: Number(part) })), funnels: [{ name: 'First steps', steps: [['Joined', 7300], ['Opened the truck', 6100], ['Cooked a burger', 4300], ['Served a customer', 3900], ['Bought something', 1700]].map(([label, players]) => ({ label: String(label), players: Number(players) })) }],
    money: [{ name: 'Coins', earned: [{ label: 'Gameplay', amount: 1_840_000 }, { label: 'TimedReward', amount: 260_000 }, { label: 'IAP', amount: 98_000 }], spent: [{ label: 'Shop', amount: 1_310_000 }, { label: 'Gameplay', amount: 120_000 }], wallet: 640 }], events: [{ name: 'OrderServed', times: 91_200, players: 5_900 }, { name: 'CustomerLeft', times: 22_400, players: 4_100 }, { name: 'TruckUpgraded', times: 3_300, players: 1_900 }],
    sells: [{ name: 'Golden truck', robux: 15_600 }, { name: '500 coins', robux: 9_800 }], page: { seen: 48_000, played: 7_300 }, crashes: { count: 21, visits: 9_600 }, newPlayers: 7300, few: false, missing: [],
    fix: [{ id: 'first', title: 'Many new players leave in the first 3 minutes', why: 'Most of them stop before they cook their first burger. Show them where the grill is.', ask: 'Help new players cook their first burger sooner.' }, { id: 'back', title: 'Few players come back the next day', why: '19% come back. A reward for the second day could help.', ask: 'Suggest a reward for coming back the next day.' }],
  } };
  const admin: AdminPage = { controls: [
    { id: 'message', name: 'Message to everyone', about: 'Shows a banner in every running server.', group: 'Players', inline: false, open: 'Write one', fields: [{ id: 'text', kind: 'long_text', label: 'Message', placeholder: 'New trucks are here!' }, { id: 'color', kind: 'color', label: 'Color', start: '#f4713f' }], buttons: [{ id: 'send', label: 'Send to all servers', tone: 'main' }], used: ago(DAY), ready: true },
    { id: 'rush', name: 'Rush hour', about: 'Twice as many customers for a while.', group: 'Events', inline: true, open: '', fields: [{ id: 'minutes', kind: 'slider', label: 'Minutes', min: 5, max: 60, step: 5, start: 15 }], buttons: [{ id: 'start', label: 'Start', tone: 'main' }], used: null, ready: true },
  ] };
  const feedback: FeedbackPage = { at: { store: 'Feedback', prefix: '', scope: '' }, guess: null, players: 2, more: false, delivers: true, canClose: true, problem: '', messages: [
    { player: '1', name: 'TacoFan', id: 'a', kind: 'Idea', text: 'Can you add a pizza truck please?', at: ago(3 * HOUR), open: true, replies: [], waiting: null }, { player: '2', name: 'BurgerBee', id: 'b', kind: 'Bug', text: 'My fries were gone after I joined again.', at: ago(DAY), open: true, replies: [{ text: 'Fixed in the last update, thank you!', at: ago(20 * HOUR), mine: true }], waiting: null },
  ] };
  const where = { store: 'Admin', key: 'notes', scope: '' }, note = (key: string, text: string, done: boolean, h: number) => ({ key, text, at: ago(h * HOUR), mine: false, done, place: '', sent: null }), notes: NotesPage = { at: where, guess: null, notes: [note('1', 'The lamp at the corner floats a little', false, 5), note('2', 'Shakes take too long', false, 26), note('3', 'Trash can was too dark', true, 50)], noAdd: '', canTick: true, hides: false, problem: '' };
  const row = (name: string, runs: number, cost: number, id: number | null = null): UsageRow => ({ name, model: id ? '' : OPUS, provider: 'claude', runs, cost, input: Math.round(cost * 900_000), output: Math.round(cost * 14_000), id }), agents = [row('Modeler', 6, 9.4), row('Scripter', 8, 5.1), row('Orchestrator', 14, 3.2), row('Reviewer', 7, 1.6)], sum = (k: 'cost' | 'input' | 'output' | 'runs') => agents.reduce((n, r) => n + r[k], 0);
  const usage: Usage = { total: { cost: sum('cost'), input: sum('input'), output: sum('output'), runs: sum('runs'), unpriced: 0 }, agents, games: [row(NAME, sum('runs'), sum('cost'), ID)], tasks: [row('Starter food truck', 2, 4.2, 5), row('Taco truck', 1, 2.8, 8), row('Customers walk up and order', 1, 2.1, 7)] };
  const spent = (who: string, name: string, cost: number, effort: string, chat: number, p: number[], tools: [string, number, number, number][]): TokenRow => ({ who, name, model: OPUS, effort, cost, steps: Math.round(cost * 7), chat, parts: { think: cost * p[0], write: cost * p[1], fresh: cost * p[2], reread: cost * p[3], again: cost * p[4] }, tools: tools.map(([t, calls, each, share]) => ({ name: t, calls, each, pictures: 0, cost: cost * share })), loads: { pause: { times: p[4] > 0.05 ? 1 : 0, cost: p[4] > 0.05 ? cost * p[4] : 0 }, pictures: { times: 0, cost: 0 }, summary: { times: 0, cost: 0 }, other: { times: 0, cost: 0 } } });
  const spents = [spent('agent', 'Modeler', 9.4, 'xhigh', 118_000, [0.41, 0.14, 0.28, 0.15, 0.02], [['batch', 62, 1800, 0.12], ['render_views', 48, 2200, 0.1]]), spent('agent', 'Scripter', 5.1, 'high', 96_000, [0.22, 0.13, 0.35, 0.28, 0.02], [['Read', 41, 3300, 0.2], ['Grep', 33, 1000, 0.06]]), spent('orchestrator', 'Orchestrator', 3.2, 'high', 142_000, [0.12, 0.08, 0.2, 0.42, 0.18], [['get_task', 12, 4700, 0.12]]), spent('reviewer', 'Reviewer', 1.6, 'high', 64_000, [0.15, 0.06, 0.62, 0.15, 0.02], [['Read', 30, 3400, 0.4]])];
  const tokens: TokenUse = { state: 'ready', done: 0, of: 0, cost: sum('cost'), rows: spents, missing: 0, tips: [{ id: 'think', cost: 3.85, title: 'Extra high thinking: Modeler', text: 'Thinking is 41% of what they use. High is enough for simple work. Keep extra high for the hard parts.', to: 'settings/agents' }, { id: 'pause', cost: 0.58, title: 'Going on after more than an hour: Orchestrator', text: 'Claude keeps a chat ready for an hour. After that it is read at full price again, which happened once. Answering sooner, or several things in one message, avoids some of it.' }] };
  const month = new Date(now), credit: CreditInfo = { use: 'after', month: 100, keep: 20, day: 1, how: 'beside', spent: 18.2, left: 61.8, since: new Date(month.getFullYear(), month.getMonth(), 1).getTime(), again: new Date(month.getFullYear(), month.getMonth() + 1, 1).getTime(), empty: false };
  const reminder: Reminder = { id: 1, game_id: ID, text: 'Release the taco truck', at: now + 2 * DAY, fired: null, name: NAME };
  // Made-up games, so the page is full without the internet too.
  const popular: TrendGame[] = ([['Pizza Rush Delivery', 48_200, 'Simulation', 0.93, 1.18], ['Castle Builders', 36_900, 'Strategy', 0.9, 1.04], ['Pet Bakery', 29_400, 'Roleplay & Avatar Sim', 0.95, 1.36], ['Sky Island Obby', 21_700, 'Obby & Platformer', 0.88, 0.92], ['Night Bus', 17_300, 'Survival', 0.91, 1.61], ['Farm With Friends', 14_800, 'Simulation', 0.94, 0.97], ['Tiny Racers', 11_200, 'Sports & Racing', 0.89, 1.09], ['Museum Tycoon', 8_600, 'Simulation', 0.92, 1.22]] as const).map(([name, players, genre, likes, grown], i) => ({ universeId: ID + 1 + i, placeId: ID, name, players, likes, genre, maturity: 'minimal', icon: null, before: Math.round(players / grown) }));
  const trends: Trends = { fetched: ago(9 * MIN), comparedTo: ago(DAY), charts: [{ id: 'top-trending', name: 'Top trending', about: 'Example games. After the tour you see the real charts from Roblox here.', games: popular }] };
  const history = (query: string): History => { const q = new URLSearchParams(query), step = Number(q.get('step')) || 4, count = Math.floor((Number(q.get('hours')) || 168) / step), last = Math.floor(now / HOUR), hours = Array.from({ length: count + 1 }, (_, i) => last - (count - i) * step); return { since: hours[0], hours, online: true, players: Object.fromEntries(popular.map((g) => [g.universeId, hours.map((h, i) => Math.round((g.before! + (g.players - g.before!) * i / count) * (1 + 0.18 * Math.sin(h * Math.PI / 12))))])) }; };
  const players = [{ name: 'NewPlayer', about: 'Has never played before.' }, { name: 'RichPlayer', about: 'Owns every truck and 50,000 coins.' }];
  const of: Record<string, (query: string) => unknown> = {
    '/games': () => [game], '/game-icons': () => ({ [ID]: icon }), '/reminders': () => [reminder], '/trends': () => trends, '/trends/history': (query) => history(query), '/usage': () => usage, '/usage/tokens': () => tokens, '/usage/credit': () => credit, '/styles': () => ({ models: [model('table', 'Picnic table', 'A wooden table with benches and a parasol.'), model('lamp', 'Street lamp', 'Lights the sidewalk at night.')], styles: [style], studies: [] }),
    // Whether syncing is on is shown as it is. The rest is about the owner's own games.
    '/studio': async () => ({ ...await realApi<object>('/studio'), connected: [], testData: [], uploading: null, wrong: [] }),
    '': state, '/test-players': () => players, '/library': () => items, '/roblox': () => roblox, '/roblox/store': () => store, '/roblox/restart-note': () => ({ shown: true }), '/release': () => ({ plan: null, last: null }), '/numbers': () => numbers, '/admin': () => admin, '/feedback': () => feedback, '/notes': () => notes, '/studio-edits': () => [],
  };
  return {
    async answer(path, body) {
      const at = path.replace(/\?.*$/, ''), own = `/games/${ID}`, part = /^\/(tasks|reviews)\/(\d+)\/([\w-]+)$/.exec(at);
      if (body !== undefined) throw new Error('This is only an example. Finish or skip the tour to work on your own games.');
      if (part) return { events: events[+part[2]] ?? [], files: files[+part[2]] ?? [], sounds: part[2] === '4' ? sounds : [], 'test-players': [] }[part[3]] ?? [];
      const g = popular.find((x) => at === `/trends/${x.universeId}`); if (g) return { genre: g.genre, players: g.players, visits: g.players * 910, favorites: g.players * 14, maxPlayers: 20, created: new Date(ago(400 * DAY)).toISOString(), updated: new Date(ago(2 * DAY)).toISOString(), creator: 'An example studio', description: 'A made-up game for the tour.' };
      const f = at.startsWith(own) ? of[at.slice(own.length)] : at ? of[at] : undefined; if (f) return f(path.slice(at.length + 1)); if (at.startsWith('/games/')) throw new Error('The example does not show this.');
      return realApi(path); // what is the same with and without a game: accounts, settings, the public library
    },
    file: (path) => FILES[path.split(/[/=]/).at(-1)!.replace(/^.*%2F/, '')],
  };
}
