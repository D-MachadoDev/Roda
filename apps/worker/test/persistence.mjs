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
  const files = readdirSync(join(directory, "v3", "d1"), { recursive: true });
  const file = files.find((name) => name.endsWith(".sqlite"));
  assert.ok(file);
  return new DatabaseSync(join(directory, "v3", "d1", file), { readOnly: true });
}
const old = readState(process.argv[2]);
const current = readState(process.argv[3]);
const _snapshots = queries.map((sql) => {
  const baseline = old.prepare(sql).all();
  assert.ok(baseline.length);
  assert.deepEqual(current.prepare(sql).all(), baseline);
  return baseline;
});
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
