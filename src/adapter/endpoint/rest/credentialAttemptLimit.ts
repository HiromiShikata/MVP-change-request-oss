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

function limitedResponse(): Response {
  return responseJson(
    { error: "試行回数が多すぎます。しばらく待ってから再度お試しください" },
    429,
    { "retry-after": "60" },
  );
}

export async function credentialAttemptRejection(
  request: Request,
  limiters: CredentialAttemptLimiters,
): Promise<Response | null> {
  const entry = credentialEntryOf(
    request.method,
    new URL(request.url).pathname,
  );
  if (entry === null) return null;
  const address = clientAddressOf(request);
  if (limiters.address) {
    const byAddress = await limiters.address.limit({
      key: JSON.stringify([address]),
    });
    if (!byAddress.success) return limitedResponse();
  }
  if ((entry === "login" || entry === "passwordReset") && limiters.pair) {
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
