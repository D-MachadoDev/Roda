import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, extname, join } from "node:path";
import { Readable } from "node:stream";
import type { Fetcher, R2Bucket, R2ObjectBody, R2PutOptions } from "../../worker/src/env.js";

function missingFile(error: unknown) {
  return (error as NodeJS.ErrnoException | null)?.code === "ENOENT";
}

export class LocalPhotos implements R2Bucket {
  constructor(private readonly root: string) {}

  private path(key: string) {
    const segments = key.split("/");
    if (segments.some((part) => !/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(part))) {
      throw new TypeError("Invalid photo key.");
    }
    return join(this.root, ...segments);
  }

  async get(key: string): Promise<R2ObjectBody | null> {
    let object: Buffer;
    try {
      object = await readFile(this.path(key));
    } catch (error) {
      if (missingFile(error)) return null;
      throw error;
    }
    const end = 4 + object.readUInt32BE(0);
    if (end > object.byteLength) throw new Error("Incomplete photo metadata.");
    const metadata = JSON.parse(object.toString("utf8", 4, end)) as Pick<
      R2ObjectBody,
      "etag" | "httpMetadata"
    >;
    const body = new Uint8Array(object.subarray(end));
    return { ...metadata, size: body.byteLength, body: new Blob([body]).stream() };
  }

  async put(
    key: string,
    value: ArrayBuffer | ArrayBufferView | ReadableStream<Uint8Array> | string,
    options?: R2PutOptions,
  ) {
    const file = this.path(key);
    const temporary = `${file}.${randomUUID()}.tmp`;
    const bytes = ArrayBuffer.isView(value)
      ? Buffer.from(value.buffer, value.byteOffset, value.byteLength)
      : Buffer.from(await new Response(value).arrayBuffer());
    const etag = createHash("sha256").update(bytes).digest("hex");
    // Commit metadata and bytes together with a rename on the same filesystem.
    const metadata = Buffer.from(JSON.stringify({ etag, httpMetadata: options?.httpMetadata }));
    const prefix = Buffer.alloc(4);
    prefix.writeUInt32BE(metadata.byteLength);
    await mkdir(dirname(file), { recursive: true, mode: 0o700 });
    try {
      await writeFile(temporary, Buffer.concat([prefix, metadata, bytes]), {
        flag: "wx",
        mode: 0o600,
      });
      await rename(temporary, file);
    } catch (error) {
      await rm(temporary, { force: true }).catch(() => {});
      throw error;
    }
    return { etag };
  }

  async delete(keys: string | string[]) {
    await Promise.all(
      (typeof keys === "string" ? [keys] : keys).map((key) => rm(this.path(key), { force: true })),
    );
  }
}

const contentTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
};

export function localAssets(root: string): Fetcher {
  return {
    async fetch(input, init) {
      const request = input instanceof Request && !init ? input : new Request(input, init);
      if (request.method !== "GET" && request.method !== "HEAD") {
        return new Response(null, { status: 405 });
      }
      const path = new URL(request.url).pathname;
      const asset = path.startsWith("/assets/") || Boolean(extname(path));
      const relative = asset ? path.slice(1) : "index.html";
      if (relative.split("/").some((segment) => !/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(segment))) {
        return new Response(null, { status: 404 });
      }
      const file = join(root, relative);
      try {
        const info = await stat(file);
        if (!info.isFile()) return new Response(null, { status: 404 });
        const contentType = contentTypes[extname(file)] ?? "application/octet-stream";
        const body =
          request.method === "HEAD"
            ? null
            : (Readable.toWeb(createReadStream(file)) as ReadableStream<Uint8Array>);
        return new Response(body, {
          headers: {
            "Content-Type": contentType,
            "Content-Length": String(info.size),
            "Cache-Control": path.startsWith("/assets/")
              ? "public, max-age=31536000, immutable"
              : "no-cache",
          },
        });
      } catch (error) {
        if (missingFile(error)) return new Response(null, { status: 404 });
        throw error;
      }
    },
  };
}
