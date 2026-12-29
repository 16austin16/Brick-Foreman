-- status: uploading, pending (waits for an admin), approved, denied, removed (by an admin, after it was approved)
CREATE TABLE shares (id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), ref TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, about TEXT NOT NULL, guide TEXT NOT NULL, extra TEXT NOT NULL,
  files TEXT NOT NULL, bytes INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'uploading', note TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL, decided INTEGER, decided_by INTEGER REFERENCES users(id));
CREATE INDEX shares_status ON shares(status, created);
CREATE INDEX shares_user ON shares(user_id, created);
