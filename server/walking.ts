// Walking in an agent's Studio, and turning the view. What runs in the game is in walk-to.luau and turn-view.luau.
import { readFileSync } from 'node:fs';
import type { Content } from './filetools.ts';
import { luaText } from './testplace.ts';

const read = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8'), WALK = read('./walk-to.luau'), TURN = read('./turn-view.luau');
type Use = (name: string, args: object, ms?: number) => Promise<Content[]>;
/** Where to: a place, a thing by its path, or what is seen at a spot of the whole screen, x and y from 0 to 1. So it does not matter how a phone with a notch counts. */
export type Goal = { to: number[] } | { path: string } | { x: number; y: number };
export interface View { right?: number; up?: number; zoom?: 'first_person' | 'close' | 'far' }
/** tight: only somebody thin fits through. noWay: there is no way on foot. gone: what happened to the player on the way. left: studs to go. */
export interface Walked { there: boolean; at: number[]; left: number; moved: number; seconds: number; late: boolean; noWay: boolean; stuck: number; tight: boolean; block?: string; gone?: string }
/** Why nobody walks: no body, dead, sits, held in place, nothing there (sky), no such thing, a thing without a place. */
export class CannotWalk extends Error { why: string; on: string; constructor(why: string, on = '') { super(`Cannot walk: ${why} ${on}`.trim()); this.why = why; this.on = on; } }
const said = (c: Content[]) => c.map((x) => x.type === 'text' ? x.text : '').join('\n');
async function run(use: Use, code: string, ask: object, seconds: number): Promise<string> {
  const t = said(await use('execute_luau', { datamodel_type: 'Client', code: code.replace('__ASK__', () => luaText(JSON.stringify(ask))), timeout: seconds + 10 }, (seconds + 20) * 1000));
  const no = /(?:^|[\n"])NO (\w+) ?([^\n"]*)/.exec(t); if (no) throw new CannotWalk(no[1], no[2].trim()); return t;
}
/** turn: the view turns to where the player walks, as people do it. */
export async function walkTo(use: Use, goal: Goal, o: { seconds: number; turn?: boolean }): Promise<Walked> {
  const t = await run(use, WALK, { ...goal, ...o }, o.seconds); try { return JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)); } catch { throw new Error(`Studio did not say where the player got to: ${t.slice(0, 300)}`); }
}
export const turnView = async (use: Use, view: View): Promise<void> => { await run(use, TURN, view, 5); };

const n = (x: number) => Math.round(x * 10) / 10, WHY: Record<string, (on: string) => string> = {
  body: () => 'The player has no character right now. It may still be loading, or the game has not spawned it yet.', dead: () => 'The player is dead. Wait until they are back.', sits: (on) => `The player sits${on ? ` in ${on}` : ''}. Get up first with studio_keys: Space.`,
  held: () => 'The game holds the player in place right now (anchored, or a WalkSpeed of 0), such as while a menu is open.', thing: () => 'There is no such thing in the game the player sees. Look for its path with studio_run on the Client. It may be too far away to be loaded.', place: () => 'That thing has no place in the world.',
};
/** For an agent that tests its work: where the player ended up, and why. */
export async function walkReport(use: Use, goal: Goal): Promise<string> {
  let w: Walked; try { w = await walkTo(use, goal, { seconds: 50 }); } catch (e) { if (e instanceof CannotWalk && WHY[e.why]) throw new Error(WHY[e.why](e.on)); throw e; }
  const at = `${w.at.map(n).join(', ')}`, tight = w.tight ? ' The way is narrow somewhere: Roblox finds none for a character of normal size, only for a thinner one. Players may catch on that spot too.' : '';
  if (w.there) return `Arrived: at ${at}, ${n(w.left)} studs from it, after ${n(w.seconds)} seconds.${w.stuck ? ` Got caught on something ${w.stuck === 1 ? 'once' : `${w.stuck} times`} on the way.` : ''}${tight}`;
  return `NOT there: stopped at ${at}, ${n(w.left)} studs short, after ${n(w.seconds)} seconds. ${w.gone ? `The player ${w.gone} on the way.` : w.noWay ? 'There is no way on foot, also not with a jump.' : w.late ? 'The time was over. Call it again to go on.' : `Got stuck ${w.stuck} times and gave up.`}${w.block ? ` In the way: ${w.block}.` : ''}${w.noWay ? ' If players should get there, that may be a fault of the map. If it is a door, open it the way a player does.' : ''}${tight}`;
}
