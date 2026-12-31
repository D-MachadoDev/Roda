import type {
  ApiValidationErrorResponse,
  CreateOrderInput,
  ListOrdersQueryParsed,
  LoginInput,
  OrderDetail,
  PaginatedOrdersResponse,
  RegisterInput,
  UpdateOrderStatusInput,
  WorkshopPublicDTO,
} from "@roda/shared";

export class ApiError extends Error {
  readonly status: number;
  readonly fieldErrors: Record<string, string>;
  readonly code?: string;
  constructor(
    status: number,
    message: string,
    fieldErrors: Record<string, string> = {},
    code?: string,
    readonly currentOrder?: OrderDetail,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.fieldErrors = fieldErrors;
    this.code = code;
  }
}

function isErrorPayload(
  value: unknown,
): value is Partial<ApiValidationErrorResponse> & { code?: unknown; currentOrder?: OrderDetail } {
  return typeof value === "object" && value !== null;
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers,
      cache: "no-store",
      credentials: init.credentials ?? "include",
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
    const code = typeof payload.code === "string" ? payload.code : undefined;
    throw new ApiError(response.status, message, fieldErrors, code, payload.currentOrder);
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

export async function createOrderWithAttempt(
  workshopId: string,
  attemptKey: string,
  input: CreateOrderInput,
): Promise<OrderDetail> {
  return apiRequest<OrderDetail>(`/api/orders/attempts/${encodeURIComponent(attemptKey)}`, {
    method: "PUT",
    headers: { "X-Expected-Workshop-Id": workshopId },
    body: JSON.stringify(input),
  });
}

export async function getOrderAttempt(
  workshopId: string,
  attemptKey: string,
): Promise<OrderDetail | null> {
  try {
    return await apiRequest<OrderDetail>(`/api/orders/attempts/${encodeURIComponent(attemptKey)}`, {
      method: "GET",
      headers: { "X-Expected-Workshop-Id": workshopId },
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404 && error.code === "ATTEMPT_NOT_VISIBLE") {
      return null;
    }
    throw error;
  }
}

export async function listOrders(
  workshopId: string,
  query: ListOrdersQueryParsed,
  signal?: AbortSignal,
): Promise<PaginatedOrdersResponse> {
  const params = new URLSearchParams();
  params.set("page", String(query.page));
  params.set("pageSize", String(query.pageSize));
  if (query.q) {
    params.set("q", query.q);
  }
  if (query.status) {
    params.set("status", query.status);
  }
  return apiRequest<PaginatedOrdersResponse>(`/api/orders?${params.toString()}`, {
    method: "GET",
    headers: { "X-Expected-Workshop-Id": workshopId },
    signal,
  });
}

export async function getOrderDetail(
  orderId: OrderDetail["id"],
  signal: AbortSignal,
): Promise<OrderDetail | null> {
  try {
    return await apiRequest<OrderDetail>(`/api/orders/${encodeURIComponent(orderId)}`, { signal });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export async function deleteOrderPhoto(orderId: string, workshopId: string, photoId: string) {
  await apiRequest<null>(
    `/api/orders/${encodeURIComponent(orderId)}/photos/${encodeURIComponent(photoId)}`,
    {
      method: "DELETE",
      headers: { "X-Expected-Workshop-Id": workshopId },
      signal: AbortSignal.timeout(15_000),
    },
  );
}

export async function updateOrderStatus(
  orderId: OrderDetail["id"],
  input: UpdateOrderStatusInput,
): Promise<OrderDetail> {
  return apiRequest<OrderDetail>(`/api/orders/${encodeURIComponent(orderId)}/status`, {
    method: "PATCH",
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(15_000),
  });
}
