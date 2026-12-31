import { createHash, pbkdf2Sync } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

export const password = "Synthetic password for local integration";
export const historicSession = "legacy-fixture-session-only";
export const historicEmail = "a".repeat(43);
export const historicOrder = "OT-1234ABCD";
export const historicToken = "a".repeat(32);
export const historicPhotoId = "55555555-5555-4555-8555-555555555555";
export const historicPhotoKey = "55555555-5555-4555-8555-555555555555.png";
export const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAI0lEQVR4nGNkYPjHQApgIUk1w6gG4gALkergYFQDMYDkUAIAaRMBPMpWW/QAAAAASUVORK5CYII=",
  "base64",
);
export const order = {
  customerName: "Private Fixture Customer",
  customerEmail: "customer@example.test",
  customerPhone: "3000000000",
  equipmentLabel: "Synthetic equipment",
  problemDescription: "Synthetic repair description",
  budgetItems: [{ description: "Synthetic parts", quantity: 1, unitPriceCop: 20000 }],
};

function hash(value) {
  return createHash("sha256").update(value).digest("hex");
}

export function writeFixtures(directory) {
  const salt = Buffer.from("0123456789abcdef");
  const secretHash = pbkdf2Sync(password, salt, 100000, 32, "sha256").toString("hex");
  const passwordHash = ["pbkdf2-sha256", 100000, salt.toString("hex"), secretHash].join("$");
  writeFileSync(join(directory, "legacy.png"), png);
  writeFileSync(
    join(directory, "legacy.sql"),
    `
INSERT INTO workshops (id, workshop_name, email, password_hash, created_at, auth_provider, google_sub)
VALUES ('legacy-password','Legacy password','password@example.test','${passwordHash}','2024-01-01T00:00:00.000Z','password',NULL),
       ('legacy-google','Legacy Google','google@example.test','!oauth','2024-01-01T00:00:00.000Z','google','historic-sub'),
       ('legacy-email','Legacy email','email@example.test','!magic','2024-01-01T00:00:00.000Z','email',NULL);
INSERT INTO password_reset_tokens (id, workshop_id, token_hash, expires_at, created_at)
VALUES ('expired-password-reset','legacy-password','${hash("X".repeat(43))}','2024-01-01T00:00:00.000Z','2023-12-31T23:30:00.000Z');
INSERT INTO sessions (id, workshop_id, token_hash, expires_at, created_at)
VALUES ('historic-session','legacy-password','${hash(historicSession)}','2099-01-01T00:00:00.000Z','2024-01-01T00:00:00.000Z');
INSERT INTO email_auth_tokens (id,email,token_hash,purpose,expires_at,created_at)
VALUES ('historic-email-link','email@example.test','${hash(historicEmail)}','magic_login','2099-01-01T00:00:00.000Z','2024-01-01T00:00:00.000Z');
INSERT INTO orders (id,workshop_id,public_token,customer_name,customer_phone,equipment_label,problem_description,status,created_at,updated_at)
VALUES ('${historicOrder}','legacy-password','${historicToken}','Private Fixture Customer','3000000000','Synthetic equipment',
        'Synthetic repair description','awaiting_approval','2024-01-01T00:00:00.000Z','2024-01-01T00:00:00.000Z');
INSERT INTO budget_items (id,order_id,description,quantity,unit_price_cop,position)
VALUES ('historic-budget','${historicOrder}','Synthetic parts',1,20000,0);
INSERT INTO order_photos (id,order_id,filename,mime_type,caption,created_at)
VALUES ('${historicPhotoId}','${historicOrder}','${historicPhotoKey}','image/png','Private historical photo','2024-01-01T00:00:00.000Z');
INSERT INTO order_status_events (id,order_id,status,note,created_at)
VALUES ('historic-event','${historicOrder}','awaiting_approval','Private historical note','2024-01-01T00:00:00.000Z');
`,
  );
}
