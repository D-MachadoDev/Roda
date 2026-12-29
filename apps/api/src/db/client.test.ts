import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
});
