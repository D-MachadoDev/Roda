-- Mailbox for the local preview operator. This is not a production migration.
CREATE TABLE IF NOT EXISTS demo_auth_mail (
  id INTEGER PRIMARY KEY,
  recipient TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('login', 'recovery')),
  origin TEXT NOT NULL,
  token TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

DELETE FROM demo_auth_mail WHERE expires_at <= unixepoch();
