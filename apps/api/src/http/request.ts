import type { IncomingMessage } from "node:http";

export const MAX_DEFAULT_JSON_BYTES = 1 * 1024 * 1024;

export type ReadJsonResult =
  | { ok: true; value: unknown }
  | { ok: false; status: number; message: string };

export async function readJsonBody(
  request: IncomingMessage,
  maxBytes = MAX_DEFAULT_JSON_BYTES,
): Promise<ReadJsonResult> {
  const contentLengthHeader = request.headers["content-length"];
  if (typeof contentLengthHeader === "string") {
    const declaredLength = Number(contentLengthHeader);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      request.resume();
      return {
        ok: false,
        status: 413,
        message: "El archivo o cuerpo enviado supera el límite permitido.",
      };
    }
  }

  return await new Promise<ReadJsonResult>((resolve) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    const finish = (result: ReadJsonResult): void => {
      if (settled) {
        return;
      }
      settled = true;
      request.off("data", onData);
      request.off("end", onEnd);
      request.off("error", onError);
      resolve(result);
    };

    const onData = (chunk: Buffer | string): void => {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buffer.byteLength;
      if (totalBytes > maxBytes) {
        // Descarta el resto sin destruir el socket para entregar el HTTP 413 completo.
        request.resume();
        finish({
          ok: false,
          status: 413,
          message: "El archivo o cuerpo enviado supera el límite permitido.",
        });
        return;
      }
      chunks.push(buffer);
    };

    const onEnd = (): void => {
      if (totalBytes === 0) {
        finish({ ok: true, value: undefined });
        return;
      }

      let text: string;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks, totalBytes));
      } catch {
        finish({
          ok: false,
          status: 400,
          message: "El cuerpo JSON tiene una codificación inválida.",
        });
        return;
      }

      if (text.trim().length === 0) {
        finish({ ok: true, value: undefined });
        return;
      }

      try {
        finish({ ok: true, value: JSON.parse(text) as unknown });
      } catch {
        finish({
          ok: false,
          status: 400,
          message: "El cuerpo enviado no es un JSON válido.",
        });
      }
    };

    const onError = (): void => {
      finish({
        ok: false,
        status: 400,
        message: "No se pudo leer el cuerpo de la solicitud.",
      });
    };

    request.on("data", onData);
    request.on("end", onEnd);
    request.on("error", onError);
  });
}

export function parseCookies(cookieHeader: string | undefined): Map<string, string> {
  const cookies = new Map<string, string>();
  if (!cookieHeader) {
    return cookies;
  }
  for (const pair of cookieHeader.split(";")) {
    const idx = pair.indexOf("=");
    if (idx === -1) {
      continue;
    }
    const name = pair.slice(0, idx).trim();
    const rawValue = pair.slice(idx + 1).trim();
    if (!name) {
      continue;
    }
    try {
      cookies.set(name, decodeURIComponent(rawValue));
    } catch {
      cookies.set(name, rawValue);
    }
  }
  return cookies;
}
