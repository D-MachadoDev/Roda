-- Add SMS-verified budget approval metadata on orders and OTP challenge table

ALTER TABLE orders ADD COLUMN budget_approval_method TEXT;
ALTER TABLE orders ADD COLUMN budget_approval_hash TEXT;
ALTER TABLE orders ADD COLUMN budget_verified_at TEXT;

CREATE INDEX IF NOT EXISTS idx_orders_public_token
  ON orders(public_token);

CREATE TABLE IF NOT EXISTS budget_otp_challenges (
  id TEXT PRIMARY KEY NOT NULL,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  decision TEXT NOT NULL,
  budget_hash TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  resend_available_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  consumed_at TEXT,
  invalidated_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_budget_otp_order_created
  ON budget_otp_challenges(order_id, created_at);
