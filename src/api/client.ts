export function errorMessage(err: unknown, fallback = "An unexpected error occurred."): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === "string" && err.trim()) return err.trim();
  return fallback;
}

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

/**
 * Checks `res.ok` BEFORE parsing JSON so non-JSON server/proxy errors (e.g. Vite 502 HTML)
 * surface clear status messages instead of `SyntaxError: Unexpected token '<'`.
 */
export async function apiFetch<T>(
  url: string,
  init?: RequestInit & { fallbackError?: string }
): Promise<T> {
  const { fallbackError, ...fetchInit } = init ?? {};
  const res = await fetch(url, fetchInit);
  const contentType = res.headers.get("content-type") || "";
  const isJson = contentType.includes("application/json");

  if (!res.ok) {
    let message = fallbackError || `Request failed (${res.status})`;
    if (isJson) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      if (body?.error) message = body.error;
    } else {
      const text = (await res.text().catch(() => "")).trim();
      if (text && !text.startsWith("<")) {
        message = text.slice(0, 200);
      }
    }
    throw new ApiError(res.status, message);
  }

  if (res.status === 204) {
    return undefined as T;
  }

  return (await res.json()) as T;
}

export function apiJson<T>(
  url: string,
  method: "POST" | "PUT" | "PATCH" | "DELETE",
  body?: unknown,
  options?: { headers?: Record<string, string>; fallbackError?: string; signal?: AbortSignal }
): Promise<T> {
  const headers: Record<string, string> = {
    ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    ...(options?.headers ?? {}),
  };
  return apiFetch<T>(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: options?.signal,
    fallbackError: options?.fallbackError,
  });
}

export interface SseSubscription {
  close: () => void;
}

export function openSseStream<T>(
  url: string,
  handlers: {
    onMessage: (payload: T) => void;
    onError: () => void;
  }
): SseSubscription {
  const es = new EventSource(url);
  es.onmessage = (event) => {
    try {
      const payload = JSON.parse(event.data) as T;
      handlers.onMessage(payload);
    } catch {
      // Ignore malformed SSE events
    }
  };
  es.onerror = () => {
    es.close();
    handlers.onError();
  };
  return {
    close: () => es.close(),
  };
}
