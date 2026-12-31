import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync, type SupportedValueType } from "node:sqlite";
import type { D1Database, D1PreparedStatement, D1Result } from "../../worker/src/env.js";

function sqliteValue(value: unknown): SupportedValueType {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "bigint" ||
    value instanceof Uint8Array
  ) {
    return value;
  }
  throw new TypeError("Unsupported SQLite binding.");
}

class SqliteStatement implements D1PreparedStatement {
  constructor(
    readonly database: DatabaseSync,
    private readonly query: string,
    private readonly values: SupportedValueType[] = [],
  ) {}

  bind(...values: unknown[]) {
    return new SqliteStatement(this.database, this.query, values.map(sqliteValue));
  }

  async first<T = Record<string, unknown>>(column?: string): Promise<T | null> {
    const row = this.database.prepare(this.query).get(...this.values) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    if (column === undefined) return row as T;
    if (!Object.hasOwn(row, column)) throw new Error("SQLite result column not found.");
    return row[column] as T;
  }

  async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    return this.collect<T>();
  }

  async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    const result = this.database.prepare(this.query).run(...this.values);
    return {
      results: [],
      success: true,
      meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) },
    };
  }

  collect<T>(): D1Result<T> {
    // SELECT reports the last write's changes() too, so compare the connection total.
    const counters = this.database.prepare("SELECT total_changes() AS total, changes() AS changed");
    const before = counters.get() as { total: number };
    const results = this.database.prepare(this.query).all(...this.values) as T[];
    const after = counters.get() as { total: number; changed: number };
    return {
      results,
      success: true,
      meta: { changes: before.total === after.total ? 0 : after.changed },
    };
  }
}

function transaction<T>(database: DatabaseSync, run: () => T): T {
  database.exec("BEGIN IMMEDIATE");
  try {
    const result = run();
    database.exec("COMMIT");
    return result;
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}

export class LocalSqlite implements D1Database {
  private readonly database: DatabaseSync;

  constructor(filename: string, migrations: string) {
    this.database = new DatabaseSync(filename, { enableForeignKeyConstraints: true });
    try {
      this.database.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL");
      transaction(this.database, () => {
        this.database.exec(
          "CREATE TABLE IF NOT EXISTS local_schema_migrations (name TEXT PRIMARY KEY)",
        );
        const applied = this.database.prepare(
          "SELECT 1 FROM local_schema_migrations WHERE name = ?",
        );
        const record = this.database.prepare(
          "INSERT INTO local_schema_migrations (name) VALUES (?)",
        );
        for (const name of readdirSync(migrations)
          .filter((file) => /^\d{4}_.+\.sql$/.test(file))
          .sort()) {
          if (applied.get(name)) continue;
          this.database.exec(readFileSync(join(migrations, name), "utf8"));
          record.run(name);
        }
      });
    } catch (error) {
      this.database.close();
      throw error;
    }
  }

  prepare(query: string) {
    return new SqliteStatement(this.database, query);
  }

  async batch<T = Record<string, unknown>>(
    statements: D1PreparedStatement[],
  ): Promise<D1Result<T>[]> {
    return transaction(this.database, () =>
      statements.map((statement) => {
        if (!(statement instanceof SqliteStatement) || statement.database !== this.database) {
          throw new TypeError("Statement belongs to another database.");
        }
        return statement.collect<T>();
      }),
    );
  }

  close() {
    this.database.close();
  }
}
