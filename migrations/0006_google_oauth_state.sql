CREATE TABLE google_oauth_states (
  state_hash TEXT PRIMARY KEY NOT NULL,
  browser_hash TEXT NOT NULL,
  code_verifier TEXT NOT NULL,
  intent TEXT NOT NULL CHECK (intent IN ('login', 'register')),
  expires_at TEXT NOT NULL
);

CREATE INDEX idx_google_oauth_states_expires ON google_oauth_states(expires_at);
