import { DatabaseSync } from 'node:sqlite';

export type Role = 'scripter' | 'modeler';
export type TaskStatus = 'queued' | 'running' | 'checking' | 'waiting' | 'review' | 'approved' | 'undone' | 'denied' | /** The game already did what was asked. */ 'unneeded' | 'stopped' | 'failed';
export interface Game { id: number; name: string; path: string; session_id: string | null; provider: string | null; created: number; /** Its page on Roblox, as JSON (server/roblox.ts). */ roblox: string | null; /** Where it came from and its backup, as JSON (server/importing.ts), when it existed before. */ imported?: string | null }
export interface Task {
  id: number; game_id: number; title: string; role: Role; brief: string; depends_on: string; status: TaskStatus;
  line: string; session_id: string | null; base: string | null; inbox: string; /** JSON list: what it hears with its next run, but does not start one for. */ notes: string; cost: number; shot: string | null;
  error: string | null; created: number; updated: number; run_ms: number; provider: string | null; styles: string; careful: number; check_cost: number;
  /** Id of the owner's own kind of agent that does it, or null for the standard Scripter or Modeler. */
  kind: string | null; /** Starts before the others that wait. */ urgent: number;
  /** Spots pictured before and after the work, as JSON (server/looking.ts). */ pictures: string | null;
  /** It films a trailer for the game's page, and what it filmed so far, as JSON (server/film.ts). */ trailer: number; film: string | null;
  /** It plays the game as somebody who knows nothing about it: how, as JSON (Play in server/player.ts). */ plays: string | null;
}
export interface Review { /** Sounds it brings, as a JSON list of HandedSound (server/sounds.ts). The page only hears that there are some. */ sounds?: string | null; /** What the Reviewer passed last, as JSON: Passed in engine.ts. */ checked?: string | null; /** Set when approved work that changed the same files was brought in: Joined as JSON. */ joined?: string | null;
  id: number; task_id: number; version: number; sha: string; base: string; summary: string; how_to_check: string;
  checks: string; status: 'pending' | 'approved' | 'undone' | 'denied' | 'changes' | 'replaced'; note: string | null; created: number; method: string | null; /** What a short summary leaves out. */ details: string | null;
  /** What the Reviewer said, and whether it was the Reviewer who sent this version back. */
  report: string | null; sent_back: number;
  /** The before and after pictures it was handed in with, as JSON. */ pictures: string | null;
  /** What the owner pasted along with the note, as a JSON list of names. */ note_pics: string | null;
  /** Large files outside the version history that it replaces, as JSON (server/leftout.ts). */ large: string | null;
}
export interface Question { id: number; game_id: number; task_id: number | null; question: string; options: string; answer: string | null; created: number; action: string | null }

export function openDb(file: string) {
  const db = new DatabaseSync(file);
  const fresh = !db.prepare(`SELECT 1 FROM sqlite_master WHERE name='usage'`).get();
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
  CREATE TABLE IF NOT EXISTS games(id INTEGER PRIMARY KEY, name TEXT, path TEXT, session_id TEXT, created INT);
  CREATE TABLE IF NOT EXISTS removed_games(id INTEGER PRIMARY KEY, name TEXT, path TEXT, row TEXT, removed INT);
  CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY, game_id INT, role TEXT, text TEXT, created INT);
  CREATE TABLE IF NOT EXISTS tasks(id INTEGER PRIMARY KEY AUTOINCREMENT, game_id INT, title TEXT, role TEXT, brief TEXT, depends_on TEXT DEFAULT '[]',
    status TEXT DEFAULT 'queued', line TEXT DEFAULT '', session_id TEXT, base TEXT, inbox TEXT DEFAULT '[]', cost REAL DEFAULT 0,
    shot TEXT, error TEXT, created INT, updated INT, run_ms INT DEFAULT 0);
  CREATE TABLE IF NOT EXISTS reviews(id INTEGER PRIMARY KEY, task_id INT, version INT, sha TEXT, base TEXT, summary TEXT, how_to_check TEXT,
    checks TEXT DEFAULT '[]', status TEXT DEFAULT 'pending', note TEXT, created INT);
  CREATE TABLE IF NOT EXISTS questions(id INTEGER PRIMARY KEY, game_id INT, task_id INT, question TEXT, options TEXT, answer TEXT, created INT);
  CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY, game_id INT, task_id INT, kind TEXT, text TEXT, image TEXT, created INT);
  CREATE INDEX IF NOT EXISTS events_task ON events(task_id, id);
  CREATE TABLE IF NOT EXISTS decisions(id INTEGER PRIMARY KEY, game_id INT, text TEXT, created INT);
  CREATE TABLE IF NOT EXISTS model_tags(game_id INT, name TEXT, tags TEXT, PRIMARY KEY(game_id, name));
  CREATE TABLE IF NOT EXISTS saved_changes(id INTEGER PRIMARY KEY, game_id INT, store TEXT, key TEXT, scope TEXT, old TEXT, revision TEXT, created INT);
  CREATE TABLE IF NOT EXISTS releases(game_id INTEGER PRIMARY KEY, plan TEXT, last TEXT);
  CREATE TABLE IF NOT EXISTS rule_changes(id INTEGER PRIMARY KEY, game_id INT, kind TEXT, changes TEXT, created INT, undone INT DEFAULT 0);
  CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
  CREATE TABLE IF NOT EXISTS usage(id INTEGER PRIMARY KEY, game_id INT, task_id INT, who TEXT, name TEXT, provider TEXT, model TEXT, effort TEXT, session TEXT,
    cost REAL, input INT DEFAULT 0, cached INT DEFAULT 0, output INT DEFAULT 0, ms INT DEFAULT 0, created INT);
  CREATE INDEX IF NOT EXISTS usage_session ON usage(session);
  CREATE TABLE IF NOT EXISTS told(session TEXT PRIMARY KEY, said TEXT, at INT);
  CREATE TABLE IF NOT EXISTS token_reads(session TEXT PRIMARY KEY, key TEXT, days TEXT);
  CREATE TABLE IF NOT EXISTS store_finds(id TEXT PRIMARY KEY, kind TEXT, name TEXT, creator TEXT, mark TEXT, parts INT, scripts INT, found INT);
  CREATE TABLE IF NOT EXISTS friend_talk(link INT, mine INT, uid TEXT, text TEXT, about TEXT, created INT, sent INT, read INT, heard INT, PRIMARY KEY(link, mine, uid));
  CREATE TABLE IF NOT EXISTS reminders(id INTEGER PRIMARY KEY, game_id INT, text TEXT, at INT, created INT, fired INT);
  CREATE TABLE IF NOT EXISTS trend_snaps(id INTEGER PRIMARY KEY, created INT, players TEXT);`);
  // Columns that came later, for databases made by an earlier version.
  for (const [table, name, type] of [['messages', 'pictures', `TEXT DEFAULT '[]'`], ['messages', 'page', 'INT'], ['usage', 'key', 'INT'], ['games', 'provider', 'TEXT'], ['games', 'imported', 'TEXT'], ['tasks', 'provider', 'TEXT'], ['tasks', 'styles', `TEXT DEFAULT '[]'`], ['tasks', 'notes', `TEXT DEFAULT '[]'`], ['tasks', 'careful', 'INT DEFAULT 0'], ['tasks', 'urgent', 'INT DEFAULT 0'], ['reviews', 'large', 'TEXT'], ['reviews', 'method', 'TEXT'], ['reviews', 'details', 'TEXT'], ['questions', 'action', 'TEXT'], ['tasks', 'check_cost', 'REAL DEFAULT 0'], ['reviews', 'report', 'TEXT'], ['reviews', 'sent_back', 'INT DEFAULT 0'], ['tasks', 'kind', 'TEXT'], ['games', 'roblox', 'TEXT'], ['games', 'unread', 'TEXT'], ['tasks', 'pictures', 'TEXT'], ['tasks', 'trailer', 'INT DEFAULT 0'], ['tasks', 'film', 'TEXT'], ['tasks', 'plays', 'TEXT'], ['reviews', 'pictures', 'TEXT'], ['reviews', 'note_pics', 'TEXT'], ['reviews', 'joined', 'TEXT'], ['reviews', 'checked', 'TEXT'], ['reviews', 'sounds', 'TEXT']])
    if (!db.prepare(`SELECT 1 FROM pragma_table_info('${table}') WHERE name='${name}'`).get()) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
  // Work from before usage was written down: only its price is known.
  if (fresh) db.exec(`INSERT INTO usage(game_id, task_id, who, name, provider, model, session, cost, ms, created) SELECT game_id, id, 'agent', CASE role WHEN 'modeler' THEN 'Modeler' ELSE 'Scripter' END, COALESCE(provider,'claude'), '', session_id, cost, run_ms, updated FROM tasks WHERE cost>0;
    INSERT INTO usage(game_id, task_id, who, name, provider, model, cost, created) SELECT game_id, id, 'reviewer', 'Reviewer', 'claude', '', check_cost, updated FROM tasks WHERE check_cost>0;`);
  const all = <T>(sql: string, ...p: any[]) => db.prepare(sql).all(...p) as T[];
  const get = <T>(sql: string, ...p: any[]) => db.prepare(sql).get(...p) as T | undefined;
  const run = (sql: string, ...p: any[]) => Number(db.prepare(sql).run(...p).lastInsertRowid);
  const update = (table: string, id: number, fields: Record<string, any>) => {
    const k = Object.keys(fields);
    db.prepare(`UPDATE ${table} SET ${k.map((x) => `${x}=?`).join(',')} WHERE id=?`).run(...k.map((x) => fields[x]), id);
  };
  return { all, get, run, update, close: () => db.close() };
}
export type Db = ReturnType<typeof openDb>;
/** Never the number of a game that was removed: its chat and tasks still have it. */
export const newGameId = (db: Db) => db.get<{ id: number }>('SELECT 1 + MAX(COALESCE((SELECT MAX(id) FROM games), 0), COALESCE((SELECT MAX(id) FROM removed_games), 0)) id')!.id;
export interface Removed { id: number; name: string; path: string; removed: number }
export const removedGames = (db: Db) => db.all<Removed>('SELECT id, name, path, removed FROM removed_games ORDER BY removed DESC');
