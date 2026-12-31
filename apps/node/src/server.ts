import { fileURLToPath } from "node:url";
import { createWorker } from "../../worker/src/index.js";
import { startLocalNode } from "./host.js";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const worker = createWorker(async () => {
  throw new Error("External providers are unavailable in the local Node runtime.");
});

startLocalNode(root, worker);
