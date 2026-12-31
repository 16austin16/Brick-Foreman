import type { Db } from './db.ts';
// Reminders at a time: the orchestrator sets them for the owner. One that comes due while the app is closed shows when it opens again.
export interface Reminder { id: number; game_id: number; text: string; at: number; /** When it was shown; null: still to come. */ fired: number | null; name: string }
const LATE = 2 * 60_000, MOST = 50;
export const clock = (t: number) => new Date(t).toLocaleString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
/** "2027-01-02 17:00" on this PC's clock. */
export function timeOf(s: string): number {
  const m = /^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)$/.exec(s.trim()), d = m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : null;
  if (!m || !d || d.getMonth() !== +m[2] - 1 || d.getDate() !== +m[3] || +m[4] > 23 || +m[5] > 59) throw new Error(`"${s}" is not a time like 2027-01-02 17:00`); return d.getTime();
}
export function reminders(d: { db: Db; now?: () => number; /** Into the game's chat. */ say: (id: number, text: string) => void; /** A Windows notification. */ show: (title: string, text: string) => void; changed: () => void }) {
  const { db, now = Date.now } = d; let timer: NodeJS.Timeout | undefined;
  const all = (where: string, ...p: any[]) => db.all<Reminder>(`SELECT r.*, g.name FROM reminders r JOIN games g ON g.id=r.game_id WHERE ${where} ORDER BY r.at, r.id`, ...p);
  const coming = (game: number) => all('r.game_id=? AND r.fired IS NULL', game);
  function look() {
    const due = all('r.fired IS NULL AND r.at<=?', now());
    for (const r of due) { db.update('reminders', r.id, { fired: now() }); d.say(r.game_id, `Reminder: ${r.text}${now() - r.at > LATE ? `\n\nIt was set for ${clock(r.at)}, when the app was closed or this PC was asleep.` : ''}`); d.show(`Reminder: ${r.name}`, r.text); }
    if (due.length) d.changed();
  }
  return {
    look, coming, all: () => all('1'), start() { look(); timer = setInterval(look, 10_000); timer.unref(); }, stop() { clearInterval(timer); },
    set(game: number, text: string, at: number): Reminder {
      text = text.trim(); if (!text || text.length > 300) throw new Error('Say in 1 to 300 characters what it is about'); if (!Number.isSafeInteger(at) || at <= now()) throw new Error(`That time has already passed. It is ${clock(now())} now`); if (at > now() + 2 * 366 * 86_400_000) throw new Error('Choose a time within two years');
      if (coming(game).length >= MOST) throw new Error(`There are ${MOST} reminders already. Remove some first`); const id = db.run('INSERT INTO reminders(game_id, text, at, created) VALUES(?,?,?,?)', game, text, at, now()); d.changed(); return all('r.id=?', id)[0];
    },
    /** Takes it away, whether it was shown or not. */
    remove(id: number, game?: number) { const r = all('r.id=?', id)[0]; if (!r || (game !== undefined && r.game_id !== game)) throw new Error(`There is no reminder ${id}`); db.run('DELETE FROM reminders WHERE id=?', id); d.changed(); return r; },
    again(id: number, minutes: number) { const r = all('r.id=?', id)[0]; if (!r) throw new Error('This reminder is gone'); if (!Number.isInteger(minutes) || minutes < 1 || minutes > 10_080) throw new Error('Choose between a minute and a week'); db.update('reminders', id, { at: now() + minutes * 60_000, fired: null }); d.changed(); },
  };
}
export type Reminders = ReturnType<typeof reminders>;
