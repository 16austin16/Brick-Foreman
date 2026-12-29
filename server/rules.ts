// What is settled about a game: one short rule per line. The owner deletes them, and accepts or puts back a clean-up; the orchestrator adds and proposes.
import type { Db } from './db.ts';

export interface Rule { id: number; text: string; created: number }
/** `old` make way for `text`, or for nothing. */
export interface RuleEdit { old: Rule[]; text: string | null; why: string }
export interface RuleClash { rules: Rule[]; about: string }
export interface RulePlan { edits: RuleEdit[]; clashes: RuleClash[] }
type Done = { old: Rule[]; now: Rule | null }[];

export function openRules(db: Db) {
  const list = (game: number) => db.all<Rule>('SELECT id, text, created FROM decisions WHERE game_id=? ORDER BY created, id', game);
  const has = (r: Rule) => !!db.get('SELECT 1 FROM decisions WHERE id=? AND text=?', r.id, r.text); // a number can be used again after a delete
  const drop = (r: Rule) => db.run('DELETE FROM decisions WHERE id=?', r.id);
  const add = (game: number, text: string, created = Date.now()): Rule => ({ id: db.run('INSERT INTO decisions(game_id, text, created) VALUES(?,?,?)', game, text, created), text, created });
  const all = <T>(fn: () => T): T => { db.run('BEGIN'); try { const x = fn(); db.run('COMMIT'); return x; } catch (e) { db.run('ROLLBACK'); throw e; } };
  const note = (game: number, kind: 'deleted' | 'cleanup', done: Done) => db.run('INSERT INTO rule_changes(game_id, kind, changes, created) VALUES(?,?,?,?)', game, kind, JSON.stringify(done), Date.now());
  const last = (game: number) => db.get<{ id: number; changes: string; created: number }>(`SELECT * FROM rule_changes WHERE game_id=? AND kind='cleanup' AND undone=0 ORDER BY id DESC LIMIT 1`, game);
  return {
    list, add,
    remove: (game: number, rule: Rule) => all(() => { drop(rule); note(game, 'deleted', [{ old: [rule], now: null }]); }),
    /** Only what still stands as it did when it was proposed. Returns what was done and how many were not. */
    clean: (game: number, edits: RuleEdit[]) => all(() => {
      const ok = edits.filter((e) => e.old.every(has));
      const done: Done = ok.map((e) => { e.old.forEach(drop); return { old: e.old, now: e.text === null ? null : add(game, e.text, Math.max(...e.old.map((r) => r.created))) }; });
      if (done.length) note(game, 'cleanup', done); return { done, missed: edits.length - ok.length };
    }),
    /** The clean-up that can still be put back. */
    cleaned: (game: number) => { const c = last(game); return c ? { id: c.id, at: c.created, changes: (JSON.parse(c.changes) as Done).length } : null; },
    /** What the owner deleted afterwards stays deleted, and rules added since then stay. */
    back: (game: number, id: number) => all(() => {
      const c = last(game); if (!c || c.id !== id) return null; const done = (JSON.parse(c.changes) as Done).filter((x) => !x.now || has(x.now));
      for (const x of done) { if (x.now) drop(x.now); for (const r of x.old) if (db.get('SELECT 1 FROM decisions WHERE id=?', r.id)) add(game, r.text, r.created); else db.run('INSERT INTO decisions(id, game_id, text, created) VALUES(?,?,?,?)', r.id, game, r.text, r.created); }
      db.update('rule_changes', c.id, { undone: 1 }); return done;
    }),
    /** Rules that went away since then and did not come back. */
    dropped: (game: number, since: number) => {
      const now = new Set(list(game).map((r) => r.text)), out = new Set<string>();
      for (const c of db.all<{ changes: string }>('SELECT changes FROM rule_changes WHERE game_id=? AND created>=? AND undone=0 ORDER BY id', game, since)) for (const x of JSON.parse(c.changes) as Done) for (const r of x.old) if (!now.has(r.text)) out.add(r.text);
      return [...out];
    },
    /** Changes whenever the list does, for the copy kept in the library. */
    stamp: (game: number) => { const n = db.get<{ n: number }>('SELECT COUNT(*)+COALESCE(SUM(undone),0) n FROM rule_changes WHERE game_id=?', game)!.n; return `rules:${game}:${db.get<{ id: number }>('SELECT MAX(id) id FROM decisions WHERE game_id=?', game)!.id}${n ? `:${n}` : ''}`; },
  };
}
