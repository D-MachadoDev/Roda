import { crc32, inflateSync } from "node:zlib";

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const MAX_PIXELS = 24_000_000;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const MAX_PHOTO_JSON_BYTES = Math.ceil(MAX_PHOTO_BYTES / 3) * 4 + 4096;

type PhotoMime = "image/png" | "image/jpeg" | "image/webp";

function allowedDimensions(width: number, height: number): boolean {
  return width > 0 && height > 0 && width * height <= MAX_PIXELS;
}

function stripPngMetadata(bytes: Buffer): Buffer | null {
  if (!bytes.subarray(0, 8).equals(PNG_SIGNATURE)) return null;
  const retained: Buffer[] = [PNG_SIGNATURE];
  let offset = 8;
  const imageChunks: Buffer[] = [];
  let geometry: number[][] = [];
  let sawHeader = false;
  while (offset + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString("latin1", offset + 4, offset + 8);
    const start = offset + 8;
    const end = start + length;
    if (end + 4 > bytes.length || !/^[A-Za-z]{4}$/.test(type)) return null;
    if (crc32(bytes.subarray(offset + 4, end)) !== bytes.readUInt32BE(end)) return null;
    const chunk = bytes.subarray(offset, end + 4);
    if (!sawHeader) {
      if (type !== "IHDR" || length !== 13) return null;
      const width = bytes.readUInt32BE(start);
      const height = bytes.readUInt32BE(start + 4);
      if (!allowedDimensions(width, height)) return null;
      const validDepths: Record<number, readonly number[]> = {
        0: [1, 2, 4, 8, 16],
        2: [8, 16],
        3: [1, 2, 4, 8],
        4: [8, 16],
        6: [8, 16],
      };
      const color = bytes.readUInt8(start + 9);
      const depth = bytes.readUInt8(start + 8);
      if (
        !validDepths[color]?.includes(depth) ||
        bytes[start + 10] !== 0 ||
        bytes[start + 11] !== 0 ||
        bytes.readUInt8(start + 12) > 1
      )
        return null;
      retained.push(chunk);
      const channels = [1, 0, 3, 1, 2, 0, 4][color] ?? 0;
      const passes =
        bytes[start + 12] === 0
          ? [[0, 0, 1, 1]]
          : [
              [0, 0, 8, 8],
              [4, 0, 8, 8],
              [0, 4, 4, 8],
              [2, 0, 4, 4],
              [0, 2, 2, 4],
              [1, 0, 2, 2],
              [0, 1, 1, 2],
            ];
      geometry = passes.flatMap(([x = 0, y = 0, dx = 1, dy = 1]) => {
        if (x >= width || y >= height) return [];
        return [
          [
            Math.ceil((Math.ceil((width - x) / dx) * depth * channels) / 8) + 1,
            Math.ceil((height - y) / dy),
          ],
        ];
      });
      sawHeader = true;
    } else if (type === "IEND") {
      if (length !== 0 || end + 4 !== bytes.length || !validPngPixels(imageChunks, geometry))
        return null;
      retained.push(chunk);
      return Buffer.concat(retained);
    } else if (type === "IDAT" || type === "PLTE" || type === "tRNS") {
      if (type === "IDAT") imageChunks.push(bytes.subarray(start, end));
      retained.push(chunk);
    } else if (type[0] === type[0]?.toUpperCase()) {
      // Critical chunks change how to decode the pixels. Do not silently skip them.
      return null;
    }
    offset = end + 4;
  }
  return null;
}

function validPngPixels(chunks: Buffer[], geometry: number[][]): boolean {
  const length = geometry.reduce((total, [stride = 0, rows = 0]) => total + stride * rows, 0);
  if (chunks.length === 0 || length === 0 || length > 64 * 1024 * 1024) return false;
  try {
    const buffer = inflateSync(Buffer.concat(chunks), { maxOutputLength: length });
    if (buffer.length !== length) return false;
    let offset = 0;
    for (const [stride = 0, rows = 0] of geometry) {
      for (let row = 0; row < rows; row++) {
        if (buffer.readUInt8(offset) > 4) return false;
        offset += stride;
      }
    }
    return true;
  } catch {
    return false;
  }
}

const JPEG_FRAME_MARKERS = new Set([0xc0, 0xc1, 0xc2]);

function stripJpegMetadata(bytes: Buffer): Buffer | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const retained = [bytes.subarray(0, 2)];
  let offset = 2;
  let sawFrame = false;
  let sawScan = false;
  while (offset + 2 <= bytes.length) {
    const markerStart = offset;
    if (bytes[offset++] !== 0xff) return null;
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === 0xd9) {
      if (!sawScan || offset !== bytes.length) return null;
      retained.push(bytes.subarray(markerStart, offset));
      return Buffer.concat(retained);
    }
    if (
      marker === undefined ||
      marker < 0xc0 ||
      marker === 0xd8 ||
      (marker >= 0xd0 && marker <= 0xd7)
    ) {
      return null;
    }
    if (offset + 2 > bytes.length) return null;
    const length = bytes.readUInt16BE(offset);
    const end = offset + length;
    if (length < 2 || end > bytes.length) return null;
    const start = offset + 2;
    if (JPEG_FRAME_MARKERS.has(marker)) {
      if (sawFrame || length < 11 || length !== 8 + 3 * bytes.readUInt8(start + 5)) return null;
      if (!allowedDimensions(bytes.readUInt16BE(start + 3), bytes.readUInt16BE(start + 1)))
        return null;
      sawFrame = true;
    }

    const applicationMarker = marker >= 0xe0 && marker <= 0xef;
    const adobeColorMarker =
      marker === 0xee && length === 14 && bytes.toString("latin1", start, start + 5) === "Adobe";
    if ((!applicationMarker || adobeColorMarker) && marker !== 0xfe) {
      retained.push(bytes.subarray(markerStart, end));
    }
    offset = end;
    if (marker === 0xda) {
      if (!sawFrame || length < 8 || length !== 6 + 2 * bytes.readUInt8(start)) return null;
      const scanStart = offset;
      while (offset + 1 < bytes.length) {
        if (bytes[offset] !== 0xff) {
          offset++;
          continue;
        }
        const next = bytes.readUInt8(offset + 1);
        if (next !== 0x00 && !(next >= 0xd0 && next <= 0xd7)) break;
        offset += 2;
      }
      if (offset === scanStart) return null;
      retained.push(bytes.subarray(scanStart, offset));
      sawScan = true;
    }
  }
  return null;
}

interface Dimensions {
  width: number;
  height: number;
}

function webpDimensions(type: string, payload: Buffer): Dimensions | null {
  if (type === "VP8 ") {
    if (
      payload.length <= 10 ||
      (payload.readUInt8(0) & 1) !== 0 ||
      payload.readUIntBE(3, 3) !== 0x9d012a
    )
      return null;
    return { width: payload.readUInt16LE(6) & 0x3fff, height: payload.readUInt16LE(8) & 0x3fff };
  }
  if (payload.length <= 5 || payload[0] !== 0x2f) return null;
  const dimensions = payload.readUInt32LE(1);
  if (dimensions >>> 29) return null;
  return { width: (dimensions & 0x3fff) + 1, height: ((dimensions >>> 14) & 0x3fff) + 1 };
}

function stripWebpMetadata(bytes: Buffer): Buffer | null {
  if (
    bytes.length < 12 ||
    bytes.toString("latin1", 0, 4) !== "RIFF" ||
    bytes.toString("latin1", 8, 12) !== "WEBP" ||
    bytes.readUInt32LE(4) !== bytes.length - 8
  )
    return null;
  const header = Buffer.from(bytes.subarray(0, 12));
  const retained: Buffer[] = [header];
  let offset = 12;
  let canvas: Dimensions | null = null;
  let picture: Dimensions | null = null;
  let alpha = false;
  while (offset + 8 <= bytes.length) {
    const type = bytes.toString("latin1", offset, offset + 4);
    const length = bytes.readUInt32LE(offset + 4);
    const start = offset + 8;
    const next = start + length + (length % 2);
    if (next > bytes.length) return null;
    const payload = bytes.subarray(start, start + length);
    if (type === "VP8X") {
      if (offset !== 12 || length !== 10 || (payload.readUInt8(0) & 0xc3) !== 0) return null;
      canvas = { width: payload.readUIntLE(4, 3) + 1, height: payload.readUIntLE(7, 3) + 1 };
      const chunk = Buffer.from(bytes.subarray(offset, next));
      chunk[8] = payload.readUInt8(0) & 0x10; // Preserve alpha, clear EXIF/XMP/ICC flags.
      retained.push(chunk);
    } else if (type === "VP8 " || type === "VP8L") {
      if (picture || (alpha && type === "VP8L")) return null;
      picture = webpDimensions(type, payload);
      if (!picture) return null;
      retained.push(bytes.subarray(offset, next));
    } else if (type === "ALPH") {
      if (!canvas || picture || alpha || length === 0) return null;
      alpha = true;
      retained.push(bytes.subarray(offset, next));
    } else if (type === "ANIM" || type === "ANMF") {
      return null;
    }
    offset = next;
  }
  if (!picture || offset !== bytes.length || !allowedDimensions(picture.width, picture.height))
    return null;
  if (canvas && (canvas.width !== picture.width || canvas.height !== picture.height)) return null;
  const output = Buffer.concat(retained);
  output.writeUInt32LE(output.length - 8, 4);
  return output;
}

const imageFormats = {
  "image/png": stripPngMetadata,
  "image/jpeg": stripJpegMetadata,
  "image/webp": stripWebpMetadata,
};

interface PhotoUpload {
  bytes: Buffer;
  mime: PhotoMime;
  caption: string | null;
  visibleToCustomer: boolean;
}

type PhotoParseResult =
  | { ok: true; photo: PhotoUpload }
  | { ok: false; status: number; message: string };

export function parsePhotoUpload(input: unknown): PhotoParseResult {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false, status: 400, message: "Envía una foto en formato JSON." };
  }
  const { dataUrl, caption, visibleToCustomer } = input as Record<string, unknown>;
  if (caption != null && (typeof caption !== "string" || caption.trim().length > 200)) {
    return {
      ok: false,
      status: 400,
      message: "La descripción de la foto admite hasta 200 caracteres.",
    };
  }
  if (visibleToCustomer !== undefined && typeof visibleToCustomer !== "boolean") {
    return { ok: false, status: 400, message: "Elige si la foto se comparte con el cliente." };
  }
  const encoded =
    typeof dataUrl === "string"
      ? /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl)
      : null;
  const mime = encoded?.[1] as PhotoMime | undefined;
  const base64 = encoded?.[2];
  if (!mime || !base64 || base64.length % 4 !== 0) {
    return { ok: false, status: 400, message: "Envía una imagen JPG, PNG o WebP válida." };
  }

  const decoded = Buffer.from(base64, "base64");
  if (decoded.length > MAX_PHOTO_BYTES) {
    return { ok: false, status: 413, message: "La foto no puede superar los 5 MB." };
  }
  const bytes = decoded.toString("base64") === base64 ? imageFormats[mime](decoded) : null;
  if (!bytes)
    return { ok: false, status: 400, message: "El archivo no corresponde a una imagen válida." };
  return {
    ok: true,
    photo: {
      bytes,
      mime,
      caption: (typeof caption === "string" && caption.trim()) || null,
      visibleToCustomer: visibleToCustomer === true,
    },
  };
}
