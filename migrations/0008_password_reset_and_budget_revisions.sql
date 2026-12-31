ALTER TABLE orders ADD COLUMN budget_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE orders ADD COLUMN customer_email TEXT;

-- Outstanding codes issued before this migration cannot authorize a decision.
UPDATE budget_otp_challenges
SET invalidated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE consumed_at IS NULL AND invalidated_at IS NULL;

CREATE TABLE password_reset_tokens (
  id TEXT PRIMARY KEY,
  workshop_id TEXT NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX password_reset_workshop_created ON password_reset_tokens(workshop_id, created_at);

CREATE TABLE budget_revisions (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  base_version INTEGER NOT NULL,
  base_total_cop INTEGER NOT NULL,
  proposed_total_cop INTEGER NOT NULL,
  delta_cop INTEGER NOT NULL,
  reason TEXT NOT NULL,
  items_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected', 'superseded')),
  budget_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  decided_at TEXT,
  decision_note TEXT,
  approval_method TEXT,
  verified_at TEXT
);
CREATE INDEX budget_revision_order_created ON budget_revisions(order_id, created_at);
CREATE UNIQUE INDEX budget_revision_one_pending ON budget_revisions(order_id) WHERE status = 'pending';

ALTER TABLE budget_otp_challenges ADD COLUMN revision_id TEXT REFERENCES budget_revisions(id);
