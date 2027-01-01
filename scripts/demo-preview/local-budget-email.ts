const RESEND_ENDPOINT = "https://api.resend.com/emails";
const ORDER_CODE_PATTERN = /\b(OT-[A-F0-9]{8})\b/;
const OTP_CODE_PATTERN = /\bes (\d{6})\./;

export function readLocalEmail(input: RequestInfo | URL, init?: RequestInit) {
  const url = new URL(
    typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
  );
  if (url.href !== RESEND_ENDPOINT || init?.method !== "POST") {
    throw new Error("Unexpected outbound destination in local preview.");
  }

  return JSON.parse(String(init.body)) as { text?: string; to?: string[]; subject?: string };
}

export function readLocalBudgetEmail(input: RequestInfo | URL, init?: RequestInit) {
  return readBudgetCode(readLocalEmail(input, init));
}

export function readBudgetCode({ text = "", to = [] }: ReturnType<typeof readLocalEmail>) {
  const orderId = ORDER_CODE_PATTERN.exec(text)?.[1];
  const code = OTP_CODE_PATTERN.exec(text)?.[1];
  return orderId && code ? { orderId, code, to } : null;
}
