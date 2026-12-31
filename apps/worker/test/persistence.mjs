import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const queries = [
  "SELECT id, email, password_hash, google_sub, auth_provider FROM workshops WHERE id LIKE 'legacy-%' ORDER BY id",
  "SELECT id, workshop_id, token_hash FROM sessions WHERE id = 'historic-session'",
  "SELECT id, workshop_id, public_token FROM orders WHERE id = 'OT-1234ABCD'",
  "SELECT id, order_id, filename, mime_type, caption FROM order_photos WHERE id = '55555555-5555-4555-8555-555555555555'",
  "SELECT id, order_id, status, note FROM order_status_events WHERE id = 'historic-event'",
  "SELECT id, order_id, description, quantity, unit_price_cop FROM budget_items WHERE id = 'historic-budget'",
];

function readState(directory) {
  const storage = join(directory, "v3", "d1");
  for (const file of readdirSync(storage, { recursive: true })) {
    if (!file.endsWith(".sqlite")) continue;
    const db = new DatabaseSync(join(storage, file), { readOnly: true });
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'orders'").get())
      return db;
    db.close();
  }
  assert.fail(`No orders database found in ${storage}`);
}
const [baselineDirectory, currentDirectory] = process.argv.slice(2);
assert.ok(
  baselineDirectory && currentDirectory,
  "Supply the baseline and reopened Worker state paths.",
);
const old = readState(baselineDirectory);
const current = readState(currentDirectory);
for (const query of queries) {
  const baseline = old.prepare(query).all();
  assert.ok(baseline.length, query);
  assert.deepEqual(current.prepare(query).all(), baseline, query);
}
assert.equal(
  current
    .prepare("SELECT count(*) AS total FROM budget_otp_challenges WHERE consumed_op_id IS NOT NULL")
    .get().total,
  1,
);
assert.equal(
  current.prepare("SELECT count(*) AS total FROM orders WHERE status = 'in_repair'").get().total,
  1,
);
const newPhotos = current
  .prepare("SELECT filename FROM order_photos WHERE filename LIKE 'private/%'")
  .all();
assert.ok(newPhotos.length >= 3);
old.close();
current.close();
process.stdout.write(
  "PASS persisted historical workshop, session, order, photos and budget after reopen.\n",
);
