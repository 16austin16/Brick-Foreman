import type { Db } from './db.ts';
import { restartNote } from './restartnote.ts';
// An update that goes out by itself at a time the owner chose: publish, then restart the servers.
// It only runs while the app is open. What was missed is never made up for later, so nothing goes live at a time nobody expects.
export interface Release { at: number; publish: boolean; restart: 'no' | 'old' | 'all'; /** So long players may finish, 0: at once. */ minutes: number; /** For the players, when they get time to finish. */ message?: string; /** Again after so many days, 0: once. */ every: 0 | 1 | 7; /** The place file on this PC goes out, although the owner builds the game in its place on Roblox. */ here?: true }
export interface Releases { plan: Release | null; last: { at: number; ok: boolean; text: string } | null }
const LATE = 15 * 60_000;
/** The same time of day so many days later, also when the clocks change in between. */
const later = (at: number, days: number) => { const d = new Date(at); d.setDate(d.getDate() + days); return d.getTime(); };
export function releases(d: { db: Db; now?: () => number; /** Why this could not be done now, empty: it can. */ hinders: (id: number, publish: boolean, here: boolean) => string; busy: (id: number) => boolean; /** Something new was approved or saved since it was last published. */ fresh: (id: number, here: boolean) => Promise<boolean>;
  /** was: players had that version already. */ publish: (id: number, here: boolean) => Promise<{ version: number; was: boolean }>; restart: (id: number, o: { all: boolean; minutes: number; message?: string }) => Promise<void>; say: (id: number, text: string) => void; changed: () => void }) {
  const { now = Date.now } = d, running = new Set<number>(); let timer: NodeJS.Timeout | undefined;
  const get = (id: number): Releases => { const r = d.db.get<{ plan: string | null; last: string | null }>('SELECT plan, last FROM releases WHERE game_id=?', id); return { plan: r?.plan ? JSON.parse(r.plan) : null, last: r?.last ? JSON.parse(r.last) : null }; };
  const put = (id: number, r: Releases) => { d.db.run('INSERT INTO releases(game_id, plan, last) VALUES(?,?,?) ON CONFLICT(game_id) DO UPDATE SET plan=excluded.plan, last=excluded.last', id, r.plan && JSON.stringify(r.plan), r.last && JSON.stringify(r.last)); d.changed(); };
  const all = () => d.db.all<{ game_id: number }>('SELECT r.game_id FROM releases r JOIN games g ON g.id=r.game_id WHERE r.plan IS NOT NULL').map((r) => ({ id: r.game_id, plan: get(r.game_id).plan! }));
  const done = (id: number, ok: boolean, text: string) => { put(id, { ...get(id), last: { at: now(), ok, text } }); d.say(id, text); };
  async function run(id: number, p: Release) {
    if (running.has(id)) return; const late = now() - p.at > LATE; if (!late && d.busy(id)) return; // something is being sent: right after it
    running.add(id);
    try {
      let next = p.every ? later(p.at, p.every) : 0; while (next && next <= now()) next = later(next, p.every); put(id, { ...get(id), plan: next ? { ...p, at: next } : null }); // first, so that it can never happen twice
      const time = new Date(p.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }), what = p.publish ? 'update' : 'restart';
      if (late) return done(id, false, `The ${what} planned for ${time} did not happen, because the app was closed or this PC was off or asleep. Nothing was changed on Roblox.`);
      let fresh = true; if (p.publish && p.every) try { fresh = await d.fresh(id, !!p.here); } catch (e: any) { return done(id, false, `The update planned for ${time} was not published: ${e.message}${p.restart === 'no' ? '' : ' The servers were not restarted.'}`); }
      if (!fresh) return done(id, true, `The update planned for ${time} was skipped, because nothing changed since you last published.`);
      let said = ''; if (p.publish) { try { const v = await d.publish(id, !!p.here); said = v.was ? `Players already had version ${v.version}, the last one saved, so nothing had to be published.` : `The planned update is live${v.version ? ` as version ${v.version}` : ''}.`; } catch (e: any) { return done(id, false, `The update planned for ${time} was not published: ${e.message}${p.restart === 'no' ? '' : ' The servers were not restarted.'}`); } }
      if (p.restart !== 'no') try { await d.restart(id, { all: p.restart === 'all', minutes: p.minutes, message: p.message }); said += `${said ? ' ' : ''}Roblox is restarting the servers${p.minutes ? `, and players have up to ${p.minutes} ${p.minutes === 1 ? 'minute' : 'minutes'} to finish` : ''}.`; } catch (e: any) { return done(id, false, `${said ? `${said} But the` : 'The'} servers were not restarted: ${e.message}`); }
      done(id, true, said);
    } finally { running.delete(id); d.changed(); }
  }
  const look = () => { for (const { id, plan } of all()) if (plan.at <= now()) void run(id, plan).catch((e) => console.error('A planned update went wrong:', e)); };
  return {
    get, look, start() { look(); timer = setInterval(look, 10_000); timer.unref(); }, stop() { clearInterval(timer); }, busy: () => running.size > 0,
    /** When the next one is. */ next: (): number | null => all().reduce<number | null>((a, x) => a === null || x.plan.at < a ? x.plan.at : a, null),
    set(id: number, b: any) {
      const p: Release = { at: b?.at, publish: b?.publish === true, restart: b?.restart, minutes: b?.minutes, every: b?.every, ...(b?.publish === true && b?.here === true ? { here: true as const } : {}) };
      if (!['no', 'old', 'all'].includes(p.restart) || ![0, 1, 7].includes(p.every)) throw new Error('Choose what should happen'); if (!p.publish && p.restart === 'no') throw new Error('Choose to publish, to restart, or both');
      if (p.restart === 'no') p.minutes = 0; if (!Number.isInteger(p.minutes) || p.minutes < 0 || p.minutes > 60) throw new Error('Choose between 1 and 60 minutes');
      const note = p.minutes ? restartNote(b?.message) : ''; if (note) p.message = note;
      if (!Number.isSafeInteger(p.at) || p.at <= now()) throw new Error('Choose a time that is still to come'); if (p.at > now() + 366 * 86_400_000) throw new Error('Choose a time within a year');
      const no = d.hinders(id, p.publish, !!p.here); if (no) throw new Error(no); put(id, { ...get(id), plan: p });
    },
    cancel(id: number) { put(id, { ...get(id), plan: null }); },
  };
}
