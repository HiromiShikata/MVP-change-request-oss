import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getPlatformProxy } from "wrangler";

import {
  createTestHarness,
  insertTenant,
  insertUser,
  type TestHarness,
} from "@/test/harness";
import { type Env, handleRequest } from "@/worker/index";

const password = "Password-123";
const email = "real-binding-user@example.com";
const origin = "http://localhost:8787";

type Limiter = {
  limit(options: {
    key: string;
    delta?: number;
  }): Promise<{ success: boolean }>;
};

let harness: TestHarness;
let platform: Awaited<ReturnType<typeof getPlatformProxy>>;

function envWithDeclaredBindings(): Env {
  return {
    ...harness.env,
    CREDENTIAL_ATTEMPT_LIMIT: undefined,
    CREDENTIAL_PAIR_RATE_LIMITER: platform.env
      .CREDENTIAL_PAIR_RATE_LIMITER as Env["CREDENTIAL_PAIR_RATE_LIMITER"],
    CREDENTIAL_IP_RATE_LIMITER: platform.env
      .CREDENTIAL_IP_RATE_LIMITER as Env["CREDENTIAL_IP_RATE_LIMITER"],
  } as unknown as Env;
}

function loginRequest(address: string, loginEmail: string): Request {
  return new Request(`${origin}/api/auth/login`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "cf-connecting-ip": address,
    },
    body: JSON.stringify({ email: loginEmail, password: "wrong-password-1" }),
  });
}

function invitationLookupRequest(address: string, token: string): Request {
  return new Request(`${origin}/api/invitations/${token}`, {
    method: "GET",
    headers: { "cf-connecting-ip": address },
  });
}

async function startInFirstHalfOfWindow(): Promise<void> {
  const elapsed = Date.now() % 60000;
  if (elapsed > 30000) {
    await new Promise((resolve) => setTimeout(resolve, 60000 - elapsed));
  }
}

async function statusesOf(
  count: number,
  requestOf: (index: number) => Request,
): Promise<number[]> {
  const env = envWithDeclaredBindings();
  const statuses: number[] = [];
  for (let index = 1; index <= count; index += 1) {
    const response = await handleRequest(requestOf(index), env);
    statuses.push(response.status);
  }
  return statuses;
}

describe("credential attempt limit with the bindings declared in wrangler.jsonc", {
  timeout: 120000,
}, () => {
  beforeAll(async () => {
    harness = await createTestHarness();
    platform = await getPlatformProxy({
      persist: false,
      remoteBindings: false,
    });
  }, 120000);

  beforeEach(async () => {
    await harness.reset();
    await insertTenant(harness.env.DB, "tenant-a", "Tenant A");
    await insertUser(harness.env.DB, {
      id: "real-binding-user",
      tenantId: "tenant-a",
      email,
      name: "Real Binding User",
      password,
    });
  }, 60000);

  afterAll(async () => {
    await platform.dispose();
    await harness.close();
  });

  it("the declared bindings exist under the names the worker reads", () => {
    expect(typeof platform.env.CREDENTIAL_PAIR_RATE_LIMITER).toBe("object");
    expect(typeof platform.env.CREDENTIAL_IP_RATE_LIMITER).toBe("object");
  });

  it("the pair binding allows 10 units per address and email, and denies the next login", async () => {
    await startInFirstHalfOfWindow();
    const limiter = platform.env.CREDENTIAL_PAIR_RATE_LIMITER as Limiter;
    const key = JSON.stringify(["198.51.100.101", email]);
    expect((await limiter.limit({ key, delta: 10 })).success).toBe(true);
    const response = await handleRequest(
      loginRequest("198.51.100.101", email),
      envWithDeclaredBindings(),
    );
    expect(response.status).toBe(429);
  });

  it("the address binding allows 60 units per address, and denies the next invitation lookup", async () => {
    await startInFirstHalfOfWindow();
    const limiter = platform.env.CREDENTIAL_IP_RATE_LIMITER as Limiter;
    const key = JSON.stringify(["198.51.100.102"]);
    expect((await limiter.limit({ key, delta: 60 })).success).toBe(true);
    const response = await handleRequest(
      invitationLookupRequest("198.51.100.102", "unknown-token"),
      envWithDeclaredBindings(),
    );
    expect(response.status).toBe(429);
  });
});
