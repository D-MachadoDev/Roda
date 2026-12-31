import { describe, expect, it, vi } from "vitest";
import { sendEmail } from "./auth-email.js";

const config = {
  origin: "https://roda.example.test",
  apiKey: "synthetic-mail",
  from: "Roda <roda@example.test>",
};
const recipient = "cliente@example.test";

describe("sendEmail", () => {
  it("sends one message to the registered destination using the challenge key", async () => {
    const outbound = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ id: "local-mail" }));
    const acknowledged = await sendEmail(config, outbound, recipient, "Código", "Mensaje", "otp-1");

    expect(acknowledged).toBe(true);
    expect(outbound).toHaveBeenCalledTimes(1);
    const [destination, init] = outbound.mock.calls[0] ?? [];
    expect(destination).toBe("https://api.resend.com/emails");
    expect(init).toMatchObject({ method: "POST", redirect: "error" });
    const headers = new Headers(init?.headers);
    expect(headers.get("Idempotency-Key")).toBe("otp-1");
    expect(JSON.parse(String(init?.body))).toEqual({
      from: config.from,
      to: [recipient],
      subject: "Código",
      text: "Mensaje",
    });
  });

  it("preserves the rejection and does not retry automatically", async () => {
    const outbound = vi.fn<typeof fetch>().mockResolvedValue(Response.json({}, { status: 429 }));
    await expect(
      sendEmail(config, outbound, recipient, "Código", "Mensaje", "otp-2"),
    ).resolves.toBe(false);
    expect(outbound).toHaveBeenCalledTimes(1);
  });

  it.each([null, {}, { id: 1 }, { id: "" }, { id: " " }])(
    "rejects a successful response without a usable id: %j",
    async (body) => {
      const outbound = vi.fn<typeof fetch>().mockResolvedValue(Response.json(body));
      await expect(sendEmail(config, outbound, recipient, "Código", "Mensaje")).resolves.toBe(
        false,
      );
    },
  );

  it("rejects a successful response with malformed JSON", async () => {
    const outbound = vi.fn<typeof fetch>().mockResolvedValue(new Response("not JSON"));
    await expect(sendEmail(config, outbound, recipient, "Código", "Mensaje")).resolves.toBe(false);
  });

  it("returns a failed acknowledgement if the response is lost", async () => {
    const outbound = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new TypeError("Synthetic interruption"));
    await expect(
      sendEmail(config, outbound, recipient, "Código", "Mensaje", "otp-3"),
    ).resolves.toBe(false);
    expect(outbound).toHaveBeenCalledTimes(1);
  });
});
