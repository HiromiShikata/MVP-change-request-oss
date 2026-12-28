import type { RowError } from "../../domain/types";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly rows: RowError[] = [],
  ) {
    super(message);
  }
}

export async function apiRequest<T>(
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const init: RequestInit = { method, credentials: "same-origin" };
  if (body instanceof FormData) {
    init.body = body;
  } else if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers = { "content-type": "application/json" };
  }
  const response = await fetch(path, init);
  const text = await response.text();
  const data = text ? JSON.parse(text) : null;
  if (!response.ok) {
    throw new ApiError(
      response.status,
      data?.error ?? `通信に失敗しました (${response.status})`,
      data?.rows ?? [],
    );
  }
  return data as T;
}
