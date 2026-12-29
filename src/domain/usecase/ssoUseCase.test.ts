import { describe, expect, it } from "vitest";
import {
  pkceCodeChallengeS256,
  SSO_SIGN_IN_ATTEMPT_LIFETIME_MILLISECONDS,
} from "@/domain/entity/ssoSignInAttempt";
import { sha256Hex } from "@/domain/entity/token";
import type { User } from "@/domain/entity/user";
import { createSsoHarness } from "@/domain/usecase/ssoTestDoubles";
import {
  ssoConfigurationGet,
  ssoConfigurationSave,
  ssoSignInComplete,
  ssoSignInStart,
} from "@/domain/usecase/ssoUseCase";

const user: User = {
  id: "user-a",
  tenantId: "tenant-a",
  email: "a@example.com",
  name: "A",
  passwordHash: null,
  status: "active",
  isSuperAdmin: false,
};
const otherUser: User = {
  id: "user-b",
  tenantId: "tenant-a",
  email: "b@example.com",
  name: "B",
  passwordHash: null,
  status: "active",
  isSuperAdmin: false,
};
const actor = {
  id: user.id,
  name: user.name,
  email: user.email,
  tenantId: "tenant-a",
  tenantName: null,
  isOwner: true,
  isSuperAdmin: false,
  permissions: [],
} as const;
const input = {
  issuer: "https://idp.example.com",
  clientId: "client-a",
  clientSecret: "secret-text",
  allowedEmailDomains: ["example.com"],
  enabled: true,
};

async function configured(harness: ReturnType<typeof createSsoHarness>) {
  await ssoConfigurationSave(harness.dependencies, actor, input);
}

function setClaims(
  harness: ReturnType<typeof createSsoHarness>,
  overrides: Partial<NonNullable<typeof harness.provider.claims>> = {},
) {
  harness.provider.claims = {
    issuer: input.issuer,
    subject: "subject-a",
    audience: [input.clientId],
    authorizedParty: null,
    expiresAt: new Date(harness.clock.now().getTime() + 60_000).toISOString(),
    nonce: harness.provider.authorizationInput?.nonce ?? null,
    email: user.email,
    emailVerified: true,
    ...overrides,
  };
}

async function startedHarness() {
  const harness = createSsoHarness([user]);
  await configured(harness);
  await ssoSignInStart(harness.dependencies, "tenant-a", "callback");
  setClaims(harness);
  return harness;
}

async function expectSignInFailure(
  harness: ReturnType<typeof createSsoHarness>,
  operation: () => Promise<unknown>,
  sensitiveValues: string[],
  expectedAuditEntryCount = 1,
) {
  let error: unknown;
  try {
    await operation();
  } catch (caught) {
    error = caught;
  }

  expect(error).toMatchObject({
    kind: "unauthenticated",
    message: "SSO sign-in failed",
  });
  const entries = harness.auditLogs.rows.filter(
    (row) => row.operation === "sso.sign_in",
  );
  expect(entries).toHaveLength(expectedAuditEntryCount);
  expect(entries.at(-1)).toMatchObject({
    operation: "sso.sign_in",
    outcome: "failed",
  });
  const auditText = JSON.stringify(entries.at(-1));
  const errorText =
    error instanceof Error ? error.message : JSON.stringify(error);
  const attempt = [...harness.attempts.rows.values()][0];
  const allSensitiveValues = [
    ...sensitiveValues,
    input.clientSecret,
    "sealed:secret-text",
    harness.provider.authorizationInput?.nonce,
    attempt?.codeVerifier,
  ].filter((value): value is string => value !== undefined && value !== null);
  for (const sensitiveValue of allSensitiveValues) {
    expect(auditText).not.toContain(sensitiveValue);
    expect(errorText).not.toContain(sensitiveValue);
  }
}

function completionInput(harness: ReturnType<typeof createSsoHarness>) {
  return {
    state: harness.provider.authorizationInput?.state ?? "unknown-state",
    code: "authorization-code",
    redirectUri: "callback",
  };
}

describe("ssoConfigurationSave", () => {
  it("forbids saving for a non-Owner actor", async () => {
    const harness = createSsoHarness([user]);

    await expect(
      ssoConfigurationSave(
        harness.dependencies,
        { ...actor, isOwner: false },
        input,
      ),
    ).rejects.toMatchObject({ kind: "forbidden" });
  });

  it("allows an Owner to save a configuration", async () => {
    const harness = createSsoHarness([user]);

    await expect(
      ssoConfigurationSave(harness.dependencies, actor, input),
    ).resolves.toMatchObject({ tenantId: "tenant-a", issuer: input.issuer });
  });

  it("rejects a first save with a null client secret", async () => {
    const harness = createSsoHarness([user]);

    await expect(
      ssoConfigurationSave(harness.dependencies, actor, {
        ...input,
        clientSecret: null,
      }),
    ).rejects.toMatchObject({ kind: "invalid" });
    expect(harness.auditLogs.rows).toHaveLength(0);
  });

  it("rejects enabled configuration with no allowed email domains", async () => {
    const harness = createSsoHarness([user]);

    await expect(
      ssoConfigurationSave(harness.dependencies, actor, {
        ...input,
        allowedEmailDomains: [],
      }),
    ).rejects.toMatchObject({ kind: "invalid" });
    expect(harness.auditLogs.rows).toHaveLength(0);
  });

  it("rejects an invalid issuer", async () => {
    const harness = createSsoHarness([user]);

    await expect(
      ssoConfigurationSave(harness.dependencies, actor, {
        ...input,
        issuer: "http://idp.example.com",
      }),
    ).rejects.toMatchObject({ kind: "invalid" });
    expect(harness.auditLogs.rows).toHaveLength(0);
  });

  it("returns no client secret or ciphertext from save", async () => {
    const harness = createSsoHarness([user]);

    const result = await ssoConfigurationSave(
      harness.dependencies,
      actor,
      input,
    );

    expect(JSON.stringify(result)).not.toContain(input.clientSecret);
    expect(JSON.stringify(result)).not.toContain("sealed:");
  });

  it("returns no client secret or ciphertext from get", async () => {
    const harness = createSsoHarness([user]);
    await configured(harness);

    const result = await ssoConfigurationGet(harness.dependencies, actor);

    expect(JSON.stringify(result)).not.toContain(input.clientSecret);
    expect(JSON.stringify(result)).not.toContain("sealed:");
  });

  it("forbids getting configuration for a non-Owner actor", async () => {
    const harness = createSsoHarness([user]);
    await configured(harness);

    await expect(
      ssoConfigurationGet(harness.dependencies, { ...actor, isOwner: false }),
    ).rejects.toMatchObject({ kind: "forbidden" });
  });

  it("keeps the existing sealed secret when a later save has a null client secret", async () => {
    const harness = createSsoHarness([user]);
    await configured(harness);

    await ssoConfigurationSave(harness.dependencies, actor, {
      ...input,
      clientSecret: null,
    });
    await ssoSignInStart(harness.dependencies, "tenant-a", "callback");
    setClaims(harness);
    const result = await ssoSignInComplete(
      harness.dependencies,
      completionInput(harness),
    );

    expect(result.kind).toBe("session_issued");
  });

  it("writes exactly one safe configure audit on success", async () => {
    const harness = createSsoHarness([user]);

    await configured(harness);

    expect(harness.auditLogs.rows).toHaveLength(1);
    expect(harness.auditLogs.rows[0]).toMatchObject({
      operation: "sso.configure",
      objectType: "Tenant",
      objectId: "tenant-a",
      outcome: "succeeded",
      tenantId: "tenant-a",
      actorUserId: user.id,
    });
    expect(JSON.stringify(harness.auditLogs.rows[0])).not.toContain(
      input.clientSecret,
    );
    expect(JSON.stringify(harness.auditLogs.rows[0])).not.toContain("sealed:");
  });

  it("writes no configure audit for failed validation", async () => {
    const harness = createSsoHarness([user]);

    await expect(
      ssoConfigurationSave(harness.dependencies, actor, {
        ...input,
        issuer: "https://localhost",
      }),
    ).rejects.toMatchObject({ kind: "invalid" });

    expect(harness.auditLogs.rows).toHaveLength(0);
  });
});

describe("ssoSignInStart", () => {
  it("returns not_found when the tenant has no configuration", async () => {
    const harness = createSsoHarness([user]);

    await expect(
      ssoSignInStart(harness.dependencies, "tenant-a", "callback"),
    ).rejects.toMatchObject({ kind: "not_found" });
  });

  it("returns not_found when the tenant configuration is disabled", async () => {
    const harness = createSsoHarness([user]);
    await ssoConfigurationSave(harness.dependencies, actor, {
      ...input,
      enabled: false,
    });

    await expect(
      ssoSignInStart(harness.dependencies, "tenant-a", "callback"),
    ).rejects.toMatchObject({ kind: "not_found" });
  });

  it("returns the provider authorization URL for enabled configuration", async () => {
    const harness = createSsoHarness([user]);
    await configured(harness);

    const result = await ssoSignInStart(
      harness.dependencies,
      "tenant-a",
      "callback",
    );

    expect(result.authorizationUrl).toContain(
      harness.provider.authorizationInput?.state,
    );
  });

  it("passes non-empty state and nonce to the provider", async () => {
    const harness = createSsoHarness([user]);
    await configured(harness);

    await ssoSignInStart(harness.dependencies, "tenant-a", "callback");

    expect(harness.provider.authorizationInput?.state).toBeTruthy();
    expect(harness.provider.authorizationInput?.nonce).toBeTruthy();
  });

  it("passes a PKCE challenge for the verifier stored in the attempt", async () => {
    const harness = createSsoHarness([user]);
    await configured(harness);

    await ssoSignInStart(harness.dependencies, "tenant-a", "callback");
    const attempt = [...harness.attempts.rows.values()][0];

    if (!attempt) throw new Error("SSO sign-in attempt was not created");
    expect(harness.provider.authorizationInput?.codeChallenge).toBe(
      await pkceCodeChallengeS256(attempt.codeVerifier),
    );
  });

  it("stores sha256Hex(state) and never stores the raw state", async () => {
    const harness = createSsoHarness([user]);
    await configured(harness);

    await ssoSignInStart(harness.dependencies, "tenant-a", "callback");
    const authorizationInput = harness.provider.authorizationInput;
    if (!authorizationInput)
      throw new Error("Authorization input was not created");
    const state = authorizationInput.state;
    const attempt = [...harness.attempts.rows.values()][0];
    if (!attempt) throw new Error("SSO sign-in attempt was not created");

    expect(attempt.stateHash).toBe(await sha256Hex(state));
    expect(JSON.stringify(attempt)).not.toContain(state);
  });
});

describe("ssoSignInComplete", () => {
  it("issues a session and links an active same-tenant user without creating a user", async () => {
    const harness = await startedHarness();
    const userCount = harness.users.length;

    const result = await ssoSignInComplete(
      harness.dependencies,
      completionInput(harness),
    );

    expect(result.kind).toBe("session_issued");
    expect(harness.identities.rows).toHaveLength(1);
    expect(
      await harness.identities.findByIssuerAndSubject(
        input.issuer,
        "subject-a",
      ),
    ).toMatchObject({ userId: user.id });
    expect(harness.users).toHaveLength(userCount);
    expect(
      harness.auditLogs.rows.filter((row) => row.operation === "sso.sign_in"),
    ).toHaveLength(1);
    expect(harness.auditLogs.rows.at(-1)).toMatchObject({
      operation: "sso.sign_in",
      outcome: "succeeded",
    });
  });

  it.each([
    "Owner.Name@Example.com",
    "OWNER.NAME@EXAMPLE.COM",
    "owner.name@example.com",
  ])(
    "matches an existing user when the verified email is %s",
    async (email) => {
      const harness = createSsoHarness([
        { ...user, email: "owner.name@example.com" },
      ]);
      await configured(harness);
      await ssoSignInStart(harness.dependencies, "tenant-a", "callback");
      const userCount = harness.users.length;
      setClaims(harness, { email });

      const result = await ssoSignInComplete(
        harness.dependencies,
        completionInput(harness),
      );

      expect(result.kind).toBe("session_issued");
      expect(harness.identities.rows).toHaveLength(1);
      expect(
        await harness.identities.findByIssuerAndSubject(
          input.issuer,
          "subject-a",
        ),
      ).toMatchObject({ userId: user.id });
      expect(harness.users).toHaveLength(userCount);
    },
  );

  it("succeeds for the same issuer and subject without creating a second link", async () => {
    const harness = createSsoHarness([otherUser]);
    await configured(harness);
    await ssoSignInStart(harness.dependencies, "tenant-a", "callback");
    setClaims(harness, { email: otherUser.email });
    await ssoSignInComplete(harness.dependencies, completionInput(harness));
    await ssoSignInStart(harness.dependencies, "tenant-a", "callback");
    setClaims(harness, { email: otherUser.email });
    const second = await ssoSignInComplete(
      harness.dependencies,
      completionInput(harness),
    );

    expect(second.kind).toBe("session_issued");
    expect(harness.identities.rows).toHaveLength(1);
  });

  it("rejects reusing a state and leaves the first successful sign-in intact", async () => {
    const harness = await startedHarness();
    const firstInput = completionInput(harness);
    const firstResult = await ssoSignInComplete(
      harness.dependencies,
      firstInput,
    );

    await expectSignInFailure(
      harness,
      () => ssoSignInComplete(harness.dependencies, firstInput),
      [firstInput.state, firstInput.code],
      2,
    );
    expect(firstResult.kind).toBe("session_issued");
    const signInAuditEntries = harness.auditLogs.rows.filter(
      (row) => row.operation === "sso.sign_in",
    );
    expect(signInAuditEntries).toHaveLength(2);
    expect(signInAuditEntries[0]).toMatchObject({
      operation: "sso.sign_in",
      outcome: "succeeded",
    });
    expect(signInAuditEntries[1]).toMatchObject({
      operation: "sso.sign_in",
      outcome: "failed",
    });
    expect(harness.identities.rows).toHaveLength(1);
    expect(harness.sessions.rows).toHaveLength(1);
  });

  it("rejects an expired sign-in attempt", async () => {
    const harness = await startedHarness();
    const request = completionInput(harness);
    harness.clock.advanceMilliseconds(
      SSO_SIGN_IN_ATTEMPT_LIFETIME_MILLISECONDS + 1,
    );

    await expectSignInFailure(
      harness,
      () => ssoSignInComplete(harness.dependencies, request),
      [request.state, request.code],
    );
  });

  it("rejects an unknown state", async () => {
    const harness = createSsoHarness([user]);
    await configured(harness);
    const request = {
      state: "unknown-state",
      code: "authorization-code",
      redirectUri: "callback",
    };

    await expectSignInFailure(
      harness,
      () => ssoSignInComplete(harness.dependencies, request),
      [request.state, request.code],
    );
  });

  it.each([
    ["nonce mismatch", { nonce: "wrong-nonce" }],
    ["issuer mismatch", { issuer: "https://other.example.com" }],
    ["audience without client id", { audience: ["other-client"] }],
    [
      "multiple audiences with wrong authorized party",
      {
        audience: [input.clientId, "other-client"],
        authorizedParty: "other-client",
      },
    ],
    ["expired id token", { expiresAt: "2020-01-01T00:00:00.000Z" }],
    ["unverified email", { emailVerified: false }],
    ["missing email", { email: null }],
    ["email outside the allowed domain", { email: "a@evil.net" }],
  ])("rejects claims with %s", async (_name, mutation) => {
    const harness = await startedHarness();
    const request = completionInput(harness);
    setClaims(harness, mutation);

    await expectSignInFailure(
      harness,
      () => ssoSignInComplete(harness.dependencies, request),
      [request.state, request.code],
    );
  });

  it("rejects provider errors without exposing their text", async () => {
    const harness = await startedHarness();
    const request = completionInput(harness);
    harness.provider.error = new Error("provider-secret-error");

    await expectSignInFailure(
      harness,
      () => ssoSignInComplete(harness.dependencies, request),
      [request.state, request.code, "provider-secret-error"],
    );
  });

  it("rejects an email belonging to another tenant without linking or changing that user", async () => {
    const otherUser = {
      ...user,
      tenantId: "tenant-b",
      email: "other@example.com",
    };
    const harness = createSsoHarness([otherUser]);
    await configured(harness);
    await ssoSignInStart(harness.dependencies, "tenant-a", "callback");
    setClaims(harness);
    const request = completionInput(harness);
    const claims = harness.provider.claims;
    if (!claims) throw new Error("Provider claims were not configured");
    harness.provider.claims = {
      ...claims,
      email: otherUser.email,
    };
    const before = { ...otherUser };

    await expectSignInFailure(
      harness,
      () => ssoSignInComplete(harness.dependencies, request),
      [request.state, request.code],
    );
    expect(harness.identities.rows).toHaveLength(0);
    expect(otherUser).toEqual(before);
  });

  it("rejects an email with no matching user without creating a user", async () => {
    const harness = await startedHarness();
    const request = completionInput(harness);
    const claims = harness.provider.claims;
    if (!claims) throw new Error("Provider claims were not configured");
    harness.provider.claims = {
      ...claims,
      email: "new@example.com",
    };
    const userCount = harness.users.length;

    await expectSignInFailure(
      harness,
      () => ssoSignInComplete(harness.dependencies, request),
      [request.state, request.code],
    );
    expect(harness.users).toHaveLength(userCount);
    expect(harness.identities.rows).toHaveLength(0);
  });

  it("rejects a suspended user without creating a link", async () => {
    const suspended = { ...user, status: "suspended" as const };
    const harness = createSsoHarness([suspended]);
    await configured(harness);
    await ssoSignInStart(harness.dependencies, "tenant-a", "callback");
    setClaims(harness);
    const request = completionInput(harness);
    const claims = harness.provider.claims;
    if (!claims) throw new Error("Provider claims were not configured");
    harness.provider.claims = {
      ...claims,
      email: suspended.email,
    };

    await expectSignInFailure(
      harness,
      () => ssoSignInComplete(harness.dependencies, request),
      [request.state, request.code],
    );
    expect(harness.identities.rows).toHaveLength(0);
  });

  it("rejects an invited user", async () => {
    const invited = { ...user, status: "invited" as const };
    const harness = createSsoHarness([invited]);
    await configured(harness);
    await ssoSignInStart(harness.dependencies, "tenant-a", "callback");
    setClaims(harness);
    const request = completionInput(harness);
    const claims = harness.provider.claims;
    if (!claims) throw new Error("Provider claims were not configured");
    harness.provider.claims = {
      ...claims,
      email: invited.email,
    };

    await expectSignInFailure(
      harness,
      () => ssoSignInComplete(harness.dependencies, request),
      [request.state, request.code],
    );
    expect(harness.identities.rows).toHaveLength(0);
  });

  it("rejects a user already linked to a different subject for the issuer", async () => {
    const harness = await startedHarness();
    const request = completionInput(harness);
    await harness.identities.create({
      tenantId: "tenant-a",
      userId: user.id,
      issuer: input.issuer,
      subject: "old-subject",
      linkedAt: harness.clock.now().toISOString(),
    });

    await expectSignInFailure(
      harness,
      () => ssoSignInComplete(harness.dependencies, request),
      [request.state, request.code],
    );
    expect(harness.identities.rows).toHaveLength(1);
  });

  it("rejects an identity whose tenant differs from the configuration tenant", async () => {
    const harness = await startedHarness();
    const request = completionInput(harness);
    await harness.identities.create({
      tenantId: "tenant-b",
      userId: user.id,
      issuer: input.issuer,
      subject: "subject-a",
      linkedAt: harness.clock.now().toISOString(),
    });

    await expectSignInFailure(
      harness,
      () => ssoSignInComplete(harness.dependencies, request),
      [request.state, request.code],
    );
    expect(harness.identities.rows).toHaveLength(1);
  });

  it("rejects a configuration disabled after sign-in start", async () => {
    const harness = await startedHarness();
    const request = completionInput(harness);
    await ssoConfigurationSave(harness.dependencies, actor, {
      ...input,
      enabled: false,
    });

    await expectSignInFailure(
      harness,
      () => ssoSignInComplete(harness.dependencies, request),
      [request.state, request.code],
    );
  });

  it("returns a second-step challenge for a user with enabled two-factor", async () => {
    const harness = await startedHarness();
    const now = harness.clock.now().toISOString();
    await harness.credentials.save({
      userId: user.id,
      sealedSecret: { ciphertext: "x" },
      enabledAt: now,
      lastUsedTimeStep: null,
      failedAttemptCount: 0,
      lockedUntil: null,
      createdAt: now,
    });

    const result = await ssoSignInComplete(
      harness.dependencies,
      completionInput(harness),
    );

    expect(result.kind).toBe("second_step_required");
    expect(harness.sessions.rows).toHaveLength(0);
    if (result.kind === "second_step_required") {
      expect(harness.challenges.created[0]?.tokenHash).toBe(
        await sha256Hex(result.challengeToken),
      );
      expect(JSON.stringify(harness.challenges.created[0])).not.toContain(
        result.challengeToken,
      );
      expect(JSON.stringify(harness.auditLogs.rows.at(-1))).not.toContain(
        result.challengeToken,
      );
    }
  });

  it("does not record a succeeded sso.sign_in audit while the second factor is still required", async () => {
    const harness = await startedHarness();
    const now = harness.clock.now().toISOString();
    await harness.credentials.save({
      userId: user.id,
      sealedSecret: { ciphertext: "x" },
      enabledAt: now,
      lastUsedTimeStep: null,
      failedAttemptCount: 0,
      lockedUntil: null,
      createdAt: now,
    });

    const result = await ssoSignInComplete(
      harness.dependencies,
      completionInput(harness),
    );

    expect(result.kind).toBe("second_step_required");
    expect(
      harness.auditLogs.rows.filter(
        (row) => row.operation === "sso.sign_in" && row.outcome === "succeeded",
      ),
    ).toHaveLength(0);
    expect(harness.sessions.rows).toHaveLength(0);
  });

  it("issues a session for a user without enabled two-factor", async () => {
    const harness = await startedHarness();

    const result = await ssoSignInComplete(
      harness.dependencies,
      completionInput(harness),
    );

    expect(result.kind).toBe("session_issued");
    if (result.kind === "session_issued") {
      expect(result.actor.id).toBe(user.id);
      expect(harness.sessions.rows[0]?.tokenHash).toBe(
        await sha256Hex(result.token),
      );
      expect(JSON.stringify(harness.sessions.rows[0])).not.toContain(
        result.token,
      );
      expect(JSON.stringify(harness.auditLogs.rows.at(-1))).not.toContain(
        result.token,
      );
    }
  });

  it("records exactly one safe succeeded audit for a successful sign-in", async () => {
    const harness = await startedHarness();
    const request = completionInput(harness);

    await ssoSignInComplete(harness.dependencies, request);

    const entries = harness.auditLogs.rows.filter(
      (row) => row.operation === "sso.sign_in",
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      operation: "sso.sign_in",
      outcome: "succeeded",
    });
    const authorizationInput = harness.provider.authorizationInput;
    if (!authorizationInput)
      throw new Error("Authorization input was not created");
    for (const sensitiveValue of [
      request.state,
      request.code,
      authorizationInput.nonce,
      input.clientSecret,
    ]) {
      expect(JSON.stringify(entries[0])).not.toContain(sensitiveValue);
    }
  });
});
