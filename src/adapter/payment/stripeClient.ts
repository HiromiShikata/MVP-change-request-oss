import { encodeStripeForm, type StripeFormObject } from "./stripeForm";

export const STRIPE_API_VERSION = "2026-12-16.endive";
export const STRIPE_DEFAULT_API_BASE_URL = "https://api.stripe.com";

export type StripeClientConfig = {
  secretKey: string;
  apiBaseUrl: string;
  requestTimeoutMs: number;
  maxRetries: number;
  fetch: typeof fetch;
  sleep: (milliseconds: number) => Promise<void>;
};

export class StripeRequestError extends Error {
  readonly operation: string;
  readonly httpStatus: number | null;
  readonly stripeErrorCode: string | null;

  constructor(input: {
    operation: string;
    httpStatus: number | null;
    stripeErrorCode: string | null;
  }) {
    const detail =
      input.httpStatus === null
        ? "no response (network error or timeout)"
        : `HTTP ${input.httpStatus}${input.stripeErrorCode === null ? "" : `, code ${input.stripeErrorCode}`}`;
    super(`Stripe ${input.operation} failed: ${detail}`);
    this.name = "StripeRequestError";
    this.operation = input.operation;
    this.httpStatus = input.httpStatus;
    this.stripeErrorCode = input.stripeErrorCode;
  }
}

export type StripeRequest = {
  operation: string;
  method: "GET" | "POST";
  path: string;
  params?: StripeFormObject;
  idempotencyKey?: string;
};

export function isRetryableStripeStatus(status: number): boolean {
  return status === 409 || status === 429 || status >= 500;
}

export function stripeRetryDelayMilliseconds(attempt: number): number {
  return 500 * 2 ** attempt;
}

export class StripeClient {
  constructor(private readonly config: StripeClientConfig) {}

  async request<T>(request: StripeRequest): Promise<T> {
    if (request.method === "POST" && request.idempotencyKey === undefined)
      throw new Error(
        `Stripe ${request.operation} POST requires an idempotency key`,
      );
    const attempts = this.config.maxRetries + 1;
    for (let attempt = 0; ; attempt++) {
      const outcome = await this.attempt(request);
      if (outcome.kind === "success") return outcome.body as T;
      const retryable =
        outcome.kind === "network" ||
        isRetryableStripeStatus(outcome.httpStatus);
      if (!retryable || attempt + 1 >= attempts)
        throw new StripeRequestError({
          operation: request.operation,
          httpStatus: outcome.kind === "network" ? null : outcome.httpStatus,
          stripeErrorCode:
            outcome.kind === "network" ? null : outcome.stripeErrorCode,
        });
      await this.config.sleep(stripeRetryDelayMilliseconds(attempt));
    }
  }

  private async attempt(
    request: StripeRequest,
  ): Promise<
    | { kind: "success"; body: unknown }
    | { kind: "network" }
    | { kind: "http"; httpStatus: number; stripeErrorCode: string | null }
  > {
    const url = this.urlFor(request);
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.config.secretKey}`,
      "Stripe-Version": STRIPE_API_VERSION,
    };
    const init: RequestInit = {
      method: request.method,
      headers,
      signal: AbortSignal.timeout(this.config.requestTimeoutMs),
    };
    if (request.method === "POST") {
      headers["Content-Type"] = "application/x-www-form-urlencoded";
      headers["Idempotency-Key"] = request.idempotencyKey ?? "";
      init.body = encodeStripeForm(request.params ?? {}).toString();
    }
    let response: Response;
    try {
      response = await this.config.fetch(url, init);
    } catch {
      return { kind: "network" };
    }
    if (response.ok) {
      try {
        return { kind: "success", body: await response.json() };
      } catch {
        throw new StripeRequestError({
          operation: request.operation,
          httpStatus: response.status,
          stripeErrorCode: null,
        });
      }
    }
    return {
      kind: "http",
      httpStatus: response.status,
      stripeErrorCode: await readStripeErrorCode(response),
    };
  }

  private urlFor(request: StripeRequest): string {
    const base = `${this.config.apiBaseUrl}${request.path}`;
    if (request.method === "POST" || request.params === undefined) return base;
    return `${base}?${encodeStripeForm(request.params).toString()}`;
  }
}

async function readStripeErrorCode(response: Response): Promise<string | null> {
  try {
    const body = (await response.json()) as { error?: { code?: unknown } };
    const code = body.error?.code;
    return typeof code === "string" && /^[a-z_]{1,64}$/.test(code)
      ? code
      : null;
  } catch {
    return null;
  }
}
