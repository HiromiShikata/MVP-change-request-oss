import {
  createHash,
  createSign,
  generateKeyPairSync,
  type KeyObject,
  randomBytes,
} from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { CloudflareOpenIdConnectProvider } from "./cloudflareOpenIdConnectProvider";

const PUBLIC_HOST = "idp.example.com";
const ISSUER = `https://${PUBLIC_HOST}`;
const AUTHORIZATION_ENDPOINT = `${ISSUER}/authorize`;
const TOKEN_ENDPOINT = `${ISSUER}/token`;
const JWKS_URI = `${ISSUER}/jwks`;
const CLIENT_ID = "client-id-example";
const CLIENT_SECRET = "client-secret-example-value";
const REDIRECT_URI = "https://app.example.com/sso/callback";
const SUBJECT = "subject-example-1";
const EMAIL = "user-example@example.com";
const ID_TOKEN_LIFETIME_SECONDS = 600;

type SigningKey = { kid: string; privateKey: KeyObject; jwk: JsonWebKey };

type IssuedCode = {
  redirectUri: string;
  nonce: string;
  codeChallenge: string;
  used: boolean;
};

type DisposableIdpState = {
  signingKey: SigningKey;
  publishedKeys: SigningKey[];
  discoveryRedirectTo: string | null;
  codes: Map<string, IssuedCode>;
  requests: string[];
};

type Harness = {
  server: Server;
  state: DisposableIdpState;
  serverErrors: unknown[];
  routedUrls: string[];
  fetch: typeof fetch;
  port: number;
};

function createSigningKey(kid: string): SigningKey {
  const { privateKey, publicKey } = generateKeyPairSync("ec", {
    namedCurve: "P-256",
  });
  return {
    kid,
    privateKey,
    jwk: {
      ...publicKey.export({ format: "jwk" }),
      kid,
      alg: "ES256",
      use: "sig",
    },
  };
}

function base64UrlJson(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function signIdToken(key: SigningKey, claims: Record<string, unknown>): string {
  const signingInput = `${base64UrlJson({ alg: "ES256", kid: key.kid, typ: "JWT" })}.${base64UrlJson(claims)}`;
  const signature = createSign("SHA256")
    .update(signingInput)
    .sign({ key: key.privateKey, dsaEncoding: "ieee-p1363" });
  return `${signingInput}.${signature.toString("base64url")}`;
}

function s256Challenge(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req as AsyncIterable<Buffer>) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function handleIdpRequest(
  state: DisposableIdpState,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const url = new URL(req.url ?? "/", "http://disposable-idp.invalid");
  state.requests.push(`${req.method} ${url.pathname}`);

  if (
    req.method === "GET" &&
    url.pathname === "/.well-known/openid-configuration"
  ) {
    if (state.discoveryRedirectTo !== null) {
      res.writeHead(302, { location: state.discoveryRedirectTo });
      res.end();
      return;
    }
    sendJson(res, 200, {
      issuer: ISSUER,
      authorization_endpoint: AUTHORIZATION_ENDPOINT,
      token_endpoint: TOKEN_ENDPOINT,
      jwks_uri: JWKS_URI,
    });
    return;
  }

  if (req.method === "GET" && url.pathname === "/jwks") {
    sendJson(res, 200, {
      keys: state.publishedKeys.map((key) => key.jwk),
    });
    return;
  }

  if (req.method === "GET" && url.pathname === "/authorize") {
    const params = url.searchParams;
    const redirectUri = params.get("redirect_uri");
    if (
      params.get("response_type") !== "code" ||
      params.get("client_id") !== CLIENT_ID ||
      params.get("code_challenge_method") !== "S256" ||
      redirectUri !== REDIRECT_URI
    ) {
      sendJson(res, 400, { error: "invalid_request" });
      return;
    }
    const code = randomBytes(24).toString("base64url");
    state.codes.set(code, {
      redirectUri,
      nonce: params.get("nonce") ?? "",
      codeChallenge: params.get("code_challenge") ?? "",
      used: false,
    });
    const target = new URL(redirectUri);
    target.searchParams.set("code", code);
    target.searchParams.set("state", params.get("state") ?? "");
    res.writeHead(302, { location: target.href });
    res.end();
    return;
  }

  if (req.method === "POST" && url.pathname === "/token") {
    const form = new URLSearchParams(await readBody(req));
    const issued = state.codes.get(form.get("code") ?? "");
    const accepted =
      issued !== undefined &&
      !issued.used &&
      form.get("grant_type") === "authorization_code" &&
      form.get("client_id") === CLIENT_ID &&
      form.get("client_secret") === CLIENT_SECRET &&
      form.get("redirect_uri") === issued.redirectUri &&
      s256Challenge(form.get("code_verifier") ?? "") === issued.codeChallenge;
    if (issued === undefined || !accepted) {
      sendJson(res, 400, { error: "invalid_grant" });
      return;
    }
    issued.used = true;
    const nowSeconds = Math.floor(Date.now() / 1000);
    sendJson(res, 200, {
      token_type: "Bearer",
      access_token: randomBytes(16).toString("base64url"),
      id_token: signIdToken(state.signingKey, {
        iss: ISSUER,
        sub: SUBJECT,
        aud: CLIENT_ID,
        azp: CLIENT_ID,
        iat: nowSeconds,
        exp: nowSeconds + ID_TOKEN_LIFETIME_SECONDS,
        nonce: issued.nonce,
        email: EMAIL,
        email_verified: true,
      }),
    });
    return;
  }

  sendJson(res, 404, { error: "not_found" });
}

function resolverFetch(port: number, routedUrls: string[]): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const target = new URL(
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url,
    );
    routedUrls.push(target.href);
    if (target.protocol !== "https:" || target.hostname !== PUBLIC_HOST) {
      throw new Error(`test resolver does not route ${target.href}`);
    }
    return fetch(
      `http://127.0.0.1:${port}${target.pathname}${target.search}`,
      init,
    );
  }) as typeof fetch;
}

async function startHarness(): Promise<Harness> {
  const state: DisposableIdpState = {
    signingKey: createSigningKey("key-initial"),
    publishedKeys: [],
    discoveryRedirectTo: null,
    codes: new Map(),
    requests: [],
  };
  state.publishedKeys = [state.signingKey];
  const serverErrors: unknown[] = [];
  const server = createServer((req, res) => {
    handleIdpRequest(state, req, res).catch((error: unknown) => {
      serverErrors.push(error);
      res.writeHead(500);
      res.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  const routedUrls: string[] = [];
  return {
    server,
    state,
    serverErrors,
    routedUrls,
    fetch: resolverFetch(port, routedUrls),
    port,
  };
}

async function signInUntilCode(
  harness: Harness,
  provider: CloudflareOpenIdConnectProvider,
  verifier: string,
): Promise<{ code: string; nonce: string }> {
  const state = randomBytes(16).toString("base64url");
  const nonce = randomBytes(16).toString("base64url");
  const authorizationUrl = await provider.buildAuthorizationUrl({
    issuer: ISSUER,
    clientId: CLIENT_ID,
    redirectUri: REDIRECT_URI,
    state,
    nonce,
    codeChallenge: s256Challenge(verifier),
  });
  const response = await harness.fetch(authorizationUrl, {
    redirect: "manual",
  });
  await response.body?.cancel();
  expect(response.status).toBe(302);
  const location = response.headers.get("location");
  expect(location).not.toBeNull();
  const redirected = new URL(location ?? "");
  expect(redirected.href.startsWith(REDIRECT_URI)).toBe(true);
  expect(redirected.searchParams.get("state")).toBe(state);
  const code = redirected.searchParams.get("code");
  expect(code).not.toBeNull();
  return { code: code ?? "", nonce };
}

describe("CloudflareOpenIdConnectProvider against a disposable OpenID Connect server", () => {
  let harness: Harness;

  beforeAll(async () => {
    harness = await startHarness();
  });

  afterAll(async () => {
    harness.server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      harness.server.close((error) => (error ? reject(error) : resolve())),
    );
    expect(harness.serverErrors).toEqual([]);
  });

  beforeEach(() => {
    const keyForThisCase = createSigningKey("key-initial");
    harness.state.signingKey = keyForThisCase;
    harness.state.publishedKeys = [keyForThisCase];
    harness.state.discoveryRedirectTo = null;
    harness.state.codes.clear();
    harness.state.requests.length = 0;
    harness.routedUrls.length = 0;
  });

  const newProvider = () =>
    new CloudflareOpenIdConnectProvider({
      fetch: harness.fetch,
      now: () => new Date(),
    });

  it("exchanges a code over real HTTP and returns the claims of the signed ID token", async () => {
    const provider = newProvider();
    const verifier = randomBytes(32).toString("base64url");
    const { code, nonce } = await signInUntilCode(harness, provider, verifier);

    const claims = await provider.exchangeCodeForVerifiedClaims({
      issuer: ISSUER,
      clientId: CLIENT_ID,
      clientSecret: CLIENT_SECRET,
      redirectUri: REDIRECT_URI,
      code,
      codeVerifier: verifier,
    });

    expect(claims.issuer).toBe(ISSUER);
    expect(claims.subject).toBe(SUBJECT);
    expect(claims.audience).toEqual([CLIENT_ID]);
    expect(claims.authorizedParty).toBe(CLIENT_ID);
    expect(claims.nonce).toBe(nonce);
    expect(claims.email).toBe(EMAIL);
    expect(claims.emailVerified).toBe(true);
    expect(Date.parse(claims.expiresAt)).toBeGreaterThan(Date.now());
    expect(harness.state.requests).toEqual([
      "GET /.well-known/openid-configuration",
      "GET /authorize",
      "GET /.well-known/openid-configuration",
      "POST /token",
      "GET /jwks",
    ]);
  });

  it("refuses the exchange when the code verifier does not match the challenge", async () => {
    const provider = newProvider();
    const verifier = randomBytes(32).toString("base64url");
    const wrongVerifier = randomBytes(32).toString("base64url");
    const { code } = await signInUntilCode(harness, provider, verifier);

    await expect(
      provider.exchangeCodeForVerifiedClaims({
        issuer: ISSUER,
        clientId: CLIENT_ID,
        clientSecret: CLIENT_SECRET,
        redirectUri: REDIRECT_URI,
        code,
        codeVerifier: wrongVerifier,
      }),
    ).rejects.toThrow("OpenID Connect request failed with HTTP 400");
    expect(harness.state.requests).toContain("POST /token");
    expect(harness.state.requests).not.toContain("GET /jwks");
  });

  it("verifies a token signed with a rotated key by fetching the JWKS again", async () => {
    const provider = newProvider();
    const firstVerifier = randomBytes(32).toString("base64url");
    const first = await signInUntilCode(harness, provider, firstVerifier);
    const firstClaims = await provider.exchangeCodeForVerifiedClaims({
      issuer: ISSUER,
      clientId: CLIENT_ID,
      clientSecret: CLIENT_SECRET,
      redirectUri: REDIRECT_URI,
      code: first.code,
      codeVerifier: firstVerifier,
    });
    expect(firstClaims.subject).toBe(SUBJECT);

    const rotatedKey = createSigningKey("key-rotated");
    harness.state.signingKey = rotatedKey;
    harness.state.publishedKeys = [rotatedKey];
    harness.state.requests.length = 0;

    const secondVerifier = randomBytes(32).toString("base64url");
    const second = await signInUntilCode(harness, provider, secondVerifier);
    const rotatedClaims = await provider.exchangeCodeForVerifiedClaims({
      issuer: ISSUER,
      clientId: CLIENT_ID,
      clientSecret: CLIENT_SECRET,
      redirectUri: REDIRECT_URI,
      code: second.code,
      codeVerifier: secondVerifier,
    });

    expect(rotatedClaims.subject).toBe(SUBJECT);
    expect(rotatedClaims.nonce).toBe(second.nonce);
    expect(
      harness.state.requests.filter((line) => line === "GET /jwks"),
    ).toHaveLength(1);
  });

  it("refuses a token whose key id the published JWKS no longer lists", async () => {
    const provider = newProvider();
    const verifier = randomBytes(32).toString("base64url");
    const { code } = await signInUntilCode(harness, provider, verifier);
    harness.state.publishedKeys = [createSigningKey("key-current")];

    await expect(
      provider.exchangeCodeForVerifiedClaims({
        issuer: ISSUER,
        clientId: CLIENT_ID,
        clientSecret: CLIENT_SECRET,
        redirectUri: REDIRECT_URI,
        code,
        codeVerifier: verifier,
      }),
    ).rejects.toThrow("OpenID Connect signing key was not found in the JWKS");
  });

  it("refuses a discovery redirect to an internal address before any request reaches it", async () => {
    const internalTargets = [
      "https://127.0.0.1/.well-known/openid-configuration",
      "https://10.0.0.1/.well-known/openid-configuration",
      "https://169.254.169.254/latest/meta-data/",
      "https://localhost/.well-known/openid-configuration",
      "https://[::1]/.well-known/openid-configuration",
    ];
    for (const target of internalTargets) {
      harness.state.discoveryRedirectTo = target;
      harness.state.requests.length = 0;
      harness.routedUrls.length = 0;
      const provider = newProvider();

      await expect(
        provider.buildAuthorizationUrl({
          issuer: ISSUER,
          clientId: CLIENT_ID,
          redirectUri: REDIRECT_URI,
          state: "state-example",
          nonce: "nonce-example",
          codeChallenge: "challenge-example",
        }),
      ).rejects.toThrow("OpenID Connect URL targets a forbidden host");
      for (const routed of harness.routedUrls) {
        expect(new URL(routed).hostname).toBe(PUBLIC_HOST);
      }
      expect(harness.state.requests).toEqual([
        "GET /.well-known/openid-configuration",
      ]);
    }
  });

  it("refuses a loopback or local issuer before any request is made", async () => {
    const refusedIssuers: Array<{ issuer: string; message: string }> = [
      { issuer: "https://127.0.0.1", message: "targets a forbidden host" },
      { issuer: "https://localhost", message: "targets a forbidden host" },
      { issuer: "https://[::1]", message: "targets a forbidden host" },
      {
        issuer: `https://127.0.0.1:${harness.port}`,
        message: "uses a non-default port",
      },
      {
        issuer: `http://127.0.0.1:${harness.port}`,
        message: "is not https",
      },
    ];
    for (const row of refusedIssuers) {
      const provider = newProvider();
      await expect(
        provider.buildAuthorizationUrl({
          issuer: row.issuer,
          clientId: CLIENT_ID,
          redirectUri: REDIRECT_URI,
          state: "state-example",
          nonce: "nonce-example",
          codeChallenge: "challenge-example",
        }),
      ).rejects.toThrow(row.message);
    }
    expect(harness.routedUrls).toEqual([]);
    expect(harness.state.requests).toEqual([]);
  });
});
