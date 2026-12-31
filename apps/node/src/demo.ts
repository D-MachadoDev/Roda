import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readLocalBudgetEmail } from "../../../scripts/demo-preview/local-budget-email.js";
import { createWorker } from "../../worker/src/index.js";
import { startLocalNode } from "./host.js";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const data = mkdtempSync(join(tmpdir(), "roda-node-demo-"));
process.once("exit", () => rmSync(data, { recursive: true, force: true }));
process.env.RODA_NODE_DATA = data;
process.env.RODA_NODE_PORT ??= "5181";
process.env.ALLOW_SIMULATED_ERRORS = "false";

const localMail: typeof fetch = async (input, init) => {
  const message = readLocalBudgetEmail(input, init);
  if (message?.to.length !== 1 || !message.to[0]?.toLowerCase().endsWith(".test")) {
    return Response.json(
      { message: "El correo de demostración requiere un destino .test." },
      { status: 422 },
    );
  }
  process.stdout.write(`Correo de prueba | ${message.orderId} | código ${message.code}\n`);
  return Response.json({ id: "local-email" });
};

process.stdout.write(
  "Demo local. Usa correos .test y lee el código de presupuesto en esta terminal.\n",
);
const worker = createWorker(localMail);
startLocalNode(
  root,
  {
    fetch(request, env, context) {
      return worker.fetch(
        request,
        { ...env, PUBLIC_APP_URL: new URL(request.url).origin },
        context,
      );
    },
  },
  {
    RESEND_API_KEY: "local-demo",
    EMAIL_FROM: "Roda <correo@roda.example.test>",
  },
);
