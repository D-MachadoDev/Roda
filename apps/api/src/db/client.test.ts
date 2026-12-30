import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { initDatabase, openDatabase } from "./client.js";

const tempDirs: string[] = [];

function makeTempDbPath(): string {
  const dir = mkdtempSync(join(tmpdir(), "roda-db-test-"));
  tempDirs.push(dir);
  return join(dir, "roda.db");
}

const sampleWorkshop = {
  id: "ws-demo-1",
  workshopName: "Taller Demo",
  email: "taller@demo.test",
  passwordHash: "scrypt$synthetic-hash",
  createdAt: "2026-12-29T18:00:00.000Z",
};

const sampleSession = {
  id: "sess-demo-1",
  workshopId: sampleWorkshop.id,
  tokenHash: "sha256-synthetic-token-1",
  expiresAt: "2027-01-05T18:00:00.000Z",
  createdAt: "2026-12-29T18:00:00.000Z",
};

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("openDatabase", () => {
  it("creates workshops, sessions, and index idempotently and persists across reopen", () => {
    const dbPath = makeTempDbPath();

    const first = openDatabase(dbPath);
    try {
      initDatabase(first.sqlite);

      first.sqlite
        .prepare(
          "INSERT INTO workshops (id, workshop_name, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)",
        )
        .run(
          sampleWorkshop.id,
          sampleWorkshop.workshopName,
          sampleWorkshop.email,
          sampleWorkshop.passwordHash,
          sampleWorkshop.createdAt,
        );
      first.sqlite
        .prepare(
          "INSERT INTO sessions (id, workshop_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)",
        )
        .run(
          sampleSession.id,
          sampleSession.workshopId,
          sampleSession.tokenHash,
          sampleSession.expiresAt,
          sampleSession.createdAt,
        );

      const indexes = first.sqlite.prepare("PRAGMA index_list(sessions)").all() as Array<{
        name: string;
      }>;
      expect(indexes.some((idx) => idx.name === "idx_sessions_workshop")).toBe(true);
    } finally {
      first.close();
      first.close();
    }

    const reopened = openDatabase(dbPath);
    try {
      const workshop = reopened.sqlite
        .prepare("SELECT id, email FROM workshops WHERE id = ?")
        .get(sampleWorkshop.id) as { id: string; email: string } | undefined;
      const session = reopened.sqlite
        .prepare("SELECT id, workshop_id FROM sessions WHERE id = ?")
        .get(sampleSession.id) as { id: string; workshop_id: string } | undefined;

      expect(workshop).toEqual({ id: sampleWorkshop.id, email: sampleWorkshop.email });
      expect(session).toEqual({ id: sampleSession.id, workshop_id: sampleWorkshop.id });
    } finally {
      reopened.close();
    }
  });

  it("enforces uniqueness on workshop email and session token_hash", () => {
    const dbPath = makeTempDbPath();
    const database = openDatabase(dbPath);
    try {
      const insertWorkshop = database.sqlite.prepare(
        "INSERT INTO workshops (id, workshop_name, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)",
      );
      insertWorkshop.run(
        sampleWorkshop.id,
        sampleWorkshop.workshopName,
        sampleWorkshop.email,
        sampleWorkshop.passwordHash,
        sampleWorkshop.createdAt,
      );

      expect(() =>
        insertWorkshop.run(
          "ws-demo-2",
          "Otro Taller",
          sampleWorkshop.email,
          "scrypt$other",
          sampleWorkshop.createdAt,
        ),
      ).toThrow(/UNIQUE/i);

      const insertSession = database.sqlite.prepare(
        "INSERT INTO sessions (id, workshop_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)",
      );
      insertSession.run(
        sampleSession.id,
        sampleWorkshop.id,
        sampleSession.tokenHash,
        sampleSession.expiresAt,
        sampleSession.createdAt,
      );

      expect(() =>
        insertSession.run(
          "sess-demo-2",
          sampleWorkshop.id,
          sampleSession.tokenHash,
          sampleSession.expiresAt,
          sampleSession.createdAt,
        ),
      ).toThrow(/UNIQUE/i);
    } finally {
      database.close();
    }
  });

  it("enforces foreign key integrity and cascades session deletion with workshop", () => {
    const dbPath = makeTempDbPath();
    const database = openDatabase(dbPath);
    try {
      expect(() =>
        database.sqlite
          .prepare(
            "INSERT INTO sessions (id, workshop_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)",
          )
          .run(
            "sess-orphan",
            "ws-missing",
            "sha256-orphan",
            sampleSession.expiresAt,
            sampleSession.createdAt,
          ),
      ).toThrow(/FOREIGN KEY/i);

      database.sqlite
        .prepare(
          "INSERT INTO workshops (id, workshop_name, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)",
        )
        .run(
          sampleWorkshop.id,
          sampleWorkshop.workshopName,
          sampleWorkshop.email,
          sampleWorkshop.passwordHash,
          sampleWorkshop.createdAt,
        );
      database.sqlite
        .prepare(
          "INSERT INTO sessions (id, workshop_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)",
        )
        .run(
          sampleSession.id,
          sampleWorkshop.id,
          sampleSession.tokenHash,
          sampleSession.expiresAt,
          sampleSession.createdAt,
        );

      database.sqlite.prepare("DELETE FROM workshops WHERE id = ?").run(sampleWorkshop.id);

      const remaining = database.sqlite
        .prepare("SELECT COUNT(*) AS count FROM sessions WHERE workshop_id = ?")
        .get(sampleWorkshop.id) as { count: number };
      expect(remaining.count).toBe(0);
    } finally {
      database.close();
    }
  });

  it("migrates an existing workshops/sessions DB idempotently without losing data and enforces order cascades", () => {
    const dbPath = makeTempDbPath();

    // Simulate a pre-existing DB created before orders/budget tables existed.
    const legacy = new DatabaseSync(dbPath);
    try {
      legacy.exec(`
        PRAGMA foreign_keys = ON;
        CREATE TABLE workshops (
          id TEXT PRIMARY KEY NOT NULL,
          workshop_name TEXT NOT NULL,
          email TEXT NOT NULL UNIQUE,
          password_hash TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE TABLE sessions (
          id TEXT PRIMARY KEY NOT NULL,
          workshop_id TEXT NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
          token_hash TEXT NOT NULL UNIQUE,
          expires_at TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
      `);
      legacy
        .prepare(
          "INSERT INTO workshops (id, workshop_name, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)",
        )
        .run(
          sampleWorkshop.id,
          sampleWorkshop.workshopName,
          sampleWorkshop.email,
          sampleWorkshop.passwordHash,
          sampleWorkshop.createdAt,
        );
      legacy
        .prepare(
          "INSERT INTO sessions (id, workshop_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)",
        )
        .run(
          sampleSession.id,
          sampleWorkshop.id,
          sampleSession.tokenHash,
          sampleSession.expiresAt,
          sampleSession.createdAt,
        );
    } finally {
      legacy.close();
    }

    const database = openDatabase(dbPath);
    try {
      initDatabase(database.sqlite);

      // Existing rows are preserved.
      expect(
        database.sqlite.prepare("SELECT id FROM workshops WHERE id = ?").get(sampleWorkshop.id),
      ).toEqual({ id: sampleWorkshop.id });
      expect(
        database.sqlite.prepare("SELECT id FROM sessions WHERE id = ?").get(sampleSession.id),
      ).toEqual({ id: sampleSession.id });

      // Insert order, budget item, and status event.
      database.sqlite
        .prepare(
          `INSERT INTO orders (
            id, workshop_id, public_token, customer_name, customer_phone,
            equipment_label, plate_or_serial, problem_description, status,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          "OT-DEMO1",
          sampleWorkshop.id,
          "tok-public-1",
          "Ana Demo",
          "+573000000000",
          "Portátil Demo",
          "SER-123",
          "No enciende",
          "received",
          sampleWorkshop.createdAt,
          sampleWorkshop.createdAt,
        );

      database.sqlite
        .prepare(
          "INSERT INTO budget_items (id, order_id, description, quantity, unit_price_cop, position) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .run("bi-1", "OT-DEMO1", "Revisión inicial", 1, 0, 0);

      database.sqlite
        .prepare(
          "INSERT INTO order_status_events (id, order_id, status, note, created_at) VALUES (?, ?, ?, ?, ?)",
        )
        .run("ev-1", "OT-DEMO1", "received", "Orden registrada.", sampleWorkshop.createdAt);

      // Foreign key prevents orphan budget items.
      expect(() =>
        database.sqlite
          .prepare(
            "INSERT INTO budget_items (id, order_id, description, quantity, unit_price_cop, position) VALUES (?, ?, ?, ?, ?, ?)",
          )
          .run("bi-orphan", "OT-MISSING", "Item", 1, 1000, 0),
      ).toThrow(/FOREIGN KEY/i);

      // Deleting workshop cascades to orders, budget items, and status events.
      database.sqlite.prepare("DELETE FROM workshops WHERE id = ?").run(sampleWorkshop.id);
      for (const table of ["orders", "budget_items", "order_status_events"]) {
        const row = database.sqlite.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as {
          count: number;
        };
        expect(row.count).toBe(0);
      }
    } finally {
      database.close();
    }
  });
});
