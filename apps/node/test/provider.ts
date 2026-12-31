import { fileURLToPath } from "node:url";
import providerWorker from "../../worker/test/provider-entry.js";
import { startLocalNode } from "../src/host.js";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
startLocalNode(root, providerWorker, {
  RESEND_API_KEY: "synthetic-mail",
  EMAIL_FROM: "Roda <mail@example.test>",
  PUBLIC_APP_URL: "https://roda.example.test",
});
