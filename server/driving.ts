// Lets the player's car drive a route by itself in an agent's Studio, and says where it bumps, jumps or gets stuck.
import { readFileSync } from 'node:fs';
import type { Content } from './filetools.ts';
import { luaText } from './testplace.ts';

const CODE = readFileSync(new URL('./drive-route.luau', import.meta.url), 'utf8');
type Use = (name: string, args: object, ms?: number) => Promise<Content[]>;
interface Event { kind: 'bump' | 'air' | 'low' | 'tilt' | 'stuck'; who: string; at: number[]; size: number; speed: number; on: string; extra?: string }
interface Drive { over: boolean; how: string; percent: number; studs: number; total: number; top: number; seconds: number; events: Event[]; bodies: string[]; here: number[] }
export const LONGEST_DRIVE = 240;
const say = (c: Content[]) => c.map((x) => x.type === 'text' ? x.text : '').join('\n'), r = (n: number, by = 10) => Math.round(n * by) / by, spot = (p: number[]) => p.map((n) => r(n)).join(', ');

export async function driveRoute(use: Use, o: { route: number[][]; speed: number; every?: number }, line: (s: string) => void): Promise<string> {
  let length = 0; o.route.slice(1).forEach((p, i) => { length += Math.hypot(...p.map((n, k) => n - o.route[i][k])); }); if (length < 20) throw new Error('This route is shorter than 20 studs.');
  const seconds = Math.min(LONGEST_DRIVE, Math.round(length / (o.speed * 0.4)) + 25), run = (code: string) => use('execute_luau', { datamodel_type: 'Client', code, timeout: 20 }, 30_000);
  const said = say(await run(CODE.replace('__ASK__', () => luaText(JSON.stringify({ route: o.route, speed: o.speed, seconds })))));
  if (said.includes('NO ')) throw new Error(`${said.slice(said.indexOf('NO ') + 3).trim()} Get the player into the car first, as the game does it or with studio_run on the Server: seat:Sit(humanoid). Attach a trailer before you call this.`); if (!said.includes('OK')) throw new Error(`Studio could not start the drive: ${said.slice(0, 500)}`);
  let last: Drive | undefined, misses = 0; const until = Date.now() + (seconds + 20) * 1000;
  try {
    while (Date.now() < until) {
      await new Promise((ok) => setTimeout(ok, o.every ?? 2000)); const t = say(await run('return if _G.BrickForemanDrive then _G.BrickForemanDrive() else "gone"').catch(() => []));
      try { last = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)); misses = 0; } catch { if (++misses > 4) throw new Error('Studio stopped answering during the drive. Is the game still running?'); continue; }
      if (last!.over) break; line(`Driving the route, ${last!.percent}%`);
    }
  } finally { if (!last?.over) await run('if _G.BrickForemanStopDrive then _G.BrickForemanStopDrive("stopped") end return "ok"').catch(() => {}); }
  if (!last) throw new Error('Studio did not say how the drive went.'); return report(last);
}
const KIND: Record<Event['kind'], [string, (e: Event) => string]> = {
  stuck: ['Stuck', (e) => `stood still${e.extra ? ` ${e.extra}` : ''}${e.size > 1 ? `, ${e.size} times` : ''}`], air: ['Off the ground', (e) => `up to ${r(e.size)} studs higher over the ground than usual`], bump: ['Bumps', (e) => `a jolt of ${r(e.size)} studs per second up or down`],
  low: ['Lower than usual', (e) => `${r(e.size)} studs lower than it normally rides, so the ground or something on it comes up under it`], tilt: ['Tilted', (e) => `leans ${Math.round(e.size)} degrees`],
};
/** In words: how far it got, then what happened where, the worst first. */
export function report(d: Drive): string {
  const events = Array.isArray(d.events) ? d.events : [], end = d.how === 'arrived' ? `Drove the whole route, ${Math.round(d.total)} studs in ${Math.round(d.seconds)} seconds` : `Got to ${d.percent}% of the route, then ${d.how || 'it was stopped'}, at ${spot(d.here)}`;
  const out = [`${end}, at up to ${Math.round(d.top)} studs per second, with ${d.bodies.length > 1 ? `the car and ${d.bodies.slice(1).join(', ')} behind it` : 'the car alone (nothing hangs on it)'}.`];
  for (const [kind, [title, words]] of Object.entries(KIND) as [Event['kind'], (typeof KIND)['bump']][]) {
    const l = events.filter((e) => e.kind === kind).sort((a, b) => b.size - a.size); if (!l.length) continue;
    out.push(`${title} (${l.length}):\n${l.slice(0, 10).map((e) => `- at ${spot(e.at)}, ${e.who}, on ${e.on}, at ${Math.round(e.speed)} studs per second: ${words(e)}`).join('\n')}${l.length > 10 ? `\n- and ${l.length - 10} smaller` : ''}`);
  }
  return events.length ? `${out.join('\n\n')}\n\nLook at the worst ones with studio_look, and drive again after fixing them.` : `${out[0]} No bumps, no jumps, and it got stuck nowhere.`;
}
