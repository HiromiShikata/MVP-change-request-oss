import { describe, expect, it } from "vitest";

import {
  type AttemptLimiter,
  credentialAttemptRejection,
} from "@/adapter/endpoint/rest/credentialAttemptLimit";

const clientAddress = "203.0.113.10";

function recordingLimiter(success: boolean): AttemptLimiter & {
  keys: string[];
} {
  const keys: string[] = [];
  return {
    keys,
    limit: async ({ key }: { key: string }) => {
      keys.push(key);
      return { success };
    },
  };
}

function requestOf(method: string, path: string, body?: unknown): Request {
  return new Request(`http://localhost:8787${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      "cf-connecting-ip": clientAddress,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe("credential attempt limit", () => {
  it.each([
    {
      name: "login counts the address and email pair and the address",
      request: () =>
        requestOf("POST", "/api/auth/login", {
          email: " User@Example.com ",
          password: "x",
        }),
      expectedKeys: [
        JSON.stringify([clientAddress, "user@example.com"]),
        JSON.stringify([clientAddress]),
      ],
    },
    {
      name: "password reset confirm counts only the address",
      request: () =>
        requestOf("POST", "/api/auth/password-reset/confirm", {
          token: "t",
          password: "x",
        }),
      expectedKeys: [JSON.stringify([clientAddress])],
    },
    {
      name: "invitation lookup counts only the address",
      request: () => requestOf("GET", "/api/invitations/token-value"),
      expectedKeys: [JSON.stringify([clientAddress])],
    },
    {
      name: "invitation accept counts only the address",
      request: () =>
        requestOf("POST", "/api/invitations/token-value/accept", {
          password: "x",
        }),
      expectedKeys: [JSON.stringify([clientAddress])],
    },
    {
      name: "password reset request counts the address and email pair and the address",
      request: () =>
        requestOf("POST", "/api/auth/password-reset", {
          email: " User@Example.com ",
        }),
      expectedKeys: [
        JSON.stringify([clientAddress, "user@example.com"]),
        JSON.stringify([clientAddress]),
      ],
    },
    {
      name: "an authenticated route is not limited here",
      request: () => requestOf("GET", "/api/auth/session"),
      expectedKeys: [],
    },
  ])("$name", async ({ request, expectedKeys }) => {
    const pair = recordingLimiter(true);
    const address = recordingLimiter(true);
    const result = await credentialAttemptRejection(request(), {
      pair,
      address,
    });
    expect(result).toBeNull();
    expect([...pair.keys, ...address.keys].sort()).toEqual(
      [...expectedKeys].sort(),
    );
  });

  it("rejects with 429 when the pair limiter denies, before any password check", async () => {
    const response = await credentialAttemptRejection(
      requestOf("POST", "/api/auth/login", {
        email: "user@example.com",
        password: "x",
      }),
      { pair: recordingLimiter(false), address: recordingLimiter(true) },
    );
    expect(response?.status).toBe(429);
  });

  it("checks the address limit before the pair limit for a login request", async () => {
    const order: string[] = [];
    const tagged = (name: string): AttemptLimiter => ({
      limit: async () => {
        order.push(name);
        return { success: true };
      },
    });
    await credentialAttemptRejection(
      requestOf("POST", "/api/auth/login", {
        email: "user@example.com",
        password: "x",
      }),
      { pair: tagged("pair"), address: tagged("address") },
    );
    expect(order).toEqual(["address", "pair"]);
  });

  it("rejects a password reset request with 429 when the pair limiter denies", async () => {
    const response = await credentialAttemptRejection(
      requestOf("POST", "/api/auth/password-reset", {
        email: "user@example.com",
      }),
      { pair: recordingLimiter(false), address: recordingLimiter(true) },
    );
    expect(response?.status).toBe(429);
  });

  it("rejects with 429 when only the address limiter denies", async () => {
    const response = await credentialAttemptRejection(
      requestOf("GET", "/api/invitations/token-value"),
      { pair: recordingLimiter(true), address: recordingLimiter(false) },
    );
    expect(response?.status).toBe(429);
  });

  it("refuses a covered entry with 503 when a limiter binding is missing", async () => {
    const response = await credentialAttemptRejection(
      requestOf("POST", "/api/auth/login", {
        email: "user@example.com",
        password: "x",
      }),
      {},
    );
    expect(response?.status).toBe(503);
  });

  it("refuses a covered entry with 503 when only one binding is present", async () => {
    const response = await credentialAttemptRejection(
      requestOf("GET", "/api/invitations/token-value"),
      { address: recordingLimiter(true) },
    );
    expect(response?.status).toBe(503);
  });

  it("applies no limit when the local development setting disables it", async () => {
    const response = await credentialAttemptRejection(
      requestOf("POST", "/api/auth/login", {
        email: "user@example.com",
        password: "x",
      }),
      "disabled",
    );
    expect(response).toBeNull();
  });

  it("leaves uncovered routes alone when a binding is missing", async () => {
    const response = await credentialAttemptRejection(
      requestOf("GET", "/api/auth/session"),
      {},
    );
    expect(response).toBeNull();
  });
});
