import { Buffer } from "node:buffer";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { CloudflareOpenIdConnectProvider } from "./cloudflareOpenIdConnectProvider";

const ISSUER = "https://idp.example.com";
const DISCOVERY_URL = `${ISSUER}/.well-known/openid-configuration`;
const CLIENT_ID = "client-id-example";
const CLIENT_SECRET = "client-secret-SECRET-value-42";
const REDIRECT_URI = "https://app.example.com/sso/callback";
const CODE = "authorization-code-CODE-value-9";
const CODE_VERIFIER = "code-verifier-VERIFIER-value-0123456789abcdefghijklmnop";
const STATE = "state-example";
const NONCE = "nonce-example";
const CODE_CHALLENGE = "code-challenge-example";
const RESPONSE_BODY_MARKER = "RESPONSE-BODY-MARKER-7f3a";
const NOW_MS = Date.parse("2026-01-01T00:00:00.000Z");
const NOW_SECONDS = NOW_MS / 1000;
const ONE_HOUR_MS = 60 * 60 * 1000;
const OVERSIZED_BYTES = 32 * 1024 * 1024;
const MAX_REDIRECT_HOPS = 20;
const MAX_DISCOVERY_REQUESTS_ON_LOOP = 10;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

type Endpoint = "discovery" | "jwks" | "token";
type PairName =
  | "rsaPkcs1"
  | "rsaPkcs1Sha384"
  | "rsaPkcs1Sha512"
  | "rsaPss"
  | "rsaPssSha384"
  | "rsaPssSha512"
  | "ecP256"
  | "ecP384";
type KeyName = PairName | "otherRsa";
type Claims = Record<string, unknown>;
type RecordedRequest = {
  url: string;
  method: string;
  body: string;
  endpoint: Endpoint | null;
};
type Responder = (
  call: number,
  request: RecordedRequest,
) => Response | Promise<Response>;
type FakeIdpOptions = {
  idToken?: string;
  discoveryDocument?: Claims;
  responders?: Partial<Record<Endpoint, Responder>>;
  hang?: Endpoint[];
};
type FakeIdp = { fetch: typeof fetch; requests: RecordedRequest[] };

const PAIR_NAMES: PairName[] = [
  "rsaPkcs1",
  "rsaPkcs1Sha384",
  "rsaPkcs1Sha512",
  "rsaPss",
  "rsaPssSha384",
  "rsaPssSha512",
  "ecP256",
  "ecP384",
];

const KID: Record<PairName, string> = {
  rsaPkcs1: "rsa-pkcs1",
  rsaPkcs1Sha384: "rsa-pkcs1-sha384",
  rsaPkcs1Sha512: "rsa-pkcs1-sha512",
  rsaPss: "rsa-pss",
  rsaPssSha384: "rsa-pss-sha384",
  rsaPssSha512: "rsa-pss-sha512",
  ecP256: "ec-p256",
  ecP384: "ec-p384",
};

const PAIR_FOR_ALG = new Map<string, PairName>([
  ["RS256", "rsaPkcs1"],
  ["RS384", "rsaPkcs1Sha384"],
  ["RS512", "rsaPkcs1Sha512"],
  ["PS256", "rsaPss"],
  ["PS384", "rsaPssSha384"],
  ["PS512", "rsaPssSha512"],
  ["ES256", "ecP256"],
  ["ES384", "ecP384"],
]);

const ENDPOINT_BY_PATH = new Map<string, Endpoint>([
  ["/.well-known/openid-configuration", "discovery"],
  ["/jwks", "jwks"],
  ["/token", "token"],
]);

const BASE_CLAIMS: Claims = {
  iss: ISSUER,
  sub: "subject-user-123",
  aud: CLIENT_ID,
  azp: CLIENT_ID,
  exp: NOW_SECONDS + 3600,
  iat: NOW_SECONDS,
  nonce: NONCE,
  email: "user@example.com",
  email_verified: true,
};

const EXPECTED_CLAIMS = {
  issuer: ISSUER,
  subject: "subject-user-123",
  audience: [CLIENT_ID],
  authorizedParty: CLIENT_ID,
  expiresAt: "2026-01-01T01:00:00.000Z",
  nonce: NONCE,
  email: "user@example.com",
  emailVerified: true,
};

const AUTH_INPUT = {
  issuer: ISSUER,
  clientId: CLIENT_ID,
  redirectUri: REDIRECT_URI,
  state: STATE,
  nonce: NONCE,
  codeChallenge: CODE_CHALLENGE,
};

const RUNNERS = {
  buildAuthorizationUrl: (
    provider: CloudflareOpenIdConnectProvider,
    issuer: string,
  ) => provider.buildAuthorizationUrl({ ...AUTH_INPUT, issuer }),
  exchangeCodeForVerifiedClaims: (
    provider: CloudflareOpenIdConnectProvider,
    issuer: string,
  ) =>
    provider.exchangeCodeForVerifiedClaims({
      issuer,
      clientId: CLIENT_ID,
      clientSecret: CLIENT_SECRET,
      redirectUri: REDIRECT_URI,
      code: CODE,
      codeVerifier: CODE_VERIFIER,
    }),
};
type RunnerName = keyof typeof RUNNERS;
const RUNNER_NAMES = Object.keys(RUNNERS) as RunnerName[];

const FORBIDDEN_HOSTS: Array<[string, string]> = [
  ["IPv4 loopback", "127.0.0.1"],
  ["IPv4 loopback shortened", "127.1"],
  ["IPv4 loopback with a zero octet", "127.0.1"],
  ["IPv4 loopback as hex integer", "0x7f000001"],
  ["IPv4 loopback as dotted hex", "0x7f.0.0.1"],
  ["IPv4 loopback as octal", "0177.0.0.1"],
  ["IPv4 loopback as decimal integer", "2130706433"],
  ["IPv6 loopback", "[::1]"],
  ["IPv6 loopback expanded", "[0:0:0:0:0:0:0:1]"],
  ["IPv4-mapped IPv6 loopback", "[::ffff:127.0.0.1]"],
  ["IPv4-mapped IPv6 loopback in hex", "[::ffff:7f00:1]"],
  ["10/8 private", "10.0.0.1"],
  ["10/8 private as hex", "0x0a000001"],
  ["10/8 private as octal dotted", "012.0.0.1"],
  ["172.16/12 private", "172.16.0.1"],
  ["192.168/16 private", "192.168.1.1"],
  ["IPv4-mapped IPv6 private", "[::ffff:192.168.1.1]"],
  ["IPv4-mapped IPv6 private in hex", "[::ffff:c0a8:0101]"],
  ["link-local metadata address", "169.254.169.254"],
  ["IPv6 link-local", "[fe80::1]"],
  ["IPv4-mapped IPv6 link-local", "[::ffff:a9fe:a9fe]"],
  ["carrier-grade NAT", "100.64.0.1"],
  ["carrier-grade NAT upper end", "100.127.255.254"],
  ["IPv4-mapped IPv6 carrier-grade NAT", "[::ffff:100.64.0.1]"],
  ["IPv6 unique-local fc", "[fc00::1]"],
  ["IPv6 unique-local fd", "[fd12:3456:789a::1]"],
  ["IPv4 multicast", "224.0.0.1"],
  ["IPv6 multicast", "[ff02::1]"],
  ["IPv4 unspecified", "0.0.0.0"],
  ["IPv6 unspecified", "[::]"],
  ["localhost name", "localhost"],
  ["localhost subdomain", "app.localhost"],
  [".local name", "idp.local"],
  [".internal name", "idp.internal"],
  ["single-label name", "intranet"],
];

const ISSUER_ADDRESS_CASES = RUNNER_NAMES.flatMap((runner) =>
  FORBIDDEN_HOSTS.map(([label, host]) => [runner, label, host] as const),
);

const LOCATION_CASES = FORBIDDEN_HOSTS.flatMap(([label, host]) =>
  (["jwks_uri", "token_endpoint"] as const).map(
    (location) => [location, label, host] as const,
  ),
);

const REDIRECT_TARGETS: Array<[string, string]> = [
  ["plain http metadata address", "http://169.254.169.254/latest/meta-data/"],
  ["IPv4 loopback", "https://127.0.0.1/token"],
  ["IPv4-mapped IPv6 private", "https://[::ffff:10.0.0.1]/"],
  ["localhost name", "https://localhost/"],
  ["carrier-grade NAT", "https://100.64.0.1/"],
  ["IPv6 unique-local", "https://[fd00::1]/"],
  ["single-label name", "https://intranet/"],
];

const ISSUER_MISMATCH: Array<[string, string]> = [
  ["another host", "https://other.example.com"],
  ["a trailing slash", "https://idp.example.com/"],
  ["another scheme", "http://idp.example.com"],
  ["a path suffix", "https://idp.example.com/tenant"],
];
const ISSUER_MISMATCH_CASES = RUNNER_NAMES.flatMap((runner) =>
  ISSUER_MISMATCH.map(
    ([label, advertised]) => [runner, label, advertised] as const,
  ),
);

const TIMEOUT_CASES = [
  ["buildAuthorizationUrl", "discovery"],
  ["exchangeCodeForVerifiedClaims", "discovery"],
  ["exchangeCodeForVerifiedClaims", "token"],
  ["exchangeCodeForVerifiedClaims", "jwks"],
] as const;

const TOKEN_FORM_FIELDS: Array<[string, string]> = [
  ["grant_type", "authorization_code"],
  ["code", CODE],
  ["redirect_uri", REDIRECT_URI],
  ["client_id", CLIENT_ID],
  ["client_secret", CLIENT_SECRET],
  ["code_verifier", CODE_VERIFIER],
];

const AUTHORIZATION_PARAMS: Array<[string, string]> = [
  ["response_type", "code"],
  ["client_id", CLIENT_ID],
  ["redirect_uri", REDIRECT_URI],
  ["state", STATE],
  ["nonce", NONCE],
  ["code_challenge", CODE_CHALLENGE],
  ["code_challenge_method", "S256"],
];

const WRONG_KEY_TYPE_CASES = [
  ["RS256", "rsaPkcs1", "ecP256"],
  ["PS256", "rsaPss", "ecP256"],
  ["ES256", "ecP256", "rsaPkcs1"],
  ["ES384", "ecP384", "rsaPss"],
  ["ES256", "ecP256", "ecP384"],
] as const;

const CLAIM_CASES: Array<[string, Claims, Partial<typeof EXPECTED_CLAIMS>]> = [
  ["the full claim set", {}, {}],
  [
    "an audience array",
    { aud: [CLIENT_ID, "other-client"] },
    { audience: [CLIENT_ID, "other-client"] },
  ],
  ["no azp", { azp: undefined }, { authorizedParty: null }],
  ["no nonce", { nonce: undefined }, { nonce: null }],
  [
    "no email",
    { email: undefined, email_verified: undefined },
    { email: null, emailVerified: false },
  ],
  [
    "an email_verified string",
    { email_verified: "true" },
    { emailVerified: false },
  ],
  [
    "an email_verified false",
    { email_verified: false },
    { emailVerified: false },
  ],
];

const DOMAIN_CHECK_CASES: Array<[string, Claims, Claims]> = [
  [
    "an audience of another client",
    { aud: "other-client" },
    { audience: ["other-client"] },
  ],
  [
    "a nonce of another request",
    { nonce: "other-nonce" },
    { nonce: "other-nonce" },
  ],
  [
    "an expiry in the past",
    { exp: NOW_SECONDS - 3600 },
    { expiresAt: "2025-12-31T23:00:00.000Z" },
  ],
  [
    "an issuer of another provider",
    { iss: "https://other.example.com" },
    { issuer: "https://other.example.com" },
  ],
  [
    "an email of another domain",
    { email: "user@other.example.net" },
    { email: "user@other.example.net" },
  ],
];

const TIMEOUT_TEST_CLOCK = ["setTimeout", "clearTimeout"] as const;

let pairs: Record<KeyName, CryptoKeyPair>;
let publicJwks: Record<PairName, JsonWebKey>;

function rsaSpec(
  name: "RSASSA-PKCS1-v1_5" | "RSA-PSS",
  hash: "SHA-256" | "SHA-384" | "SHA-512",
): RsaHashedKeyGenParams & { name: "RSASSA-PKCS1-v1_5" | "RSA-PSS" } {
  return {
    name,
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
    hash,
  };
}

async function generatePairs(): Promise<Record<KeyName, CryptoKeyPair>> {
  const usages: KeyUsage[] = ["sign", "verify"];
  const specs: Array<
    [KeyName, AlgorithmIdentifier | RsaHashedKeyGenParams | EcKeyGenParams]
  > = [
    ["rsaPkcs1", rsaSpec("RSASSA-PKCS1-v1_5", "SHA-256")],
    ["rsaPkcs1Sha384", rsaSpec("RSASSA-PKCS1-v1_5", "SHA-384")],
    ["rsaPkcs1Sha512", rsaSpec("RSASSA-PKCS1-v1_5", "SHA-512")],
    ["rsaPss", rsaSpec("RSA-PSS", "SHA-256")],
    ["rsaPssSha384", rsaSpec("RSA-PSS", "SHA-384")],
    ["rsaPssSha512", rsaSpec("RSA-PSS", "SHA-512")],
    ["ecP256", { name: "ECDSA", namedCurve: "P-256" }],
    ["ecP384", { name: "ECDSA", namedCurve: "P-384" }],
    ["otherRsa", rsaSpec("RSASSA-PKCS1-v1_5", "SHA-256")],
  ];
  const generated = await Promise.all(
    specs.map(([, params]) => crypto.subtle.generateKey(params, true, usages)),
  );
  return Object.fromEntries(
    specs.map(([name], index) => [name, generated[index]]),
  ) as Record<KeyName, CryptoKeyPair>;
}

beforeAll(async () => {
  pairs = await generatePairs();
  publicJwks = {} as Record<PairName, JsonWebKey>;
  for (const name of PAIR_NAMES) {
    publicJwks[name] = await crypto.subtle.exportKey(
      "jwk",
      pairs[name].publicKey,
    );
  }
});

afterEach(() => {
  vi.useRealTimers();
});

function pairOf(alg: string): PairName {
  const pair = PAIR_FOR_ALG.get(alg);
  if (pair === undefined) {
    throw new Error(`no test key for ${alg}`);
  }
  return pair;
}

function signParamsFor(
  alg: string,
): AlgorithmIdentifier | RsaPssParams | EcdsaParams {
  const bits = alg.slice(-3);
  if (alg.startsWith("RS")) {
    return { name: "RSASSA-PKCS1-v1_5" };
  }
  if (alg.startsWith("PS")) {
    return { name: "RSA-PSS", saltLength: Number(bits) / 8 };
  }
  if (alg.startsWith("ES")) {
    return { name: "ECDSA", hash: `SHA-${bits}` };
  }
  return { name: "HMAC" };
}

function base64UrlJson(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

async function compactJwt(
  header: object,
  claims: object,
  sign: ((data: Uint8Array) => Promise<ArrayBuffer>) | null,
): Promise<string> {
  const signingInput = `${base64UrlJson(header)}.${base64UrlJson(claims)}`;
  const signature = sign
    ? Buffer.from(await sign(new TextEncoder().encode(signingInput))).toString(
        "base64url",
      )
    : "";
  return `${signingInput}.${signature}`;
}

function claimsWith(overrides: Claims): Claims {
  return { ...BASE_CLAIMS, ...overrides };
}

async function signedToken(
  alg: string,
  kid: string,
  privateKey: CryptoKey,
  overrides: Claims = {},
): Promise<string> {
  return compactJwt({ alg, typ: "JWT", kid }, claimsWith(overrides), (data) =>
    crypto.subtle.sign(signParamsFor(alg), privateKey, data),
  );
}

async function validIdToken(
  alg: string,
  overrides: Claims = {},
): Promise<string> {
  const pair = pairOf(alg);
  return signedToken(alg, KID[pair], pairs[pair].privateKey, overrides);
}

async function unsignedToken(claims: Claims): Promise<string> {
  return compactJwt(
    { alg: "none", typ: "JWT", kid: KID.rsaPkcs1 },
    claims,
    null,
  );
}

async function hmacKey(alg: string): Promise<CryptoKey> {
  return crypto.subtle.generateKey(
    { name: "HMAC", hash: `SHA-${alg.slice(-3)}` },
    true,
    ["sign", "verify"],
  );
}

function publicJwkOf(jwk: JsonWebKey, kid: string): JsonWebKey {
  return {
    kty: jwk.kty,
    n: jwk.n,
    e: jwk.e,
    crv: jwk.crv,
    x: jwk.x,
    y: jwk.y,
    kid,
    use: "sig",
  };
}

function defaultJwks(): JsonWebKey[] {
  return (Object.keys(KID) as PairName[]).map((pair) =>
    publicJwkOf(publicJwks[pair], KID[pair]),
  );
}

function defaultDiscoveryDocument(): Claims {
  return {
    issuer: ISSUER,
    authorization_endpoint: `${ISSUER}/authorize`,
    token_endpoint: `${ISSUER}/token`,
    jwks_uri: `${ISSUER}/jwks`,
  };
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function tokenResponse(idToken: string | undefined): Response {
  return json(200, {
    access_token: "access-token-example",
    token_type: "Bearer",
    id_token: idToken,
  });
}

function redirectTo(location: string): Response {
  return new Response(null, { status: 302, headers: { location } });
}

function oversizedJsonResponse(head: Claims, totalBytes: number): Response {
  const encoder = new TextEncoder();
  const prefix = encoder.encode(
    JSON.stringify({ ...head, pad: "" }).slice(0, -2),
  );
  const suffix = encoder.encode('"}');
  const chunk = new Uint8Array(64 * 1024).fill(97);
  let remaining = totalBytes - prefix.length - suffix.length;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(prefix);
    },
    pull(controller) {
      if (remaining <= 0) {
        controller.enqueue(suffix);
        controller.close();
        return;
      }
      const size = Math.min(chunk.length, remaining);
      remaining -= size;
      controller.enqueue(chunk.subarray(0, size));
    },
  });
  return new Response(body, {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function hangUntilAborted(
  signal: AbortSignal | null | undefined,
): Promise<Response> {
  return new Promise<Response>((_resolve, reject) => {
    const abort = () =>
      reject(new DOMException("The operation was aborted.", "AbortError"));
    if (signal?.aborted) {
      abort();
      return;
    }
    signal?.addEventListener("abort", abort, { once: true });
  });
}

function urlOf(input: string | URL | Request): string {
  if (typeof input === "string") {
    return input;
  }
  if (input instanceof URL) {
    return input.href;
  }
  return input.url;
}

function createFakeIdp(options: FakeIdpOptions = {}): FakeIdp {
  const requests: RecordedRequest[] = [];
  const discoveryDocument =
    options.discoveryDocument ?? defaultDiscoveryDocument();
  const defaults: Record<Endpoint, Responder> = {
    discovery: () => json(200, discoveryDocument),
    jwks: () => json(200, { keys: defaultJwks() }),
    token: () => tokenResponse(options.idToken),
  };

  const respond = (
    endpoint: Endpoint,
    signal: AbortSignal | null | undefined,
    request: RecordedRequest,
  ): Promise<Response> => {
    if (options.hang?.includes(endpoint)) {
      return hangUntilAborted(signal);
    }
    const call = requests.filter((r) => r.endpoint === endpoint).length - 1;
    const responder = options.responders?.[endpoint] ?? defaults[endpoint];
    return Promise.resolve(responder(call, request));
  };

  const fakeFetch = async (
    input: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> => {
    let target = new URL(urlOf(input));
    let method = init?.method ?? "GET";
    let body = init?.body == null ? "" : String(init.body);
    for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
      const endpoint = ENDPOINT_BY_PATH.get(target.pathname) ?? null;
      const request: RecordedRequest = {
        url: target.href,
        method,
        body,
        endpoint,
      };
      requests.push(request);
      const response =
        endpoint === null
          ? new Response("not found", { status: 404 })
          : await respond(endpoint, init?.signal, request);
      const location = response.headers.get("location");
      if (
        !REDIRECT_STATUSES.has(response.status) ||
        location === null ||
        init?.redirect === "manual"
      ) {
        return response;
      }
      if (init?.redirect === "error") {
        throw new TypeError("redirect rejected");
      }
      target = new URL(location, target);
      method = "GET";
      body = "";
    }
    throw new TypeError("too many redirects");
  };

  return { fetch: fakeFetch as unknown as typeof fetch, requests };
}

function providerFor(idp: FakeIdp): CloudflareOpenIdConnectProvider {
  return new CloudflareOpenIdConnectProvider({
    fetch: idp.fetch,
    now: () => new Date(NOW_MS),
  });
}

function requestsTo(idp: FakeIdp, endpoint: Endpoint): RecordedRequest[] {
  return idp.requests.filter((r) => r.endpoint === endpoint);
}

function hostOf(url: string): string {
  return new URL(url).host;
}

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to reject, but it resolved");
}

function errorText(error: unknown): string {
  const stack = error instanceof Error ? (error.stack ?? "") : "";
  return [String(error), stack, JSON.stringify(error) ?? ""].join("\n");
}

describe("CloudflareOpenIdConnectProvider", () => {
  describe("discovery over https with the configured issuer", () => {
    it("fetches the discovery document from the issuer well-known URL over https", async () => {
      const idp = createFakeIdp();

      const url = new URL(
        await RUNNERS.buildAuthorizationUrl(providerFor(idp), ISSUER),
      );

      expect(idp.requests[0]?.url).toBe(DISCOVERY_URL);
      expect(new URL(DISCOVERY_URL).protocol).toBe("https:");
      expect(`${url.origin}${url.pathname}`).toBe(`${ISSUER}/authorize`);
    });

    it.each(RUNNER_NAMES)(
      "%s refuses an http issuer without any request",
      async (runner) => {
        const idp = createFakeIdp();

        await rejectionOf(
          RUNNERS[runner](providerFor(idp), "http://idp.example.com"),
        );

        expect(idp.requests).toEqual([]);
      },
    );

    it("refuses a discovery redirect to plain http and never requests http", async () => {
      const idp = createFakeIdp({
        responders: {
          discovery: () =>
            redirectTo(
              "http://idp.example.com/.well-known/openid-configuration",
            ),
        },
      });

      await rejectionOf(
        RUNNERS.exchangeCodeForVerifiedClaims(providerFor(idp), ISSUER),
      );

      expect(
        idp.requests.filter((r) => new URL(r.url).protocol !== "https:"),
      ).toEqual([]);
    });

    it.each(ISSUER_MISMATCH_CASES)(
      "%s refuses a discovery document whose issuer is %s",
      async (runner, _label, advertised) => {
        const idp = createFakeIdp({
          idToken: await validIdToken("RS256"),
          discoveryDocument: {
            ...defaultDiscoveryDocument(),
            issuer: advertised,
          },
        });

        await rejectionOf(RUNNERS[runner](providerFor(idp), ISSUER));

        expect(requestsTo(idp, "token")).toEqual([]);
        expect(requestsTo(idp, "jwks")).toEqual([]);
      },
    );
  });

  describe("untrusted URLs", () => {
    it.each(ISSUER_ADDRESS_CASES)(
      "%s refuses %s (%s) as the issuer without any request",
      async (runner, _label, host) => {
        const idp = createFakeIdp();

        await rejectionOf(RUNNERS[runner](providerFor(idp), `https://${host}`));

        expect(idp.requests).toEqual([]);
      },
    );

    it.each(LOCATION_CASES)(
      "refuses %s pointing at %s (%s) without requesting it",
      async (location, _label, host) => {
        const discoveryDocument = {
          ...defaultDiscoveryDocument(),
          ...(location === "jwks_uri"
            ? { jwks_uri: `https://${host}/jwks` }
            : { token_endpoint: `https://${host}/token` }),
        };
        const idp = createFakeIdp({
          idToken: await validIdToken("RS256"),
          discoveryDocument,
        });

        await rejectionOf(
          RUNNERS.exchangeCodeForVerifiedClaims(providerFor(idp), ISSUER),
        );

        expect(
          idp.requests.filter(
            (r) => hostOf(r.url) === hostOf(`https://${host}/`),
          ),
        ).toEqual([]);
      },
    );

    it.each(REDIRECT_TARGETS)(
      "refuses a discovery redirect to %s without requesting it",
      async (_label, target) => {
        const idp = createFakeIdp({
          responders: { discovery: () => redirectTo(target) },
        });

        await rejectionOf(
          RUNNERS.exchangeCodeForVerifiedClaims(providerFor(idp), ISSUER),
        );

        expect(
          idp.requests.filter((r) => hostOf(r.url) === hostOf(target)),
        ).toEqual([]);
      },
    );

    it("stops a discovery redirect loop after a bounded number of requests", async () => {
      const idp = createFakeIdp({
        responders: { discovery: () => redirectTo(DISCOVERY_URL) },
      });

      await rejectionOf(
        RUNNERS.exchangeCodeForVerifiedClaims(providerFor(idp), ISSUER),
      );

      expect(requestsTo(idp, "discovery").length).toBeGreaterThan(0);
      expect(requestsTo(idp, "discovery").length).toBeLessThanOrEqual(
        MAX_DISCOVERY_REQUESTS_ON_LOOP,
      );
    });
  });

  describe("time and size limits", () => {
    it.each(TIMEOUT_CASES)(
      "%s gives up when the %s endpoint never answers",
      async (runner, endpoint) => {
        const idToken = await validIdToken("RS256");
        const idp = createFakeIdp({ idToken, hang: [endpoint] });
        vi.useFakeTimers({ toFake: [...TIMEOUT_TEST_CLOCK] });

        const pending = rejectionOf(RUNNERS[runner](providerFor(idp), ISSUER));
        await vi.advanceTimersByTimeAsync(ONE_HOUR_MS);
        await pending;

        expect(requestsTo(idp, endpoint).length).toBeGreaterThan(0);
      },
    );

    it.each<Endpoint>(["discovery", "token", "jwks"])(
      "refuses a %s response over the size limit",
      async (endpoint) => {
        const idToken = await validIdToken("RS256");
        const oversized: Record<Endpoint, () => Response> = {
          discovery: () =>
            oversizedJsonResponse(defaultDiscoveryDocument(), OVERSIZED_BYTES),
          token: () =>
            oversizedJsonResponse(
              {
                access_token: "access-token-example",
                token_type: "Bearer",
                id_token: idToken,
              },
              OVERSIZED_BYTES,
            ),
          jwks: () =>
            oversizedJsonResponse({ keys: defaultJwks() }, OVERSIZED_BYTES),
        };
        const idp = createFakeIdp({
          idToken,
          responders: { [endpoint]: () => oversized[endpoint]() },
        });

        await rejectionOf(
          RUNNERS.exchangeCodeForVerifiedClaims(providerFor(idp), ISSUER),
        );
      },
    );
  });

  describe("authorization request and token request", () => {
    it.each(AUTHORIZATION_PARAMS)(
      "puts %s=%s in the authorization URL",
      async (name, value) => {
        const idp = createFakeIdp();

        const url = new URL(
          await RUNNERS.buildAuthorizationUrl(providerFor(idp), ISSUER),
        );

        expect(url.searchParams.get(name)).toBe(value);
      },
    );

    it("requests a scope that contains openid", async () => {
      const idp = createFakeIdp();

      const url = new URL(
        await RUNNERS.buildAuthorizationUrl(providerFor(idp), ISSUER),
      );

      expect((url.searchParams.get("scope") ?? "").split(" ")).toContain(
        "openid",
      );
    });

    it("sends the same redirect_uri in the authorization request and the token request", async () => {
      const idp = createFakeIdp({ idToken: await validIdToken("RS256") });
      const provider = providerFor(idp);

      const url = new URL(
        await RUNNERS.buildAuthorizationUrl(provider, ISSUER),
      );
      await RUNNERS.exchangeCodeForVerifiedClaims(provider, ISSUER);

      const tokenRequest = requestsTo(idp, "token")[0];
      expect(url.searchParams.get("redirect_uri")).toBe(REDIRECT_URI);
      expect(new URLSearchParams(tokenRequest?.body).get("redirect_uri")).toBe(
        REDIRECT_URI,
      );
    });

    it.each(TOKEN_FORM_FIELDS)(
      "sends %s in the token request form to the token endpoint",
      async (field, value) => {
        const idp = createFakeIdp({ idToken: await validIdToken("RS256") });

        await RUNNERS.exchangeCodeForVerifiedClaims(providerFor(idp), ISSUER);

        const tokenRequest = requestsTo(idp, "token")[0];
        expect(tokenRequest?.method).toBe("POST");
        expect(tokenRequest?.url).toBe(`${ISSUER}/token`);
        expect(new URLSearchParams(tokenRequest?.body).get(field)).toBe(value);
      },
    );
  });

  describe("ID token signature verification", () => {
    it.each([...PAIR_FOR_ALG.keys()])(
      "accepts an ID token signed with %s and returns its claims",
      async (alg) => {
        const idp = createFakeIdp({ idToken: await validIdToken(alg) });

        await expect(
          RUNNERS.exchangeCodeForVerifiedClaims(providerFor(idp), ISSUER),
        ).resolves.toEqual(EXPECTED_CLAIMS);
      },
    );

    it.each(["none", "HS256", "HS384", "HS512"])(
      "refuses an ID token signed with %s",
      async (alg) => {
        const claims = claimsWith({});
        const token =
          alg === "none"
            ? await unsignedToken(claims)
            : await signedToken(alg, KID.rsaPkcs1, await hmacKey(alg));
        const idp = createFakeIdp({ idToken: token });

        await rejectionOf(
          RUNNERS.exchangeCodeForVerifiedClaims(providerFor(idp), ISSUER),
        );
      },
    );

    it.each(WRONG_KEY_TYPE_CASES)(
      "refuses %s signed with %s when its kid is served with a %s key",
      async (alg, signer, served) => {
        const token = await signedToken(
          alg,
          KID[signer],
          pairs[signer].privateKey,
        );
        const keys = [publicJwkOf(publicJwks[served], KID[signer])];
        const idp = createFakeIdp({
          idToken: token,
          responders: { jwks: () => json(200, { keys }) },
        });

        await rejectionOf(
          RUNNERS.exchangeCodeForVerifiedClaims(providerFor(idp), ISSUER),
        );
      },
    );

    it.each([
      [
        "signed by a different RSA key",
        async () =>
          signedToken("RS256", KID.rsaPkcs1, pairs.otherRsa.privateKey),
      ],
      [
        "altered after signing",
        async () => {
          const token = await validIdToken("RS256");
          const [header, , signature] = token.split(".");
          return `${header}.${base64UrlJson(claimsWith({ sub: "attacker" }))}.${signature}`;
        },
      ],
    ] as const)("refuses an ID token %s", async (_label, makeToken) => {
      const idp = createFakeIdp({ idToken: await makeToken() });

      await rejectionOf(
        RUNNERS.exchangeCodeForVerifiedClaims(providerFor(idp), ISSUER),
      );
    });
  });

  describe("JWKS key id handling", () => {
    it("refetches the JWKS exactly once for an unknown kid and then refuses", async () => {
      const known = await validIdToken("RS256");
      const unknown = await signedToken(
        "RS256",
        "unknown-kid",
        pairs.otherRsa.privateKey,
      );
      const tokens = [known, unknown];
      const idp = createFakeIdp({
        responders: { token: (call) => tokenResponse(tokens[call]) },
      });
      const provider = providerFor(idp);

      await RUNNERS.exchangeCodeForVerifiedClaims(provider, ISSUER);
      await rejectionOf(
        RUNNERS.exchangeCodeForVerifiedClaims(provider, ISSUER),
      );

      expect(requestsTo(idp, "jwks")).toHaveLength(2);
    });

    it("accepts a kid that appears only after the one refetch", async () => {
      const known = await validIdToken("RS256");
      const rotated = await validIdToken("ES256");
      const tokens = [known, rotated];
      const idp = createFakeIdp({
        responders: {
          token: (call) => tokenResponse(tokens[call]),
          jwks: (call) =>
            json(200, {
              keys:
                call === 0
                  ? [publicJwkOf(publicJwks.rsaPkcs1, KID.rsaPkcs1)]
                  : defaultJwks(),
            }),
        },
      });
      const provider = providerFor(idp);

      await RUNNERS.exchangeCodeForVerifiedClaims(provider, ISSUER);

      await expect(
        RUNNERS.exchangeCodeForVerifiedClaims(provider, ISSUER),
      ).resolves.toEqual(EXPECTED_CLAIMS);
      expect(requestsTo(idp, "jwks")).toHaveLength(2);
    });

    it("does not refetch the JWKS for a kid already in the cache", async () => {
      const token = await validIdToken("RS256");
      const idp = createFakeIdp({
        responders: { token: () => tokenResponse(token) },
      });
      const provider = providerFor(idp);

      await RUNNERS.exchangeCodeForVerifiedClaims(provider, ISSUER);
      await expect(
        RUNNERS.exchangeCodeForVerifiedClaims(provider, ISSUER),
      ).resolves.toEqual(EXPECTED_CLAIMS);

      expect(requestsTo(idp, "jwks")).toHaveLength(1);
    });
  });

  describe("verified claims", () => {
    it.each(CLAIM_CASES)(
      "returns the claims for %s",
      async (_label, overrides, expected) => {
        const idp = createFakeIdp({
          idToken: await validIdToken("RS256", overrides),
        });

        await expect(
          RUNNERS.exchangeCodeForVerifiedClaims(providerFor(idp), ISSUER),
        ).resolves.toEqual({ ...EXPECTED_CLAIMS, ...expected });
      },
    );

    it.each(DOMAIN_CHECK_CASES)(
      "returns claims with %s without applying the domain checks",
      async (_label, overrides, expected) => {
        const idp = createFakeIdp({
          idToken: await validIdToken("RS256", overrides),
        });

        await expect(
          RUNNERS.exchangeCodeForVerifiedClaims(providerFor(idp), ISSUER),
        ).resolves.toMatchObject(expected);
      },
    );
  });

  describe("error messages", () => {
    const SECRET_CASES: Array<
      [string, () => Promise<{ options: FakeIdpOptions; leaked: string[] }>]
    > = [
      [
        "the token endpoint answers 400 with the secret, code and body",
        async () => ({
          options: {
            idToken: await validIdToken("RS256"),
            responders: {
              token: () =>
                json(400, {
                  error: "invalid_grant",
                  error_description: `${CLIENT_SECRET} ${CODE} ${RESPONSE_BODY_MARKER}`,
                }),
            },
          },
          leaked: [CLIENT_SECRET, CODE, RESPONSE_BODY_MARKER],
        }),
      ],
      [
        "the token endpoint answers non-JSON text echoing the secret and code",
        async () => ({
          options: {
            responders: {
              token: () =>
                new Response(
                  `${CLIENT_SECRET} ${CODE} ${RESPONSE_BODY_MARKER}`,
                  { status: 200 },
                ),
            },
          },
          leaked: [CLIENT_SECRET, CODE, RESPONSE_BODY_MARKER],
        }),
      ],
      [
        "the token response has no id_token and echoes the code",
        async () => ({
          options: {
            responders: {
              token: () =>
                json(200, {
                  access_token: `${CODE} ${RESPONSE_BODY_MARKER}`,
                  token_type: "Bearer",
                }),
            },
          },
          leaked: [CODE, RESPONSE_BODY_MARKER],
        }),
      ],
      [
        "the ID token signature does not verify",
        async () => {
          const idToken = await signedToken(
            "RS256",
            KID.rsaPkcs1,
            pairs.otherRsa.privateKey,
          );
          return {
            options: { idToken },
            leaked: [idToken, CODE, CLIENT_SECRET],
          };
        },
      ],
      [
        "the ID token uses alg none",
        async () => {
          const idToken = await unsignedToken(claimsWith({}));
          return { options: { idToken }, leaked: [idToken] };
        },
      ],
      [
        "the JWKS endpoint answers 500 echoing the secret and body",
        async () => ({
          options: {
            idToken: await validIdToken("RS256"),
            responders: {
              jwks: () =>
                new Response(`${CLIENT_SECRET} ${RESPONSE_BODY_MARKER}`, {
                  status: 500,
                }),
            },
          },
          leaked: [CLIENT_SECRET, RESPONSE_BODY_MARKER],
        }),
      ],
      [
        "the discovery endpoint answers 500 echoing the secret, code and body",
        async () => ({
          options: {
            responders: {
              discovery: () =>
                new Response(
                  `${CLIENT_SECRET} ${CODE} ${RESPONSE_BODY_MARKER}`,
                  { status: 500 },
                ),
            },
          },
          leaked: [CLIENT_SECRET, CODE, RESPONSE_BODY_MARKER],
        }),
      ],
    ];

    it.each(SECRET_CASES)(
      "keeps the secret, code, ID token and response body out of the error when %s",
      async (_label, build) => {
        const { options, leaked } = await build();
        const idp = createFakeIdp(options);

        const error = await rejectionOf(
          RUNNERS.exchangeCodeForVerifiedClaims(providerFor(idp), ISSUER),
        );

        const text = errorText(error);
        for (const value of leaked) {
          expect(text).not.toContain(value);
        }
      },
    );
  });
});
