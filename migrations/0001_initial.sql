-- OrdenTaller initial schema for Cloudflare D1 (SQLite)

CREATE TABLE IF NOT EXISTS workshops (
  id TEXT PRIMARY KEY NOT NULL,
  workshop_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY NOT NULL,
  workshop_id TEXT NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_workshop
  ON sessions(workshop_id);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY NOT NULL,
  workshop_id TEXT NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
  public_token TEXT NOT NULL UNIQUE,
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  equipment_label TEXT NOT NULL,
  plate_or_serial TEXT,
  problem_description TEXT NOT NULL,
  status TEXT NOT NULL,
  budget_decision TEXT,
  budget_customer_note TEXT,
  budget_decision_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_orders_workshop_updated
  ON orders(workshop_id, updated_at);

CREATE TABLE IF NOT EXISTS order_creation_attempts (
  workshop_id TEXT NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
  attempt_key TEXT NOT NULL,
  order_id TEXT NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
  payload_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (workshop_id, attempt_key)
);

CREATE TABLE IF NOT EXISTS budget_items (
  id TEXT PRIMARY KEY NOT NULL,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  description TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  unit_price_cop INTEGER NOT NULL,
  position INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_budget_items_order
  ON budget_items(order_id);

CREATE TABLE IF NOT EXISTS order_photos (
  id TEXT PRIMARY KEY NOT NULL,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  filename TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL,
  caption TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_order_photos_order
  ON order_photos(order_id);

CREATE TABLE IF NOT EXISTS order_status_events (
  id TEXT PRIMARY KEY NOT NULL,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_order_status_events_order
  ON order_status_events(order_id);
