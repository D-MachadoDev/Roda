import {
  BUDGET_DECISIONS,
  type BudgetApprovalDTO,
  type BudgetDecision,
  type BudgetItemDTO,
  calculateBudgetTotalCop,
  ORDER_STATUSES,
  type OrderDetail,
  type OrderStatus,
  type OrderStatusEventDTO,
  type OrderSummary,
  type PublicOrderView,
  type WorkshopPublicDTO,
} from "@roda/shared";
import {
  computeBudgetHash,
  computeBudgetVerificationState,
  isVerifiedApprovalMethod,
} from "./budget-policy.js";
import {
  mapPendingRevision,
  type PendingRevisionRow,
  pendingRevisionForOrder,
} from "./budget-revision-data.js";
import { sha256Hex } from "./crypto.js";
import type { D1Database } from "./env.js";
import { photoDto } from "./photos.js";

export interface WorkshopDbRow {
  id: string;
  workshop_name: string;
  email: string;
  password_hash: string;
  created_at: string;
  auth_provider?: string | null;
  google_sub?: string | null;
  email_verified_at?: string | null;
  phone?: string | null;
  city?: string | null;
  workshop_type?: string | null;
  onboarding_completed_at?: string | null;
}

export interface SessionJoinRow {
  session_id: string;
  expires_at: string;
  workshop_id: string;
  workshop_name: string;
  email: string;
  created_at: string;
  auth_provider?: string | null;
  email_verified_at?: string | null;
  phone?: string | null;
  city?: string | null;
  workshop_type?: string | null;
  onboarding_completed_at?: string | null;
}

function toAuthProvider(value: string | null | undefined): "password" | "google" | "email" {
  if (value === "google" || value === "email") {
    return value;
  }
  return "password";
}

export function mapWorkshopPublic(row: {
  id: string;
  workshop_name: string;
  email: string;
  created_at: string;
  auth_provider?: string | null;
  email_verified_at?: string | null;
  phone?: string | null;
  city?: string | null;
  workshop_type?: string | null;
  onboarding_completed_at?: string | null;
}): WorkshopPublicDTO {
  return {
    id: row.id,
    workshopName: row.workshop_name,
    email: row.email,
    createdAt: row.created_at,
    authProvider: toAuthProvider(row.auth_provider),
    emailVerifiedAt: row.email_verified_at ?? null,
    phone: row.phone ?? null,
    city: row.city ?? null,
    workshopType: row.workshop_type ?? null,
    onboardingCompletedAt: row.onboarding_completed_at ?? null,
  };
}

export interface OrderDbRow {
  id: string;
  workshop_id: string;
  public_token: string;
  customer_name: string;
  customer_phone: string;
  customer_email: string | null;
  equipment_label: string;
  plate_or_serial: string | null;
  problem_description: string;
  status: string;
  version?: number;
  budget_version: number;
  budget_decision: string | null;
  budget_customer_note: string | null;
  budget_decision_at: string | null;
  budget_approval_method?: string | null;
  budget_approval_hash?: string | null;
  budget_verified_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface BudgetOtpChallengeDbRow {
  id: string;
  order_id: string;
  decision: string;
  budget_hash: string;
  code_hash: string;
  expires_at: string;
  resend_available_at: string;
  attempts: number;
  max_attempts: number;
  consumed_at: string | null;
  consumed_op_id?: string | null;
  revision_id: string | null;
  queue_confirmed_at: string | null;
  invalidated_at: string | null;
  created_at: string;
}

export interface PublicOrderJoinRow extends OrderDbRow {
  workshop_name: string;
}

export interface BudgetItemDbRow {
  id: string;
  order_id: string;
  description: string;
  quantity: number;
  unit_price_cop: number;
  position: number;
}

export interface OrderPhotoDbRow {
  id: string;
  order_id: string;
  filename: string;
  visible_to_customer: number;
  mime_type: string;
  caption: string | null;
  created_at: string;
}

export interface OrderStatusEventDbRow {
  id: string;
  order_id: string;
  status: string;
  note: string | null;
  created_at: string;
}

export interface OrderAttemptDbRow {
  order_id: string;
  payload_hash: string;
}

export function isUniqueConstraintError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /UNIQUE constraint failed|PRIMARY KEY constraint failed|SQLITE_CONSTRAINT/i.test(message);
}

function toOrderStatus(value: string): OrderStatus {
  if ((ORDER_STATUSES as readonly string[]).includes(value)) {
    return value as OrderStatus;
  }
  return "received";
}

function toBudgetDecision(value: string | null): BudgetDecision | null {
  if (value !== null && (BUDGET_DECISIONS as readonly string[]).includes(value)) {
    return value as BudgetDecision;
  }
  return null;
}

function mapBudgetItem(row: BudgetItemDbRow): BudgetItemDTO {
  return {
    id: row.id,
    description: row.description,
    quantity: row.quantity,
    unitPriceCop: row.unit_price_cop,
    lineTotalCop: row.quantity * row.unit_price_cop,
  };
}

function mapStatusEvent(row: OrderStatusEventDbRow): OrderStatusEventDTO {
  return {
    id: row.id,
    status: toOrderStatus(row.status),
    note: row.note,
    createdAt: row.created_at,
  };
}

function mapApproval(
  order: OrderDbRow,
  currentBudgetHash: string | null,
): BudgetApprovalDTO | null {
  const decision = toBudgetDecision(order.budget_decision);
  if (!decision || !order.budget_decision_at) {
    return null;
  }
  const isVerified =
    isVerifiedApprovalMethod(order.budget_approval_method) &&
    Boolean(order.budget_approval_hash) &&
    currentBudgetHash !== null &&
    order.budget_approval_hash === currentBudgetHash;
  return {
    decision,
    customerNote: order.budget_customer_note,
    decidedAt: order.budget_decision_at,
    verified: isVerified,
    verificationMethod:
      order.budget_approval_method === "email_otp"
        ? "email_otp"
        : isVerified
          ? "legacy_verified"
          : null,
    budgetHash: order.budget_approval_hash ?? null,
  };
}

function buildOrderSummary(
  order: OrderDbRow,
  items: ReadonlyArray<{ description: string; quantity: number; unitPriceCop: number }>,
  budgetHash: string | null,
  hasPendingBudgetRevision: boolean,
): OrderSummary {
  return {
    id: order.id,
    publicToken: order.public_token,
    customerName: order.customer_name,
    customerPhone: order.customer_phone,
    equipmentLabel: order.equipment_label,
    plateOrSerial: order.plate_or_serial,
    status: toOrderStatus(order.status),
    version: order.version ?? 1,
    budgetTotalCop: calculateBudgetTotalCop(items),
    budgetDecision: toBudgetDecision(order.budget_decision),
    budgetVerificationState: computeBudgetVerificationState({
      itemCount: items.length,
      budgetHash,
      budgetDecision: order.budget_decision,
      budgetApprovalMethod: order.budget_approval_method,
      budgetApprovalHash: order.budget_approval_hash,
    }),
    hasPendingBudgetRevision,
    createdAt: order.created_at,
    updatedAt: order.updated_at,
  };
}

export async function lookupSession(
  db: D1Database,
  rawToken: string | undefined,
): Promise<{ sessionId: string; workshop: WorkshopPublicDTO } | null> {
  if (!rawToken || rawToken.trim().length === 0) {
    return null;
  }
  const tokenHash = await sha256Hex(rawToken);
  const row = await db
    .prepare(
      `SELECT
        s.id AS session_id,
        s.expires_at,
        w.id AS workshop_id,
        w.workshop_name,
        w.email,
        w.created_at,
        w.auth_provider,
        w.email_verified_at,
        w.phone,
        w.city,
        w.workshop_type,
        w.onboarding_completed_at
      FROM sessions s
      INNER JOIN workshops w ON s.workshop_id = w.id
      WHERE s.token_hash = ?
      LIMIT 1`,
    )
    .bind(tokenHash)
    .first<SessionJoinRow>();

  if (!row) {
    return null;
  }

  if (Date.parse(row.expires_at) <= Date.now()) {
    await db.prepare("DELETE FROM sessions WHERE id = ?").bind(row.session_id).run();
    return null;
  }

  return {
    sessionId: row.session_id,
    workshop: mapWorkshopPublic({
      id: row.workshop_id,
      workshop_name: row.workshop_name,
      email: row.email,
      created_at: row.created_at,
      auth_provider: row.auth_provider,
      email_verified_at: row.email_verified_at,
      phone: row.phone,
      city: row.city,
      workshop_type: row.workshop_type,
      onboarding_completed_at: row.onboarding_completed_at,
    }),
  };
}

export async function findOwnedOrder(
  db: D1Database,
  orderId: string,
  workshopId: string,
): Promise<OrderDbRow | null> {
  return db
    .prepare("SELECT * FROM orders WHERE id = ? AND workshop_id = ? LIMIT 1")
    .bind(orderId, workshopId)
    .first<OrderDbRow>();
}

export async function findPublicOrder(
  db: D1Database,
  token: string,
): Promise<PublicOrderJoinRow | null> {
  return db
    .prepare(
      `SELECT o.*, w.workshop_name
      FROM orders o
      INNER JOIN workshops w ON o.workshop_id = w.id
      WHERE o.public_token = ?
      LIMIT 1`,
    )
    .bind(token)
    .first<PublicOrderJoinRow>();
}

export async function buildOrderSummaries(
  db: D1Database,
  orders: (OrderDbRow & { has_pending_budget_revision: number })[],
): Promise<OrderSummary[]> {
  if (!orders.length) return [];
  const placeholders = orders.map(() => "?").join(", ");
  const result = await db
    .prepare(
      `SELECT order_id, description, quantity, unit_price_cop
       FROM budget_items WHERE order_id IN (${placeholders})
       ORDER BY order_id, position ASC`,
    )
    .bind(...orders.map((order) => order.id))
    .all<Pick<BudgetItemDbRow, "order_id" | "description" | "quantity" | "unit_price_cop">>();

  const grouped = new Map<
    string,
    { description: string; quantity: number; unitPriceCop: number }[]
  >();
  for (const row of result.results) {
    const items = grouped.get(row.order_id) ?? [];
    items.push({
      description: row.description,
      quantity: row.quantity,
      unitPriceCop: row.unit_price_cop,
    });
    grouped.set(row.order_id, items);
  }

  return Promise.all(
    orders.map(async (order) => {
      const items = grouped.get(order.id) ?? [];
      return buildOrderSummary(
        order,
        items,
        await computeBudgetHash(items),
        Boolean(order.has_pending_budget_revision),
      );
    }),
  );
}

async function loadOrderRelations(db: D1Database, orderId: string, token?: string) {
  const [itemsRes, photosRes, eventsRes, revisionRes] = await db.batch([
    db.prepare("SELECT * FROM budget_items WHERE order_id = ? ORDER BY position ASC").bind(orderId),
    db
      .prepare(
        `SELECT id, caption, created_at FROM order_photos
         WHERE order_id = ? AND (? IS NULL OR visible_to_customer = 1)
         ORDER BY created_at ASC, rowid ASC`,
      )
      .bind(orderId, token ?? null),
    db
      .prepare("SELECT * FROM order_status_events WHERE order_id = ? ORDER BY created_at ASC")
      .bind(orderId),
    db.prepare(pendingRevisionForOrder).bind(orderId),
  ]);

  const items = ((itemsRes?.results ?? []) as unknown as BudgetItemDbRow[]).map(mapBudgetItem);
  const photos = ((photosRes?.results ?? []) as unknown as OrderPhotoDbRow[]).map((photo) =>
    photoDto(photo, orderId, token),
  );
  const statusHistory = ((eventsRes?.results ?? []) as unknown as OrderStatusEventDbRow[]).map(
    mapStatusEvent,
  );

  const budgetTotalCop = calculateBudgetTotalCop(items);
  const budgetHash = await computeBudgetHash(items);
  const pendingRevision = mapPendingRevision(
    revisionRes?.results[0] as unknown as PendingRevisionRow | undefined,
  );
  return { items, photos, statusHistory, budgetTotalCop, budgetHash, pendingRevision };
}

export async function buildOrderDetail(db: D1Database, order: OrderDbRow): Promise<OrderDetail> {
  const { items, photos, statusHistory, budgetTotalCop, budgetHash, pendingRevision } =
    await loadOrderRelations(db, order.id);
  return {
    ...buildOrderSummary(order, items, budgetHash, Boolean(pendingRevision)),
    customerEmail: order.customer_email,
    problemDescription: order.problem_description,
    budgetItems: items,
    ...(pendingRevision ? { pendingRevision } : {}),
    photos,
    statusHistory,
    approval: mapApproval(order, budgetHash),
    budgetHash,
    isFreeBudget: items.length > 0 && budgetTotalCop === 0,
  };
}

export async function buildPublicOrderView(
  db: D1Database,
  order: OrderDbRow,
  workshopName: string,
  options?: { emailVerificationAvailable?: boolean },
): Promise<PublicOrderView> {
  const { items, photos, statusHistory, budgetTotalCop, budgetHash, pendingRevision } =
    await loadOrderRelations(db, order.id, order.public_token);
  const approval = mapApproval(order, budgetHash);
  const budgetVerificationState = computeBudgetVerificationState({
    itemCount: items.length,
    budgetHash,
    budgetDecision: order.budget_decision,
    budgetApprovalMethod: order.budget_approval_method,
    budgetApprovalHash: order.budget_approval_hash,
  });

  return {
    id: order.id,
    workshopName,
    publicToken: order.public_token,
    equipmentLabel: order.equipment_label,
    plateOrSerial: order.plate_or_serial,
    problemDescription: order.problem_description,
    status: toOrderStatus(order.status),
    version: order.version ?? 1,
    budgetItems: items,
    ...(pendingRevision ? { pendingRevision } : {}),
    budgetTotalCop,
    budgetHash,
    budgetVerificationState,
    isFreeBudget: items.length > 0 && budgetTotalCop === 0,
    emailVerificationAvailable: Boolean(
      options?.emailVerificationAvailable && order.customer_email,
    ),
    photos,
    statusHistory: statusHistory.map(({ note, ...event }) => {
      const approved = "Incremento de presupuesto aprobado por correo";
      const rejected = "Incremento de presupuesto rechazado por correo";
      const publicLabel = note?.startsWith("Incremento reportado: ")
        ? "Incremento de presupuesto reportado"
        : [
            "Presupuesto actualizado",
            "Incremento de presupuesto cancelado",
            approved,
            rejected,
          ].find((label) => note === label || note?.startsWith(`${label} Nota: `));
      return { ...event, note: null, ...(publicLabel ? { publicLabel } : {}) };
    }),
    approval: approval ? { ...approval, customerNote: null } : null,
    createdAt: order.created_at,
    updatedAt: order.updated_at,
  };
}
