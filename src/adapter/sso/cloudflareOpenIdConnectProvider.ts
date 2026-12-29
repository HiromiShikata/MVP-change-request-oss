import type {
  OpenIdConnectProvider,
  OpenIdConnectVerifiedClaims,
} from "../../domain/usecase/adapter-interface/openIdConnectProvider";
import { assertOutboundHttpsUrl } from "./outboundUrlGuard";

const REQUEST_TIMEOUT_MS = 10000;
const MAX_RESPONSE_BYTES = 1024 * 1024;
const MAX_REDIRECT_HOPS = 5;
const JWKS_TTL_MS = 60 * 60 * 1000;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const SCOPE = "openid email profile";
const KEY_MISMATCH = "OpenID Connect ID token key does not match its algorithm";
const MALFORMED_ID_TOKEN = "OpenID Connect ID token is malformed";

type HashName = "SHA-256" | "SHA-384" | "SHA-512";
type VerificationSpec =
  | { kind: "rsa-pkcs1"; hash: HashName }
  | { kind: "rsa-pss"; hash: HashName; saltLength: number }
  | { kind: "ecdsa"; hash: HashName; curve: "P-256" | "P-384" };

const VERIFICATION_SPECS = new Map<string, VerificationSpec>([
  ["RS256", { kind: "rsa-pkcs1", hash: "SHA-256" }],
  ["RS384", { kind: "rsa-pkcs1", hash: "SHA-384" }],
  ["RS512", { kind: "rsa-pkcs1", hash: "SHA-512" }],
  ["PS256", { kind: "rsa-pss", hash: "SHA-256", saltLength: 32 }],
  ["PS384", { kind: "rsa-pss", hash: "SHA-384", saltLength: 48 }],
  ["PS512", { kind: "rsa-pss", hash: "SHA-512", saltLength: 64 }],
  ["ES256", { kind: "ecdsa", hash: "SHA-256", curve: "P-256" }],
  ["ES384", { kind: "ecdsa", hash: "SHA-384", curve: "P-384" }],
]);

type JwksKey = { kid: string; jwk: JsonWebKey };
type JwksCacheEntry = { keys: JwksKey[]; expiresAtMs: number };
type Discovery = {
  authorizationEndpoint: string;
  tokenEndpoint: string;
  jwksUri: string;
};
type AuthorizationInput = Parameters<
  OpenIdConnectProvider["buildAuthorizationUrl"]
>[0];
type ExchangeInput = Parameters<
  OpenIdConnectProvider["exchangeCodeForVerifiedClaims"]
>[0];

export class CloudflareOpenIdConnectProvider implements OpenIdConnectProvider {
  private readonly fetcher: typeof fetch;
  private readonly now: () => Date;
  private readonly jwksByUri = new Map<string, JwksCacheEntry>();

  constructor(options: { fetch: typeof fetch; now: () => Date }) {
    this.fetcher = options.fetch;
    this.now = options.now;
  }

  async buildAuthorizationUrl(input: AuthorizationInput): Promise<string> {
    const discovery = await this.loadDiscovery(input.issuer);
    const url = new URL(discovery.authorizationEndpoint);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("client_id", input.clientId);
    url.searchParams.set("redirect_uri", input.redirectUri);
    url.searchParams.set("scope", SCOPE);
    url.searchParams.set("state", input.state);
    url.searchParams.set("nonce", input.nonce);
    url.searchParams.set("code_challenge", input.codeChallenge);
    url.searchParams.set("code_challenge_method", "S256");
    return url.href;
  }

  async exchangeCodeForVerifiedClaims(
    input: ExchangeInput,
  ): Promise<OpenIdConnectVerifiedClaims> {
    const discovery = await this.loadDiscovery(input.issuer);
    const form = new URLSearchParams({
      grant_type: "authorization_code",
      code: input.code,
      redirect_uri: input.redirectUri,
      client_id: input.clientId,
      client_secret: input.clientSecret,
      code_verifier: input.codeVerifier,
    });
    const tokenText = await requestText(this.fetcher, discovery.tokenEndpoint, {
      method: "POST",
      body: form.toString(),
      followRedirects: false,
    });
    const token = parseJsonObject(
      tokenText,
      "OpenID Connect token response is not a JSON object",
    );
    if (typeof token.id_token !== "string") {
      throw new Error("OpenID Connect token response has no ID token");
    }
    const payload = await this.verifiedPayload(
      token.id_token,
      discovery.jwksUri,
    );
    return toVerifiedClaims(payload);
  }

  private async loadDiscovery(issuer: string): Promise<Discovery> {
    const text = await requestText(
      this.fetcher,
      `${issuer}/.well-known/openid-configuration`,
      { method: "GET", followRedirects: true },
    );
    const document = parseJsonObject(
      text,
      "OpenID Connect discovery is not a JSON object",
    );
    if (document.issuer !== issuer) {
      throw new Error(
        "OpenID Connect discovery issuer does not match the configured issuer",
      );
    }
    return {
      authorizationEndpoint: endpointOf(document.authorization_endpoint),
      tokenEndpoint: endpointOf(document.token_endpoint),
      jwksUri: endpointOf(document.jwks_uri),
    };
  }

  private async verifiedPayload(
    idToken: string,
    jwksUri: string,
  ): Promise<Record<string, unknown>> {
    const match = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]*)$/.exec(
      idToken,
    );
    if (match === null) {
      throw new Error(MALFORMED_ID_TOKEN);
    }
    const [, headerPart = "", payloadPart = "", signaturePart = ""] = match;
    const header = decodeIdTokenJsonObject(headerPart);
    const spec =
      typeof header.alg === "string"
        ? VERIFICATION_SPECS.get(header.alg)
        : undefined;
    if (spec === undefined) {
      throw new Error("OpenID Connect ID token algorithm is not allowed");
    }
    if (typeof header.kid !== "string") {
      throw new Error("OpenID Connect ID token has no key id");
    }
    const jwk = await this.signingKeyFor(jwksUri, header.kid);
    const key = await importVerificationKey(spec, jwk);
    const valid = await crypto.subtle.verify(
      verifyParamsOf(spec),
      key,
      base64UrlToBytes(signaturePart),
      new TextEncoder().encode(`${headerPart}.${payloadPart}`),
    );
    if (!valid) {
      throw new Error("OpenID Connect ID token signature is invalid");
    }
    return decodeIdTokenJsonObject(payloadPart);
  }

  private async signingKeyFor(
    jwksUri: string,
    kid: string,
  ): Promise<JsonWebKey> {
    let fetchedNow = false;
    let entry = this.jwksByUri.get(jwksUri);
    if (entry === undefined || this.now().getTime() >= entry.expiresAtMs) {
      entry = await this.fetchJwks(jwksUri);
      fetchedNow = true;
    }
    let found = entry.keys.find((key) => key.kid === kid);
    if (found === undefined && !fetchedNow) {
      entry = await this.fetchJwks(jwksUri);
      found = entry.keys.find((key) => key.kid === kid);
    }
    if (found === undefined) {
      throw new Error("OpenID Connect signing key was not found in the JWKS");
    }
    return found.jwk;
  }

  private async fetchJwks(jwksUri: string): Promise<JwksCacheEntry> {
    const text = await requestText(this.fetcher, jwksUri, {
      method: "GET",
      followRedirects: true,
    });
    const document = parseJsonObject(
      text,
      "OpenID Connect JWKS is not a JSON object",
    );
    if (!Array.isArray(document.keys)) {
      throw new Error("OpenID Connect JWKS has no keys array");
    }
    const keys = document.keys.flatMap((raw: unknown): JwksKey[] =>
      isRecord(raw) && typeof raw.kid === "string"
        ? [{ kid: raw.kid, jwk: raw as unknown as JsonWebKey }]
        : [],
    );
    const entry = {
      keys,
      expiresAtMs: this.now().getTime() + JWKS_TTL_MS,
    };
    this.jwksByUri.set(jwksUri, entry);
    return entry;
  }
}

async function requestText(
  fetcher: typeof fetch,
  url: string,
  options: { method: "GET" | "POST"; body?: string; followRedirects: boolean },
): Promise<string> {
  return withRequestTimeout(async (signal) => {
    let target = assertOutboundHttpsUrl(url);
    for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
      const response = await fetcher(target.href, {
        method: options.method,
        body: options.body,
        headers:
          options.body === undefined
            ? { accept: "application/json" }
            : {
                accept: "application/json",
                "content-type": "application/x-www-form-urlencoded",
              },
        redirect: "manual",
        signal,
      });
      const location = response.headers.get("location");
      if (location !== null && REDIRECT_STATUSES.has(response.status)) {
        await response.body?.cancel();
        if (!options.followRedirects) {
          throw new Error("OpenID Connect token request was redirected");
        }
        target = assertOutboundHttpsUrl(new URL(location, target).href);
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error(
          `OpenID Connect request failed with HTTP ${response.status}`,
        );
      }
      return readBoundedText(response);
    }
    throw new Error("OpenID Connect request followed too many redirects");
  });
}

async function withRequestTimeout<T>(
  run: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await run(controller.signal);
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error("OpenID Connect request timed out");
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function readBoundedText(response: Response): Promise<string> {
  const declaredLength = response.headers.get("content-length");
  if (declaredLength !== null && Number(declaredLength) > MAX_RESPONSE_BYTES) {
    await response.body?.cancel();
    throw new Error("OpenID Connect response is larger than the limit");
  }
  const reader = response.body?.getReader();
  if (reader === undefined) {
    return "";
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    total += value.byteLength;
    if (total > MAX_RESPONSE_BYTES) {
      await reader.cancel();
      throw new Error("OpenID Connect response is larger than the limit");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

function parseJsonObject(
  text: string,
  failure: string,
): Record<string, unknown> {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error(failure);
  }
  if (!isRecord(value)) {
    throw new Error(failure);
  }
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function endpointOf(value: unknown): string {
  if (typeof value !== "string") {
    throw new Error("OpenID Connect discovery document has no endpoint");
  }
  return assertOutboundHttpsUrl(value).href;
}

function base64UrlToBytes(value: string): Uint8Array {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
}

function decodeIdTokenJsonObject(part: string): Record<string, unknown> {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(
      base64UrlToBytes(part),
    );
  } catch {
    throw new Error(MALFORMED_ID_TOKEN);
  }
  return parseJsonObject(text, MALFORMED_ID_TOKEN);
}

async function importVerificationKey(
  spec: VerificationSpec,
  jwk: JsonWebKey,
): Promise<CryptoKey> {
  if (spec.kind === "ecdsa") {
    if (jwk.kty !== "EC" || jwk.crv !== spec.curve) {
      throw new Error(KEY_MISMATCH);
    }
    return crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "ECDSA", namedCurve: spec.curve },
      false,
      ["verify"],
    );
  }
  if (jwk.kty !== "RSA") {
    throw new Error(KEY_MISMATCH);
  }
  const name = spec.kind === "rsa-pss" ? "RSA-PSS" : "RSASSA-PKCS1-v1_5";
  return crypto.subtle.importKey("jwk", jwk, { name, hash: spec.hash }, false, [
    "verify",
  ]);
}

type VerifyParams = Parameters<SubtleCrypto["verify"]>[0];

function verifyParamsOf(spec: VerificationSpec): VerifyParams {
  if (spec.kind === "rsa-pss") {
    return { name: "RSA-PSS", saltLength: spec.saltLength };
  }
  if (spec.kind === "ecdsa") {
    return { name: "ECDSA", hash: spec.hash };
  }
  return { name: "RSASSA-PKCS1-v1_5" };
}

function toVerifiedClaims(
  payload: Record<string, unknown>,
): OpenIdConnectVerifiedClaims {
  const audience = audienceOf(payload.aud);
  if (
    typeof payload.iss !== "string" ||
    typeof payload.sub !== "string" ||
    typeof payload.exp !== "number" ||
    !Number.isFinite(payload.exp) ||
    audience === null
  ) {
    throw new Error("OpenID Connect ID token claims are malformed");
  }
  return {
    issuer: payload.iss,
    subject: payload.sub,
    audience,
    authorizedParty: typeof payload.azp === "string" ? payload.azp : null,
    expiresAt: new Date(payload.exp * 1000).toISOString(),
    nonce: typeof payload.nonce === "string" ? payload.nonce : null,
    email: typeof payload.email === "string" ? payload.email : null,
    emailVerified: payload.email_verified === true,
  };
}

function audienceOf(value: unknown): string[] | null {
  if (typeof value === "string") {
    return [value];
  }
  if (
    Array.isArray(value) &&
    value.every((item): item is string => typeof item === "string")
  ) {
    return value;
  }
  return null;
}
