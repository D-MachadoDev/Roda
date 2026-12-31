import {
  type BudgetDecision,
  type BudgetItemInput,
  type BudgetVerificationState,
  canonicalBudgetPayload,
} from "@roda/shared";

export const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutos
export const OTP_RESEND_COOLDOWN_MS = 60 * 1000; // 60 segundos
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_MAX_PER_HOUR = 5;
export const OTP_HOUR_WINDOW_MS = 60 * 60 * 1000;

export function isVerifiedApprovalMethod(method: string | null | undefined): boolean {
  return method === "email_otp" || method === "sms_otp";
}

export async function sha256HexPortable(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const arr = new Uint8Array(digest);
  let hex = "";
  for (const byte of arr) {
    hex += byte.toString(16).padStart(2, "0");
  }
  return hex;
}

export async function computeBudgetHash(
  items: ReadonlyArray<Pick<BudgetItemInput, "description" | "quantity" | "unitPriceCop">>,
): Promise<string | null> {
  if (items.length === 0) {
    return null;
  }
  return sha256HexPortable(canonicalBudgetPayload(items));
}

export function generateOtpCode(): string {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  const num = (buf[0] ?? 0) % 1_000_000;
  return String(num).padStart(6, "0");
}

export async function hashOtpCode(challengeId: string, code: string): Promise<string> {
  return sha256HexPortable(`${challengeId}:${code}`);
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function computeBudgetVerificationState(params: {
  itemCount: number;
  budgetHash: string | null;
  budgetDecision: string | null;
  budgetApprovalMethod: string | null | undefined;
  budgetApprovalHash: string | null | undefined;
}): BudgetVerificationState {
  const { itemCount, budgetHash, budgetDecision, budgetApprovalMethod, budgetApprovalHash } =
    params;

  if (itemCount === 0 || !budgetHash) {
    return "missing_budget";
  }
  if (!budgetDecision) {
    return "pending";
  }
  if (!isVerifiedApprovalMethod(budgetApprovalMethod) || !budgetApprovalHash) {
    return "unverified_legacy";
  }
  if (budgetApprovalHash !== budgetHash) {
    return "stale";
  }
  if (budgetDecision === "approved") {
    return "approved_verified";
  }
  if (budgetDecision === "rejected") {
    return "rejected_verified";
  }
  return "pending";
}

export function buildBudgetOtpMessage(params: {
  workshopName: string;
  orderId: string;
  decision: BudgetDecision;
  code: string;
}): string {
  const action = params.decision === "approved" ? "aprobar" : "rechazar";
  return `${params.workshopName}: tu código para ${action} el presupuesto de la orden ${params.orderId} es ${params.code}. Vence en 10 minutos.`;
}
