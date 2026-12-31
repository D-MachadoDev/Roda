import { mkdirSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { join, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import type { Env } from "../../worker/src/env.js";
import {
  errorResponse,
  extractRawPathname,
  hasSuspiciousPathSequence,
} from "../../worker/src/http.js";
import { LocalPhotos, localAssets } from "./files.js";
import { LocalSqlite } from "./sqlite.js";

async function writeResponse(response: Response, outgoing: ServerResponse, head: boolean) {
  outgoing.statusCode = response.status;
  response.headers.forEach((value, name) => {
    if (name !== "set-cookie") outgoing.setHeader(name, value);
  });
  const cookies = response.headers.getSetCookie();
  if (cookies.length) outgoing.setHeader("Set-Cookie", cookies);
  if (head || !response.body) {
    if (response.body) await response.body.cancel();
    outgoing.end();
    return;
  }
  await pipeline(Readable.fromWeb(response.body as NodeReadableStream<Uint8Array>), outgoing);
}

function toRequest(incoming: IncomingMessage, origin: string, target: string, signal: AbortSignal) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(incoming.headers)) {
    if (Array.isArray(value)) for (const part of value) headers.append(name, part);
    else if (value !== undefined) headers.set(name, value);
  }
  const method = incoming.method ?? "GET";
  const hasBody =
    method !== "GET" &&
    method !== "HEAD" &&
    (Boolean(incoming.headers["transfer-encoding"]) ||
      Number(incoming.headers["content-length"]) > 0);
  const body = hasBody ? (Readable.toWeb(incoming) as ReadableStream<Uint8Array>) : undefined;
  const init: RequestInit & { duplex: "half" } = { method, headers, body, signal, duplex: "half" };
  return new Request(origin + target, init);
}

type ProviderBindings = Pick<Env, "RESEND_API_KEY" | "EMAIL_FROM" | "PUBLIC_APP_URL">;
interface RequestContext {
  waitUntil(task: Promise<unknown>): void;
}
interface WorkerHandler {
  fetch(request: Request, env: Env, context: RequestContext): Response | Promise<Response>;
}

export function startLocalNode(
  root: string,
  worker: WorkerHandler,
  providers: ProviderBindings = {},
) {
  const portText = process.env.RODA_NODE_PORT ?? "5180";
  const port = Number(portText);
  if (!/^\d+$/.test(portText) || port > 65535) throw new Error("Invalid RODA_NODE_PORT.");
  const data = resolve(process.env.RODA_NODE_DATA ?? join(root, "data", "node"));
  mkdirSync(data, { recursive: true, mode: 0o700 });
  const database = new LocalSqlite(join(data, "roda.db"), join(root, "migrations"));
  const env: Env = {
    DB: database,
    PHOTOS: new LocalPhotos(join(data, "photos")),
    ASSETS: localAssets(join(root, "apps/web/dist")),
    ENVIRONMENT: "local",
    ALLOW_SIMULATED_ERRORS: process.env.ALLOW_SIMULATED_ERRORS === "true" ? "true" : "false",
    ...providers,
  };
  const background = new Set<Promise<unknown>>();
  const context: RequestContext = {
    waitUntil(task) {
      background.add(task);
      void task.then(
        () => background.delete(task),
        () => {
          background.delete(task);
          console.error("Local background request failed.");
        },
      );
    },
  };

  async function respond(incoming: IncomingMessage, outgoing: ServerResponse) {
    const head = incoming.method === "HEAD";
    const host = incoming.headers.host;
    const address = server.address();
    const localPort = address && typeof address !== "string" ? address.port : port;
    const target = incoming.url ?? "/";
    if (
      (host !== `127.0.0.1:${localPort}` && host !== `localhost:${localPort}`) ||
      !target.startsWith("/") ||
      target.startsWith("//") ||
      extractRawPathname(target).split("/").some(hasSuspiciousPathSequence)
    ) {
      await writeResponse(errorResponse(400, "Dirección de solicitud inválida."), outgoing, head);
      return;
    }

    const origin = `http://${host}`;
    if (
      !head &&
      incoming.method !== "GET" &&
      incoming.headers.origin !== undefined &&
      incoming.headers.origin !== origin
    ) {
      await writeResponse(errorResponse(403, "Origen de solicitud inválido."), outgoing, head);
      return;
    }

    const controller = new AbortController();
    outgoing.once("close", () => {
      if (!outgoing.writableFinished) controller.abort();
    });
    const request = toRequest(incoming, origin, target, controller.signal);
    const response = await worker.fetch(request, env, context);
    await writeResponse(response, outgoing, head);
  }

  const server = createServer((incoming, outgoing) => {
    void respond(incoming, outgoing).catch(async (error: unknown) => {
      if (outgoing.destroyed) return;
      console.error("Local HTTP request failed.", error instanceof Error ? error.name : "");
      if (outgoing.headersSent) outgoing.destroy();
      else {
        const failure = errorResponse(500, "Ocurrió un error interno en el servidor.");
        await writeResponse(failure, outgoing, incoming.method === "HEAD").catch(() =>
          outgoing.destroy(),
        );
      }
    });
  });

  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, () => {
      if (server.listening) {
        server.close(() => {
          void Promise.allSettled(background).then(() => database.close());
        });
      }
    });
  }
  server.once("error", (error: NodeJS.ErrnoException) => {
    database.close();
    console.error("Local HTTP server failed.", error.code ?? error.name);
    process.exitCode = 1;
  });
  server.listen(port, "127.0.0.1", () => {
    const address = server.address();
    if (address && typeof address !== "string") {
      process.stdout.write(`Roda Node ${process.version} en http://127.0.0.1:${address.port}\n`);
    }
  });
}
