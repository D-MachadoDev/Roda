import type { BudgetDecision, OrderStatus } from "./statuses.js";

export type WorkshopAuthProvider = "password" | "google" | "email";

export interface WorkshopPublicDTO {
  id: string;
  workshopName: string;
  email: string;
  createdAt: string;
  authProvider?: WorkshopAuthProvider;
  emailVerifiedAt?: string | null;
  phone?: string | null;
  city?: string | null;
  workshopType?: string | null;
  onboardingCompletedAt?: string | null;
}

export interface AuthProvidersDTO {
  google: boolean;
  emailLink: boolean;
  passwordReset: boolean;
  demoLogin?: boolean;
}

export interface BudgetItemDTO {
  id: string;
  description: string;
  quantity: number;
  unitPriceCop: number;
  lineTotalCop: number;
}

export interface OrderPhotoDTO {
  id: string;
  url: string;
  caption: string | null;
  createdAt: string;
}

export interface OrderStatusEventDTO {
  publicLabel?: string;
  id: string;
  status: OrderStatus;
  note: string | null;
  createdAt: string;
}

// Distingue una decisión antigua sin verificar de una que quedó desactualizada al editar el presupuesto.
export type BudgetVerificationState =
  | "missing_budget"
  | "pending"
  | "unverified_legacy"
  | "stale"
  | "approved_verified"
  | "rejected_verified";

export interface BudgetApprovalDTO {
  decision: BudgetDecision;
  customerNote: string | null;
  decidedAt: string;
  verified?: boolean;
  verificationMethod?: "email_otp" | "legacy_verified" | null;
  budgetHash?: string | null;
}

export interface BudgetOtpChallengeResponse {
  challengeId: string;
  decision: BudgetDecision;
  expiresAt: string;
  resendAvailableAt: string;
  attemptsRemaining: number;
}

export interface OrderSummary {
  id: string;
  publicToken: string;
  customerName: string;
  customerPhone: string;
  equipmentLabel: string;
  plateOrSerial: string | null;
  status: OrderStatus;
  version?: number;
  budgetTotalCop: number;
  budgetDecision: BudgetDecision | null;
  budgetVerificationState: BudgetVerificationState;
  hasPendingBudgetRevision: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PendingBudgetRevision {
  id: string;
  baseTotalCop: number;
  proposedTotalCop: number;
  deltaCop: number;
  reason: string;
  items: BudgetItemDTO[];
  createdAt: string;
}

export interface OrderDetail extends OrderSummary {
  customerEmail: string | null;
  pendingRevision?: PendingBudgetRevision;
  problemDescription: string;
  budgetItems: BudgetItemDTO[];
  photos: OrderPhotoDTO[];
  statusHistory: OrderStatusEventDTO[];
  approval: BudgetApprovalDTO | null;
  budgetHash?: string | null;
  isFreeBudget?: boolean;
}

/**
 * Vista pública del enlace compartido por WhatsApp.
 * Omite el teléfono y correo del cliente y el correo del taller para no exponer
 * datos personales en una página abierta sin sesión.
 */
export interface PublicOrderView {
  pendingRevision?: PendingBudgetRevision;
  id: string;
  workshopName: string;
  publicToken: string;
  equipmentLabel: string;
  plateOrSerial: string | null;
  problemDescription: string;
  status: OrderStatus;
  version?: number;
  budgetItems: BudgetItemDTO[];
  budgetTotalCop: number;
  budgetHash?: string | null;
  budgetVerificationState?: BudgetVerificationState;
  isFreeBudget?: boolean;
  emailVerificationAvailable?: boolean;
  photos: OrderPhotoDTO[];
  statusHistory: OrderStatusEventDTO[];
  approval: BudgetApprovalDTO | null;
  createdAt: string;
  updatedAt: string;
}

export interface PaginatedOrdersResponse {
  items: OrderSummary[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface ApiValidationErrorResponse {
  message: string;
  fieldErrors: Record<string, string>;
}
