import type { Env } from "../src/env.js";
import { createWorker } from "../src/index.js";
import { repairFixture } from "./repair-fixtures.js";

let nextEmailUncertain = false;
const mail: unknown[] = [];
const budgetMail: unknown[] = [];
const exchanges: unknown[] = [];
const profiles = new Map([
  ["known", { sub: "historic-sub", email: "google@example.test", email_verified: true }],
  ["conflict", { sub: "other-sub", email: "password@example.test", email_verified: true }],
  ["changed", { sub: "historic-sub", email: "password@example.test", email_verified: true }],
  [
    "new",
    {
      sub: "new-sub",
      email: "new@example.test",
      email_verified: true,
      name: "Synthetic Person Full Name",
    },
  ],
  [
    "rollback",
    { sub: "rollback-sub", email: "rollback-google@example.test", email_verified: true },
  ],
  ["unverified", { sub: "unverified", email: "unverified@example.test", email_verified: false }],
]);

const providerFetch: typeof fetch = async (input, init) => {
  const url = new URL(
    typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
  );
  if (url.href === "https://oauth2.googleapis.com/token") {
    const params = new URLSearchParams(String(init?.body));
    exchanges.push({
      code: params.get("code"),
      verifier: params.get("code_verifier"),
      callback: params.get("redirect_uri"),
    });
    return Response.json({ access_token: params.get("code") });
  }
  if (url.href === "https://openidconnect.googleapis.com/v1/userinfo") {
    const key = new Headers(init?.headers).get("Authorization")?.replace("Bearer ", "") ?? "";
    const profile = profiles.get(key);
    return profile ? Response.json(profile) : Response.json({}, { status: 404 });
  }
  if (url.href === "https://api.resend.com/emails") {
    const payload = JSON.parse(String(init?.body));
    const key = new Headers(init?.headers).get("Idempotency-Key");
    if (key) {
      if (nextEmailUncertain) {
        nextEmailUncertain = false;
        return Response.json({}, { status: 409 });
      }
      budgetMail.push({ ...payload, key });
    } else {
      mail.push(payload);
    }
    return Response.json({ id: "synthetic-email" });
  }
  throw new Error("Unexpected provider destination.");
};

const worker = createWorker(providerFetch);
export default {
  fetch(
    request: Request,
    env: Env,
    context: { waitUntil(promise: Promise<unknown>): void },
  ): Promise<Response> | Response {
    const path = new URL(request.url).pathname;
    if (path === "/api/local-test/next-email-uncertain" && request.method === "POST") {
      nextEmailUncertain = true;
      return Response.json({});
    }
    if (path === "/api/local-test/events") {
      return Response.json({ exchanges, mail, budgetMail });
    }
    const fixturePath = "/api/local-test/repair/";
    if (path.startsWith(fixturePath) && request.method === "POST")
      return repairFixture(env, path.slice(fixturePath.length));
    return worker.fetch(request, env, context);
  },
};
