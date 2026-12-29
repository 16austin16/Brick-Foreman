CREATE TABLE users (id INTEGER PRIMARY KEY, provider TEXT NOT NULL, provider_id TEXT NOT NULL, name TEXT NOT NULL, banned INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, UNIQUE (provider, provider_id));
-- Only fingerprints of codes and passes are kept, so this table alone lets nobody in.
CREATE TABLE codes (hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), challenge TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE sessions (hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), created INTEGER NOT NULL, expires INTEGER NOT NULL);
CREATE INDEX sessions_user ON sessions(user_id);
