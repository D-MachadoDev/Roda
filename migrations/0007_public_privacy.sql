ALTER TABLE order_photos ADD COLUMN visible_to_customer INTEGER NOT NULL DEFAULT 0
  CHECK (visible_to_customer IN (0, 1));

ALTER TABLE budget_otp_challenges ADD COLUMN queue_confirmed_at TEXT;
