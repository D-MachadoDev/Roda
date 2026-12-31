export interface D1Meta {
  changes?: number;
  duration?: number;
  last_row_id?: number;
  rows_read?: number;
  rows_written?: number;
}

export interface D1Result<T = Record<string, unknown>> {
  results: T[];
  success: boolean;
  meta: D1Meta;
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run<T = Record<string, unknown>>(): Promise<D1Result<T>>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = Record<string, unknown>>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
}

export interface R2ObjectBody {
  body: ReadableStream<Uint8Array>;
  size: number;
  etag: string;
  httpMetadata?: {
    contentType?: string;
    cacheControl?: string;
  };
}

export interface R2PutOptions {
  httpMetadata?: {
    contentType?: string;
    cacheControl?: string;
  };
}

export interface R2Bucket {
  get(key: string): Promise<R2ObjectBody | null>;
  put(
    key: string,
    value: ArrayBuffer | ArrayBufferView | ReadableStream<Uint8Array> | string,
    options?: R2PutOptions,
  ): Promise<unknown>;
  delete(keys: string | string[]): Promise<void>;
}

export interface Fetcher {
  fetch(input: Request | string | URL, init?: RequestInit): Promise<Response>;
}

export interface Env {
  DB: D1Database;
  PHOTOS: R2Bucket;
  ASSETS?: Fetcher;
  ENVIRONMENT: string;
  ALLOW_SIMULATED_ERRORS?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  PUBLIC_APP_URL?: string;
  ENABLE_DEMO_LOGIN?: string;
  DEMO_WORKSHOP_EMAIL?: string;
}

export function isProductionEnv(env: Env): boolean {
  return env.ENVIRONMENT === "production";
}

export function canSimulateErrors(env: Env): boolean {
  return !isProductionEnv(env) && env.ALLOW_SIMULATED_ERRORS === "true";
}

export function isDemoLoginEnabled(env: Env, url: URL): boolean {
  return (
    env.ENVIRONMENT === "demo-preview" &&
    url.protocol === "http:" &&
    url.hostname === "localhost" &&
    url.origin === env.PUBLIC_APP_URL &&
    env.ENABLE_DEMO_LOGIN === "true" &&
    typeof env.DEMO_WORKSHOP_EMAIL === "string" &&
    env.DEMO_WORKSHOP_EMAIL.trim().length > 0
  );
}
