// What two linked friends write to each other, also about one piece of work in a game they look at. It goes straight to the other app (friends.ts). While that
// is closed it waits here. What a friend writes is only shown: it reaches the orchestrator or an agent when the owner hands it on, never by itself.
import { randomUUID } from 'node:crypto';
import type { Db } from './db.ts';
import { UserError } from './engine.ts';
import type { Friends, Seen } from './friends.ts';

/** What something is about. own: it is in a game of the owner of this app. */
export interface About { own: boolean; game: number; gameName: string; task: number; title: string }
export interface Said { id: string; friend: number; mine: boolean; text: string; created: number; /** It arrived. Always true for what a friend wrote. */ sent: boolean; read: boolean; about: About | null }
export interface TalkPage { list: Said[]; /** Why something still waits, by friend. */ waits: Record<number, string> }

const LONGEST = 2000, KEPT = 1000, SHOWN = 300, A_MINUTE = 30;
const oneLine = (v: unknown, most: number) => String(v ?? '').slice(0, most * 4).replace(/[\s\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').trim().slice(0, most);
const words = (v: unknown) => (typeof v === 'string' ? v : '').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]+/g, '').trim(), whole = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;

export function friendTalk(d: { db: Db; friends: () => Friends; changed: () => void; note: (title: string, body: string) => void }) {
  const { db } = d, changes = () => db.get<{ n: number }>('SELECT changes() n')!.n, going = new Set<number>(), waits = new Map<number, string>(), linked = () => d.friends().info().friends.filter((f) => f.state === 'linked');
  const mineAt = (game: number, task: number) => db.get<{ gameName: string; title: string }>('SELECT g.name gameName, t.title FROM tasks t JOIN games g ON g.id=t.game_id WHERE t.id=? AND g.id=?', task, game);
  const read = (r: any): Said => ({ id: r.uid, friend: r.link, mine: !!r.mine, text: r.text, created: r.created, sent: !!r.sent, read: !!r.read, about: r.about ? JSON.parse(r.about) : null });
  /** Hands over what waits for one friend, in order. What does not arrive stays. */
  async function flush(friend: number) {
    if (going.has(friend)) return; going.add(friend);
    try {
      for (;;) {
        if (!linked().find((f) => f.id === friend)?.here) return; const next = db.get<any>('SELECT * FROM friend_talk WHERE link=? AND mine=1 AND sent=0 ORDER BY created, rowid LIMIT 1', friend); if (!next) { if (waits.delete(friend)) d.changed(); return; } const s = read(next);
        try { await d.friends().ask(friend, 'say', { id: s.id, text: s.text, created: s.created, about: s.about && { ...s.about, own: !s.about.own } }); } catch (e: any) { const why = oneLine(e?.message, 300); if (waits.get(friend) !== why) { waits.set(friend, why); d.changed(); } return; }
        db.run('UPDATE friend_talk SET sent=1 WHERE link=? AND mine=1 AND uid=?', friend, s.id); d.changed();
      }
    } finally { going.delete(friend); }
  }
  const keep = (friend: number, mine: 0 | 1, id: string, text: string, about: About | null, created: number) => { db.run('INSERT OR IGNORE INTO friend_talk(link, mine, uid, text, about, created, sent, read) VALUES(?, ?, ?, ?, ?, ?, ?, ?)', friend, mine, id, text, about && JSON.stringify(about), created, mine ? 0 : 1, mine); const n = changes(); db.run('DELETE FROM friend_talk WHERE link=? AND rowid NOT IN (SELECT rowid FROM friend_talk WHERE link=? ORDER BY rowid DESC LIMIT ?)', friend, friend, KEPT); return n > 0; };
  return {
    page(): TalkPage { return { list: linked().flatMap((f) => db.all<any>('SELECT * FROM friend_talk WHERE link=? ORDER BY rowid DESC LIMIT ?', f.id, SHOWN).reverse().map(read)), waits: Object.fromEntries(waits) }; },
    /** From the owner to a friend. */
    say(friend: number, text: unknown, about: any) {
      if (!linked().some((f) => f.id === friend)) throw new UserError('You are not linked with this friend.'); const t = words(text); if (!t) throw new UserError('Write something first.'); if (t.length > LONGEST) throw new UserError(`At most ${LONGEST} letters at once.`);
      let at: About | null = null; if (about && whole(about.game) && whole(about.task)) { const own = about.own === true, m = own ? mineAt(about.game, about.task) : { gameName: oneLine(about.gameName, 80), title: oneLine(about.title, 200) }; if (m) at = { own, game: about.game, task: about.task, ...m }; }
      keep(friend, 1, randomUUID(), t, at, Date.now()); d.changed(); void flush(friend);
    },
    /** From a friend's app. Only about work in a game they may see; the names of it are the ones here. */
    hear(who: Seen, b: any) {
      const text = words(b?.text).slice(0, LONGEST), id = typeof b?.id === 'string' && /^[\da-f-]{36}$/.test(b.id) ? b.id : null, f = linked().find((x) => x.id === who.link); if (!text || !id || !f) throw new UserError('This message could not be read.');
      if (db.get('SELECT 1 FROM friend_talk WHERE link=? AND mine=0 AND uid=?', who.link, id)) return {}; // it came twice, because the answer got lost
      const now = Date.now(); if (db.get<{ n: number }>('SELECT COUNT(*) n FROM friend_talk WHERE link=? AND mine=0 AND heard>?', who.link, now - 60_000)!.n >= A_MINUTE) throw new UserError('That is a lot at once. The rest arrives in a minute.');
      const a = b.about; let at: About | null = null;
      if (a && whole(a.game) && whole(a.task)) { if (a.own === true) { const m = who.games().includes(a.game) ? mineAt(a.game, a.task) : undefined; if (m) at = { own: true, game: a.game, task: a.task, ...m }; } else at = { own: false, game: a.game, task: a.task, gameName: oneLine(a.gameName, 80) || 'Their game', title: oneLine(a.title, 200) || 'Their work' }; }
      if (keep(who.link, 0, id, text, at, Number.isFinite(b.created) ? Math.min(now, Math.max(now - 30 * 864e5, b.created)) : now)) { db.run('UPDATE friend_talk SET heard=? WHERE link=? AND mine=0 AND uid=?', now, who.link, id); d.changed(); d.note(at ? `${f.name} wrote about "${at.title}"` : `${f.name} wrote to you`, oneLine(text, 160)); }
      return {};
    },
    /** The owner saw these. */
    read(friend: number) { db.run('UPDATE friend_talk SET read=1 WHERE link=? AND mine=0 AND read=0', friend); if (changes()) d.changed(); },
    flush() { for (const f of linked()) if (f.here) void flush(f.id); },
    forget(friend: number) { db.run('DELETE FROM friend_talk WHERE link=?', friend); waits.delete(friend); },
  };
}
