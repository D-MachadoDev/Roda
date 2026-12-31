const RESEND_ENDPOINT = "https://api.resend.com/emails";
const ORDER_CODE_PATTERN = /\b(OT-[A-F0-9]{8})\b/;
const OTP_CODE_PATTERN = /\bes (\d{6})\./;

export function readLocalBudgetEmail(input: RequestInfo | URL, init?: RequestInit) {
  const url = new URL(
    typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
  );
  if (url.href !== RESEND_ENDPOINT || init?.method !== "POST") {
    throw new Error("Unexpected outbound destination in local preview.");
  }

  const { text = "", to = [] } = JSON.parse(String(init.body)) as {
    text?: string;
    to?: string[];
  };
  const orderId = ORDER_CODE_PATTERN.exec(text)?.[1];
  const code = OTP_CODE_PATTERN.exec(text)?.[1];
  return orderId && code ? { orderId, code, to } : null;
}
