import type {
  ApiValidationErrorResponse,
  LoginInput,
  RegisterInput,
  WorkshopPublicDTO,
} from "@roda/shared";

export class ApiError extends Error {
  readonly status: number;
  readonly fieldErrors: Record<string, string>;
  constructor(status: number, message: string, fieldErrors: Record<string, string> = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.fieldErrors = fieldErrors;
  }
}

function isErrorPayload(value: unknown): value is Partial<ApiValidationErrorResponse> {
  return typeof value === "object" && value !== null;
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers,
      credentials: "include",
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }
    throw new ApiError(
      0,
      "No fue posible conectar con el servidor. Verifica tu conexión e inténtalo de nuevo.",
    );
  }

  let data: unknown = null;
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    try {
      data = await response.json();
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const payload = isErrorPayload(data) ? data : {};
    const message =
      typeof payload.message === "string" && payload.message.length > 0
        ? payload.message
        : `Error del servidor (HTTP ${response.status}).`;
    const fieldErrors =
      payload.fieldErrors && typeof payload.fieldErrors === "object" ? payload.fieldErrors : {};
    throw new ApiError(response.status, message, fieldErrors);
  }

  return data as T;
}

export async function fetchCurrentWorkshop(
  signal?: AbortSignal,
): Promise<WorkshopPublicDTO | null> {
  try {
    const res = await apiRequest<{ workshop: WorkshopPublicDTO }>("/api/auth/me", { signal });
    return res.workshop;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      return null;
    }
    throw error;
  }
}

export async function registerWorkshop(input: RegisterInput): Promise<WorkshopPublicDTO> {
  const res = await apiRequest<{ workshop: WorkshopPublicDTO }>("/api/auth/register", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return res.workshop;
}

export async function loginWorkshop(input: LoginInput): Promise<WorkshopPublicDTO> {
  const res = await apiRequest<{ workshop: WorkshopPublicDTO }>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return res.workshop;
}

export async function logoutWorkshop(): Promise<void> {
  await apiRequest<{ ok: boolean }>("/api/auth/logout", {
    method: "POST",
  });
}
