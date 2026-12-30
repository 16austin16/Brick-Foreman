-- The name people type to share with somebody: GitHub's user name, or Discord's (not the name shown there, which many can have).
-- Discord accounts from before this have none until they sign in again.
ALTER TABLE users ADD COLUMN handle TEXT;
UPDATE users SET handle=name WHERE provider='github';
CREATE INDEX users_handle ON users(handle COLLATE NOCASE);
-- direct: for the people in sent only, never public. Its status is direct once it has arrived.
ALTER TABLE shares ADD COLUMN direct INTEGER NOT NULL DEFAULT 0;
CREATE TABLE sent (share_id TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), created INTEGER NOT NULL, PRIMARY KEY (share_id, user_id));
CREATE INDEX sent_user ON sent(user_id, created);
CREATE TABLE blocks (user_id INTEGER NOT NULL REFERENCES users(id), blocked INTEGER NOT NULL REFERENCES users(id), created INTEGER NOT NULL, PRIMARY KEY (user_id, blocked));
CREATE TABLE reports (share_id TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), note TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (share_id, user_id));
