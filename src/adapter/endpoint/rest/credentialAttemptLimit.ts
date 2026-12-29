import { responseJson } from "./response";

export type AttemptLimiter = {
  limit(options: { key: string }): Promise<{ success: boolean }>;
};

export type CredentialAttemptLimiters = {
  pair?: AttemptLimiter;
  address?: AttemptLimiter;
};

type CredentialEntry = "login" | "passwordReset" | "token";

function credentialEntryOf(
  method: string,
  pathname: string,
): CredentialEntry | null {
  if (method === "POST" && pathname === "/api/auth/login") return "login";
  if (method === "POST" && pathname === "/api/auth/password-reset")
    return "passwordReset";
  if (method === "POST" && pathname === "/api/auth/password-reset/confirm")
    return "token";
  if (method === "GET" && /^\/api\/invitations\/[^/]+$/.test(pathname))
    return "token";
  if (method === "POST" && /^\/api\/invitations\/[^/]+\/accept$/.test(pathname))
    return "token";
  return null;
}

function clientAddressOf(request: Request): string {
  return request.headers.get("cf-connecting-ip") ?? "unknown";
}

async function loginEmailOf(request: Request): Promise<string | null> {
  const body = (await request
    .clone()
    .json()
    .catch(() => null)) as { email?: unknown } | null;
  return typeof body?.email === "string"
    ? body.email.trim().toLowerCase()
    : null;
}

function unavailableResponse(): Response {
  return responseJson(
    {
      error:
        "サービスを一時的に利用できません。しばらく待ってから再度お試しください",
    },
    503,
    { "retry-after": "60" },
  );
}

function limitedResponse(): Response {
  return responseJson(
    { error: "試行回数が多すぎます。しばらく待ってから再度お試しください" },
    429,
    { "retry-after": "60" },
  );
}

export async function credentialAttemptRejection(
  request: Request,
  limiters: CredentialAttemptLimiters | "disabled",
): Promise<Response | null> {
  if (limiters === "disabled") return null;
  const pathname = new URL(request.url).pathname;
  const entry = credentialEntryOf(request.method, pathname);
  if (entry === null) return null;
  if (!limiters.pair || !limiters.address) {
    console.error(
      `credential attempt limit bindings are missing; refused ${request.method} ${pathname}`,
    );
    return unavailableResponse();
  }
  const address = clientAddressOf(request);
  const byAddress = await limiters.address.limit({
    key: JSON.stringify([address]),
  });
  if (!byAddress.success) return limitedResponse();
  if (entry === "login" || entry === "passwordReset") {
    const email = await loginEmailOf(request);
    if (email !== null) {
      const pair = await limiters.pair.limit({
        key: JSON.stringify([address, email]),
      });
      if (!pair.success) return limitedResponse();
    }
  }
  return null;
}
