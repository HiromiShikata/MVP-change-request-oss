import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  createTestHarness,
  insertTenant,
  insertUser,
  type TestHarness,
} from "@/test/harness";
import { type Env, handleRequest } from "@/worker/index";

const password = "Password-123";
const email = "limited-user@example.com";
const origin = "http://localhost:8787";

type Limiter = {
  limit(options: { key: string }): Promise<{ success: boolean }>;
};

const allowing: Limiter = { limit: async () => ({ success: true }) };
const denying: Limiter = { limit: async () => ({ success: false }) };

let harness: TestHarness;

function loginRequest(): Request {
  return new Request(`${origin}/api/auth/login`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "cf-connecting-ip": "203.0.113.10",
    },
    body: JSON.stringify({ email, password }),
  });
}

function invitationLookupRequest(): Request {
  return new Request(`${origin}/api/invitations/unknown-token`, {
    method: "GET",
    headers: { "cf-connecting-ip": "203.0.113.10" },
  });
}

function envWith(bindings: Partial<Env>): Env {
  return {
    ...harness.env,
    CREDENTIAL_ATTEMPT_LIMIT: undefined,
    CREDENTIAL_PAIR_RATE_LIMITER: undefined,
    CREDENTIAL_IP_RATE_LIMITER: undefined,
    ...bindings,
  } as unknown as Env;
}

describe("credential attempt limit in the worker", { timeout: 60000 }, () => {
  beforeAll(async () => {
    harness = await createTestHarness();
  }, 60000);

  beforeEach(async () => {
    await harness.reset();
    await insertTenant(harness.env.DB, "tenant-a", "Tenant A");
    await insertUser(harness.env.DB, {
      id: "limited-user",
      tenantId: "tenant-a",
      email,
      name: "Limited User",
      password,
    });
  }, 60000);

  afterAll(async () => {
    await harness.close();
  });

  it.each([
    {
      name: "a denied pair limit answers 429 and issues no session",
      bindings: {
        CREDENTIAL_PAIR_RATE_LIMITER: denying,
        CREDENTIAL_IP_RATE_LIMITER: allowing,
      },
      expectedStatus: 429,
    },
    {
      name: "allowed limits leave the correct login working",
      bindings: {
        CREDENTIAL_PAIR_RATE_LIMITER: allowing,
        CREDENTIAL_IP_RATE_LIMITER: allowing,
      },
      expectedStatus: 200,
    },
    {
      name: "without limiter bindings the login is refused with 503",
      bindings: {},
      expectedStatus: 503,
    },
    {
      name: "with the local development setting the login works without limits",
      bindings: { CREDENTIAL_ATTEMPT_LIMIT: "disabled" },
      expectedStatus: 200,
    },
  ])("login: $name", async ({ bindings, expectedStatus }) => {
    const response = await handleRequest(loginRequest(), envWith(bindings));
    expect(response.status).toBe(expectedStatus);
    expect(response.headers.get("set-cookie") !== null).toBe(
      expectedStatus === 200,
    );
  });

  it("a denied pair limit answers 429 for a password reset request", async () => {
    const response = await handleRequest(
      new Request(`${origin}/api/auth/password-reset`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "cf-connecting-ip": "203.0.113.10",
        },
        body: JSON.stringify({ email }),
      }),
      envWith({
        CREDENTIAL_PAIR_RATE_LIMITER: denying,
        CREDENTIAL_IP_RATE_LIMITER: allowing,
      }),
    );
    expect(response.status).toBe(429);
  });

  it("a denied address limit answers 429 before the invitation token is matched", async () => {
    const response = await handleRequest(
      invitationLookupRequest(),
      envWith({
        CREDENTIAL_PAIR_RATE_LIMITER: allowing,
        CREDENTIAL_IP_RATE_LIMITER: denying,
      }),
    );
    expect(response.status).toBe(429);
  });
});
