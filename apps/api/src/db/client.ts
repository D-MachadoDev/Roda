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
