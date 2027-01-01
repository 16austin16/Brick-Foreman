-- Two people whose apps may look at each other's games. a asked, b said yes: until then b_key is empty.
-- The keys are the public halves of what each app keeps to itself; with them the two lock what they send each other.
CREATE TABLE links (id INTEGER PRIMARY KEY AUTOINCREMENT, a INTEGER NOT NULL REFERENCES users(id), b INTEGER NOT NULL REFERENCES users(id), a_key TEXT NOT NULL, b_key TEXT, created INTEGER NOT NULL, accepted INTEGER);
CREATE UNIQUE INDEX links_pair ON links(min(a, b), max(a, b));
CREATE INDEX links_a ON links(a);
CREATE INDEX links_b ON links(b);
