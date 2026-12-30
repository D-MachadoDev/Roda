import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

export const DEFAULT_DATABASE_PATH = "./data/roda.db";

export interface LocalDatabase {
  sqlite: DatabaseSync;
  path: string;
  close: () => void;
}

// Esquema inicial de talleres y sesiones alineado al contrato base.
const SCHEMA_SQL = `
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
    version INTEGER NOT NULL DEFAULT 1,
    budget_decision TEXT,
    budget_customer_note TEXT,
    budget_decision_at TEXT,
    budget_approval_method TEXT,
    budget_approval_hash TEXT,
    budget_verified_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_orders_workshop_updated
    ON orders(workshop_id, updated_at);

  CREATE INDEX IF NOT EXISTS idx_orders_public_token
    ON orders(public_token);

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

  CREATE TABLE IF NOT EXISTS order_status_events (
    id TEXT PRIMARY KEY NOT NULL,
    order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    status TEXT NOT NULL,
    note TEXT,
    client_request_id TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_order_status_events_order
    ON order_status_events(order_id);

  CREATE UNIQUE INDEX IF NOT EXISTS idx_order_status_events_order_request
    ON order_status_events(order_id, client_request_id)
    WHERE client_request_id IS NOT NULL;

  CREATE TABLE IF NOT EXISTS order_creation_attempts (
    workshop_id TEXT NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
    attempt_key TEXT NOT NULL,
    order_id TEXT NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
    payload_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (workshop_id, attempt_key)
  );
`;

export function initDatabase(sqlite: DatabaseSync): void {
  sqlite.exec("BEGIN IMMEDIATE");
  try {
    sqlite.exec(SCHEMA_SQL);
    sqlite.exec("COMMIT");
  } catch (error) {
    sqlite.exec("ROLLBACK");
    throw error;
  }
}

export function openDatabase(dbPath?: string): LocalDatabase {
  const configured = (dbPath ?? process.env.DATABASE_PATH)?.trim() || DEFAULT_DATABASE_PATH;
  const resolvedPath = configured === ":memory:" ? configured : resolve(configured);

  if (resolvedPath !== ":memory:") {
    mkdirSync(dirname(resolvedPath), { recursive: true });
  }

  const sqlite = new DatabaseSync(resolvedPath);
  try {
    sqlite.exec("PRAGMA busy_timeout = 1000;");
    sqlite.exec("PRAGMA foreign_keys = ON;");
    if (resolvedPath !== ":memory:") {
      sqlite.exec("PRAGMA journal_mode = WAL;");
    }
    initDatabase(sqlite);
  } catch (error) {
    sqlite.close();
    throw error;
  }

  let closed = false;
  return {
    sqlite,
    path: resolvedPath,
    close: () => {
      if (closed) {
        return;
      }
      closed = true;
      sqlite.close();
    },
  };
}
