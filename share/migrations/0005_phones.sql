-- Phones that are signed in to the phone page. Apart from the passes of the app, so that a phone's sign-in can never share or approve anything.
CREATE TABLE phones (hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), created INTEGER NOT NULL, expires INTEGER NOT NULL);
CREATE INDEX phones_user ON phones(user_id);
