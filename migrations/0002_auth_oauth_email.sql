-- OrdenTaller additive auth migration: Google OAuth, email link tokens, and workshop onboarding

ALTER TABLE workshops ADD COLUMN auth_provider TEXT NOT NULL DEFAULT 'password';
ALTER TABLE workshops ADD COLUMN google_sub TEXT;
ALTER TABLE workshops ADD COLUMN email_verified_at TEXT;
ALTER TABLE workshops ADD COLUMN phone TEXT;
ALTER TABLE workshops ADD COLUMN city TEXT;
ALTER TABLE workshops ADD COLUMN workshop_type TEXT;
ALTER TABLE workshops ADD COLUMN onboarding_completed_at TEXT;

UPDATE workshops
SET onboarding_completed_at = created_at
WHERE onboarding_completed_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_workshops_google_sub
  ON workshops(google_sub)
  WHERE google_sub IS NOT NULL;

CREATE TABLE IF NOT EXISTS email_auth_tokens (
  id TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  purpose TEXT NOT NULL CHECK (purpose IN ('magic_login', 'verify_email')),
  workshop_name TEXT,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_email_auth_tokens_email_created
  ON email_auth_tokens(email, created_at);
