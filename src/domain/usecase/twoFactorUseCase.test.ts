import { describe, expect, it } from "vitest";
import { DomainError } from "@/domain/entity/domainError";
import { sha256Hex } from "@/domain/entity/token";
import { totpCodeAt, totpTimeStepAt } from "@/domain/entity/totp";
import {
  createTwoFactorTestHarness,
  type TestUser,
  type TwoFactorTestHarness,
} from "@/domain/usecase/twoFactorTestDoubles";
import {
  sessionCompleteTwoFactor,
  sessionCreateWithTwoFactor,
  twoFactorCredentialDisable,
  twoFactorCredentialSetupConfirm,
  twoFactorCredentialSetupStart,
} from "@/domain/usecase/twoFactorUseCase";

const PASSWORD = "correct horse battery staple";
const WRONG_PASSWORD = "wrong password value";
const THIRTY_SECONDS = 30 * 1000;
const FIFTEEN_MINUTES = 15 * 60 * 1000;

const owner: TestUser = {
  id: "user-owner",
  tenantId: "tenant-a",
  email: "owner@example.com",
  name: "Owner",
  password: PASSWORD,
  status: "active",
  isOwner: true,
  isSuperAdmin: false,
};
const member: TestUser = {
  id: "user-member",
  tenantId: "tenant-a",
  email: "member@example.com",
  name: "Member",
  password: PASSWORD,
  status: "active",
  isOwner: false,
  isSuperAdmin: false,
};

async function codeNow(
  harness: TwoFactorTestHarness,
  secretBase32: string,
): Promise<string> {
  return totpCodeAt(secretBase32, totpTimeStepAt(harness.clock.current));
}

async function enableTwoFactor(harness: TwoFactorTestHarness, user: TestUser) {
  const actor = harness.actorOf(user);
  const started = await twoFactorCredentialSetupStart(
    harness.dependencies,
    actor,
  );
  const confirmed = await twoFactorCredentialSetupConfirm(
    harness.dependencies,
    actor,
    await codeNow(harness, started.secretBase32),
  );
  harness.clock.advanceMilliseconds(THIRTY_SECONDS);
  return {
    secretBase32: started.secretBase32,
    recoveryCodes: confirmed.recoveryCodes,
  };
}

async function expectDomainError(
  promise: Promise<unknown>,
  kind: DomainError["kind"],
): Promise<void> {
  await expect(promise).rejects.toMatchObject({ kind });
  await expect(promise).rejects.toBeInstanceOf(DomainError);
}

function yieldAfterCredentialReads(
  harness: TwoFactorTestHarness,
  expectedReads: number,
): void {
  const findByUserId = harness.credentials.findByUserId.bind(
    harness.credentials,
  );
  let reads = 0;
  let release!: () => void;
  const allReads = new Promise<void>((resolve) => {
    release = resolve;
  });
  harness.credentials.findByUserId = async (userId) => {
    const credential = await findByUserId(userId);
    reads += 1;
    if (reads === expectedReads) release();
    await allReads;
    return credential;
  };
}

describe("twoFactorCredentialSetupStart", () => {
  it("returns a secret and an otpauth URI, stores only a pending credential with a sealed secret", async () => {
    const harness = await createTwoFactorTestHarness([owner]);
    const started = await twoFactorCredentialSetupStart(
      harness.dependencies,
      harness.actorOf(owner),
    );

    expect(started.secretBase32).toMatch(/^[A-Z2-7]{32}$/);
    expect(started.provisioningUri).toContain(`secret=${started.secretBase32}`);
    expect(harness.credentials.saved).toHaveLength(1);
    const stored = harness.credentials.saved[0];
    expect(stored?.enabledAt).toBeNull();
    expect(stored?.userId).toBe(owner.id);
    expect(JSON.stringify(harness.credentials.saved)).not.toContain(
      started.secretBase32,
    );
  });

  it("writes a succeeded audit log entry for the set-up with the user's tenant", async () => {
    const harness = await createTwoFactorTestHarness([owner]);
    await twoFactorCredentialSetupStart(
      harness.dependencies,
      harness.actorOf(owner),
    );

    expect(harness.auditLogs.rows).toEqual([
      expect.objectContaining({
        tenantId: "tenant-a",
        actorUserId: owner.id,
        operation: "two_factor.setup",
        objectType: "TwoFactorCredential",
        objectId: owner.id,
        outcome: "succeeded",
        occurredAt: "2026-12-28T09:00:00.000Z",
      }),
    ]);
  });

  it("replaces a pending credential with a new secret", async () => {
    const harness = await createTwoFactorTestHarness([owner]);
    const first = await twoFactorCredentialSetupStart(
      harness.dependencies,
      harness.actorOf(owner),
    );
    const second = await twoFactorCredentialSetupStart(
      harness.dependencies,
      harness.actorOf(owner),
    );

    expect(second.secretBase32).not.toBe(first.secretBase32);
  });

  it("refuses to start again while two-factor authentication is enabled", async () => {
    const harness = await createTwoFactorTestHarness([owner]);
    await enableTwoFactor(harness, owner);

    await expectDomainError(
      twoFactorCredentialSetupStart(
        harness.dependencies,
        harness.actorOf(owner),
      ),
      "conflict",
    );
  });
});

describe("twoFactorCredentialSetupConfirm", () => {
  it("enables two-factor authentication on the first correct code and returns ten single-use recovery codes", async () => {
    const harness = await createTwoFactorTestHarness([owner]);
    const actor = harness.actorOf(owner);
    const started = await twoFactorCredentialSetupStart(
      harness.dependencies,
      actor,
    );
    const confirmed = await twoFactorCredentialSetupConfirm(
      harness.dependencies,
      actor,
      await codeNow(harness, started.secretBase32),
    );

    expect(confirmed.recoveryCodes).toHaveLength(10);
    const stored = await harness.dependencies.twoFactorCredentials.findByUserId(
      owner.id,
    );
    expect(stored?.enabledAt).toBe("2026-12-28T09:00:00.000Z");
    expect(stored?.lastUsedTimeStep).toBe(
      totpTimeStepAt(harness.clock.current),
    );
    expect(harness.recoveryCodes.unusedCount(owner.id)).toBe(10);
    for (const code of confirmed.recoveryCodes) {
      expect(harness.recoveryCodes.hashesOf(owner.id)).toContain(
        await sha256Hex(code.replace("-", "")),
      );
    }
    expect(
      JSON.stringify(harness.recoveryCodes.hashesOf(owner.id)),
    ).not.toContain(confirmed.recoveryCodes[0]);
  });

  it("does not enable on a wrong code and counts the failure", async () => {
    const harness = await createTwoFactorTestHarness([owner]);
    const actor = harness.actorOf(owner);
    await twoFactorCredentialSetupStart(harness.dependencies, actor);

    await expectDomainError(
      twoFactorCredentialSetupConfirm(harness.dependencies, actor, "000000"),
      "invalid",
    );
    const stored = await harness.dependencies.twoFactorCredentials.findByUserId(
      owner.id,
    );
    expect(stored?.enabledAt).toBeNull();
    expect(stored?.failedAttemptCount).toBe(1);
  });

  it("fails with not_found when no set-up is pending", async () => {
    const harness = await createTwoFactorTestHarness([owner]);

    await expectDomainError(
      twoFactorCredentialSetupConfirm(
        harness.dependencies,
        harness.actorOf(owner),
        "000000",
      ),
      "not_found",
    );
  });

  it("refuses to confirm again once enabled", async () => {
    const harness = await createTwoFactorTestHarness([owner]);
    const enabled = await enableTwoFactor(harness, owner);

    await expectDomainError(
      twoFactorCredentialSetupConfirm(
        harness.dependencies,
        harness.actorOf(owner),
        await codeNow(harness, enabled.secretBase32),
      ),
      "conflict",
    );
  });
});

describe("two-factor failed attempts", () => {
  it("locks the credential after five wrong codes and unlocks after fifteen minutes", async () => {
    const harness = await createTwoFactorTestHarness([owner]);
    const actor = harness.actorOf(owner);
    const started = await twoFactorCredentialSetupStart(
      harness.dependencies,
      actor,
    );

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expectDomainError(
        twoFactorCredentialSetupConfirm(harness.dependencies, actor, "000000"),
        "invalid",
      );
    }
    await expectDomainError(
      twoFactorCredentialSetupConfirm(
        harness.dependencies,
        actor,
        await codeNow(harness, started.secretBase32),
      ),
      "unavailable",
    );

    harness.clock.advanceMilliseconds(FIFTEEN_MINUTES + 1000);
    const confirmed = await twoFactorCredentialSetupConfirm(
      harness.dependencies,
      actor,
      await codeNow(harness, started.secretBase32),
    );
    expect(confirmed.recoveryCodes).toHaveLength(10);
  });
});

describe("twoFactorCredentialDisable", () => {
  it("fails with not_found when two-factor authentication is not enabled", async () => {
    const harness = await createTwoFactorTestHarness([owner]);

    await expectDomainError(
      twoFactorCredentialDisable(
        harness.dependencies,
        harness.actorOf(owner),
        "000000",
      ),
      "not_found",
    );
  });

  it("keeps two-factor authentication on a wrong code", async () => {
    const harness = await createTwoFactorTestHarness([owner]);
    await enableTwoFactor(harness, owner);

    await expectDomainError(
      twoFactorCredentialDisable(
        harness.dependencies,
        harness.actorOf(owner),
        "000000",
      ),
      "invalid",
    );
    expect(
      await harness.dependencies.twoFactorCredentials.findByUserId(owner.id),
    ).not.toBeNull();
    expect(harness.recoveryCodes.unusedCount(owner.id)).toBe(10);
  });

  it("removes the credential and recovery codes on a correct code, so sign-in no longer asks for a second step", async () => {
    const harness = await createTwoFactorTestHarness([owner]);
    const enabled = await enableTwoFactor(harness, owner);

    await twoFactorCredentialDisable(
      harness.dependencies,
      harness.actorOf(owner),
      await codeNow(harness, enabled.secretBase32),
    );

    expect(
      await harness.dependencies.twoFactorCredentials.findByUserId(owner.id),
    ).toBeNull();
    expect(harness.recoveryCodes.unusedCount(owner.id)).toBe(0);
    const step = await sessionCreateWithTwoFactor(
      harness.dependencies,
      owner.email,
      PASSWORD,
    );
    expect(step.kind).toBe("session_issued");
  });

  it("rejects a code whose time step was already used to sign in", async () => {
    const harness = await createTwoFactorTestHarness([owner]);
    const enabled = await enableTwoFactor(harness, owner);
    const step = await sessionCreateWithTwoFactor(
      harness.dependencies,
      owner.email,
      PASSWORD,
    );
    expect(step.kind).toBe("second_step_required");
    if (step.kind !== "second_step_required") return;
    const code = await codeNow(harness, enabled.secretBase32);
    await sessionCompleteTwoFactor(harness.dependencies, step.challengeToken, {
      kind: "totp",
      code,
    });

    await expectDomainError(
      twoFactorCredentialDisable(
        harness.dependencies,
        harness.actorOf(owner),
        code,
      ),
      "invalid",
    );
  });
});

describe("sessionCreateWithTwoFactor", () => {
  it("issues a session at once for a user without two-factor authentication and records the login", async () => {
    const harness = await createTwoFactorTestHarness([member]);

    const step = await sessionCreateWithTwoFactor(
      harness.dependencies,
      member.email,
      PASSWORD,
    );

    expect(step).toMatchObject({
      kind: "session_issued",
      actor: { id: member.id },
    });
    expect(harness.sessionTokenHashes).toHaveLength(1);
    expect(harness.auditLogs.rows).toEqual([
      expect.objectContaining({
        tenantId: "tenant-a",
        actorUserId: member.id,
        operation: "session.create",
        outcome: "succeeded",
      }),
    ]);
  });

  it("treats a pending, not yet confirmed two-factor set-up as no two-factor authentication", async () => {
    const harness = await createTwoFactorTestHarness([member]);
    await twoFactorCredentialSetupStart(
      harness.dependencies,
      harness.actorOf(member),
    );

    const step = await sessionCreateWithTwoFactor(
      harness.dependencies,
      member.email,
      PASSWORD,
    );

    expect(step.kind).toBe("session_issued");
  });

  it.each([
    {
      label: "wrong password",
      email: member.email,
      password: WRONG_PASSWORD,
      auditUser: member.id,
      tenant: "tenant-a",
    },
    {
      label: "unknown email",
      email: "nobody@example.com",
      password: PASSWORD,
      auditUser: null,
      tenant: null,
    },
  ])(
    "refuses $label with the same message and records a failed login",
    async ({ email, password, auditUser, tenant }) => {
      const harness = await createTwoFactorTestHarness([member]);

      await expectDomainError(
        sessionCreateWithTwoFactor(harness.dependencies, email, password),
        "unauthenticated",
      );
      expect(harness.sessionTokenHashes).toHaveLength(0);
      expect(harness.auditLogs.rows).toEqual([
        expect.objectContaining({
          tenantId: tenant,
          actorUserId: auditUser,
          operation: "session.create",
          outcome: "failed",
        }),
      ]);
    },
  );

  it("refuses a suspended user with the same failed login", async () => {
    const suspended: TestUser = { ...member, status: "suspended" };
    const harness = await createTwoFactorTestHarness([suspended]);

    await expectDomainError(
      sessionCreateWithTwoFactor(
        harness.dependencies,
        suspended.email,
        PASSWORD,
      ),
      "unauthenticated",
    );
  });

  it("returns a second-step challenge without a session when two-factor authentication is enabled", async () => {
    const harness = await createTwoFactorTestHarness([owner]);
    await enableTwoFactor(harness, owner);
    harness.sessionTokenHashes.length = 0;

    const step = await sessionCreateWithTwoFactor(
      harness.dependencies,
      owner.email,
      PASSWORD,
    );

    expect(step.kind).toBe("second_step_required");
    if (step.kind !== "second_step_required") return;
    expect(harness.sessionTokenHashes).toHaveLength(0);
    expect(harness.challenges.created).toEqual([
      expect.objectContaining({
        tokenHash: await sha256Hex(step.challengeToken),
        userId: owner.id,
        expiresAt: "2026-12-28T09:05:30.000Z",
        consumedAt: null,
      }),
    ]);
    expect(step.expiresAt).toBe("2026-12-28T09:05:30.000Z");
  });
});

describe("sessionCompleteTwoFactor", () => {
  async function challengeAfterPassword(
    harness: TwoFactorTestHarness,
  ): Promise<string> {
    const step = await sessionCreateWithTwoFactor(
      harness.dependencies,
      owner.email,
      PASSWORD,
    );
    if (step.kind !== "second_step_required")
      throw new Error("expected second step");
    return step.challengeToken;
  }

  it("allows only one concurrent second-step attempt for the same valid code", async () => {
    const harness = await createTwoFactorTestHarness([owner]);
    const enabled = await enableTwoFactor(harness, owner);
    const firstChallenge = await challengeAfterPassword(harness);
    const secondChallenge = await challengeAfterPassword(harness);
    const code = await codeNow(harness, enabled.secretBase32);
    yieldAfterCredentialReads(harness, 2);

    const results = await Promise.allSettled([
      sessionCompleteTwoFactor(harness.dependencies, firstChallenge, {
        kind: "totp",
        code,
      }),
      sessionCompleteTwoFactor(harness.dependencies, secondChallenge, {
        kind: "totp",
        code,
      }),
    ]);

    expect(
      results.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    const rejected = results.filter(
      (result): result is PromiseRejectedResult => result.status === "rejected",
    );
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.reason).toMatchObject({
      kind: "unauthenticated",
      message:
        "二要素認証の確認の期限が切れています。最初からやり直してください",
    });
  });

  it("audits the losing concurrent attempt with an adjacent valid code", async () => {
    const harness = await createTwoFactorTestHarness([owner]);
    const enabled = await enableTwoFactor(harness, owner);
    harness.clock.advanceMilliseconds(THIRTY_SECONDS);
    const challenge = await challengeAfterPassword(harness);
    const currentTimeStep = totpTimeStepAt(harness.clock.current);
    const previousCode = await totpCodeAt(
      enabled.secretBase32,
      currentTimeStep - 1,
    );
    const currentCode = await totpCodeAt(enabled.secretBase32, currentTimeStep);
    const failedAuditRowsBefore = harness.auditLogs.rows.filter(
      (row) =>
        row.actorUserId === owner.id &&
        row.operation === "session.complete_two_factor" &&
        row.outcome === "failed",
    ).length;
    const auditRowsBefore = harness.auditLogs.rows.length;
    yieldAfterCredentialReads(harness, 2);
    const appendAuditLog = harness.auditLogs.append.bind(harness.auditLogs);
    harness.auditLogs.append = async (log) => {
      if (log.outcome === "succeeded") {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      await appendAuditLog(log);
    };

    const results = await Promise.allSettled([
      sessionCompleteTwoFactor(harness.dependencies, challenge, {
        kind: "totp",
        code: previousCode,
      }),
      sessionCompleteTwoFactor(harness.dependencies, challenge, {
        kind: "totp",
        code: currentCode,
      }),
    ]);

    expect(
      results.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    const rejected = results.filter(
      (result): result is PromiseRejectedResult => result.status === "rejected",
    );
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.reason).toMatchObject({ kind: "unauthenticated" });
    expect(
      harness.auditLogs.rows.filter(
        (row) =>
          row.actorUserId === owner.id &&
          row.operation === "session.complete_two_factor" &&
          row.outcome === "failed",
      ),
    ).toHaveLength(failedAuditRowsBefore + 1);
    const attemptAuditOutcomes = harness.auditLogs.rows
      .slice(auditRowsBefore)
      .filter(
        (row) =>
          row.actorUserId === owner.id &&
          row.operation === "session.complete_two_factor",
      )
      .map((row) => row.outcome)
      .sort();
    expect(attemptAuditOutcomes).toEqual(["failed", "succeeded"]);
  });

  it("locks a credential after five of ten concurrent wrong second-step codes", async () => {
    const harness = await createTwoFactorTestHarness([owner]);
    const enabled = await enableTwoFactor(harness, owner);
    const challenge = await challengeAfterPassword(harness);
    yieldAfterCredentialReads(harness, 10);

    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () =>
        sessionCompleteTwoFactor(harness.dependencies, challenge, {
          kind: "totp",
          code: "000000",
        }),
      ),
    );

    expect(results.every((result) => result.status === "rejected")).toBe(true);
    expect(
      (await harness.dependencies.twoFactorCredentials.findByUserId(owner.id))
        ?.failedAttemptCount,
    ).toBeGreaterThanOrEqual(5);
    await expectDomainError(
      sessionCompleteTwoFactor(harness.dependencies, challenge, {
        kind: "totp",
        code: await codeNow(harness, enabled.secretBase32),
      }),
      "unavailable",
    );
  });

  it("issues a session on the correct authenticator code and records the completed login", async () => {
    const harness = await createTwoFactorTestHarness([owner]);
    const enabled = await enableTwoFactor(harness, owner);
    const challenge = await challengeAfterPassword(harness);

    const issued = await sessionCompleteTwoFactor(
      harness.dependencies,
      challenge,
      {
        kind: "totp",
        code: await codeNow(harness, enabled.secretBase32),
      },
    );

    expect(issued.actor.id).toBe(owner.id);
    expect(harness.sessionTokenHashes).toHaveLength(1);
    expect(harness.auditLogs.rows.at(-1)).toEqual(
      expect.objectContaining({
        actorUserId: owner.id,
        operation: "session.complete_two_factor",
        outcome: "succeeded",
      }),
    );
  });

  it("a correct code clears earlier wrong-code failures even when the repository does not reset them", async () => {
    const harness = await createTwoFactorTestHarness([owner]);
    const enabled = await enableTwoFactor(harness, owner);
    const originalTryAcceptTimeStep =
      harness.credentials.tryAcceptTimeStep.bind(harness.credentials);
    harness.credentials.tryAcceptTimeStep = async (userId, timeStep) => {
      const before = await harness.credentials.findByUserId(userId);
      const accepted = await originalTryAcceptTimeStep(userId, timeStep);
      if (accepted && before) {
        const after = await harness.credentials.findByUserId(userId);
        if (after) {
          await harness.credentials.save({
            ...after,
            failedAttemptCount: before.failedAttemptCount,
          });
        }
      }
      return accepted;
    };

    try {
      for (let attempt = 0; attempt < 4; attempt += 1) {
        await expectDomainError(
          sessionCompleteTwoFactor(
            harness.dependencies,
            await challengeAfterPassword(harness),
            { kind: "totp", code: "000000" },
          ),
          "invalid",
        );
      }

      await sessionCompleteTwoFactor(
        harness.dependencies,
        await challengeAfterPassword(harness),
        { kind: "totp", code: await codeNow(harness, enabled.secretBase32) },
      );

      await expectDomainError(
        sessionCompleteTwoFactor(
          harness.dependencies,
          await challengeAfterPassword(harness),
          { kind: "totp", code: "000000" },
        ),
        "invalid",
      );

      harness.clock.advanceMilliseconds(THIRTY_SECONDS);
      const issued = await sessionCompleteTwoFactor(
        harness.dependencies,
        await challengeAfterPassword(harness),
        { kind: "totp", code: await codeNow(harness, enabled.secretBase32) },
      );
      expect(issued.actor.id).toBe(owner.id);
    } finally {
      harness.credentials.tryAcceptTimeStep = originalTryAcceptTimeStep;
    }
  });

  it("keeps the challenge open after a wrong code so that a correct retry succeeds", async () => {
    const harness = await createTwoFactorTestHarness([owner]);
    const enabled = await enableTwoFactor(harness, owner);
    const challenge = await challengeAfterPassword(harness);

    await expectDomainError(
      sessionCompleteTwoFactor(harness.dependencies, challenge, {
        kind: "totp",
        code: "000000",
      }),
      "invalid",
    );
    const issued = await sessionCompleteTwoFactor(
      harness.dependencies,
      challenge,
      {
        kind: "totp",
        code: await codeNow(harness, enabled.secretBase32),
      },
    );
    expect(issued.actor.id).toBe(owner.id);
  });

  it("rejects a challenge that was already completed", async () => {
    const harness = await createTwoFactorTestHarness([owner]);
    const enabled = await enableTwoFactor(harness, owner);
    const challenge = await challengeAfterPassword(harness);
    await sessionCompleteTwoFactor(harness.dependencies, challenge, {
      kind: "totp",
      code: await codeNow(harness, enabled.secretBase32),
    });
    harness.clock.advanceMilliseconds(THIRTY_SECONDS);

    await expectDomainError(
      sessionCompleteTwoFactor(harness.dependencies, challenge, {
        kind: "totp",
        code: await codeNow(harness, enabled.secretBase32),
      }),
      "unauthenticated",
    );
  });

  it("rejects a challenge older than five minutes", async () => {
    const harness = await createTwoFactorTestHarness([owner]);
    const enabled = await enableTwoFactor(harness, owner);
    const challenge = await challengeAfterPassword(harness);
    harness.clock.advanceMilliseconds(5 * 60 * 1000 + 1000);

    await expectDomainError(
      sessionCompleteTwoFactor(harness.dependencies, challenge, {
        kind: "totp",
        code: await codeNow(harness, enabled.secretBase32),
      }),
      "unauthenticated",
    );
  });

  it("records a failed login when the known user's challenge is expired", async () => {
    const harness = await createTwoFactorTestHarness([owner]);
    const enabled = await enableTwoFactor(harness, owner);
    const challenge = await challengeAfterPassword(harness);
    harness.clock.advanceMilliseconds(5 * 60 * 1000 + 1000);

    await expectDomainError(
      sessionCompleteTwoFactor(harness.dependencies, challenge, {
        kind: "totp",
        code: await codeNow(harness, enabled.secretBase32),
      }),
      "unauthenticated",
    );
    expect(harness.auditLogs.rows.at(-1)).toEqual(
      expect.objectContaining({
        actorUserId: owner.id,
        operation: "session.complete_two_factor",
        outcome: "failed",
      }),
    );
  });

  it("records a failed login when the known user's challenge was consumed", async () => {
    const harness = await createTwoFactorTestHarness([owner]);
    const enabled = await enableTwoFactor(harness, owner);
    const challenge = await challengeAfterPassword(harness);
    const code = await codeNow(harness, enabled.secretBase32);
    await sessionCompleteTwoFactor(harness.dependencies, challenge, {
      kind: "totp",
      code,
    });

    await expectDomainError(
      sessionCompleteTwoFactor(harness.dependencies, challenge, {
        kind: "totp",
        code,
      }),
      "unauthenticated",
    );
    expect(harness.auditLogs.rows.at(-1)).toEqual(
      expect.objectContaining({
        actorUserId: owner.id,
        operation: "session.complete_two_factor",
        outcome: "failed",
      }),
    );
  });

  it("accepts a recovery code once, normalizing its spelling, and rejects it afterwards", async () => {
    const harness = await createTwoFactorTestHarness([owner]);
    const enabled = await enableTwoFactor(harness, owner);
    const [firstCode] = enabled.recoveryCodes;
    if (!firstCode) throw new Error("no recovery code");
    const spelledLoosely = firstCode.toLowerCase().replace("-", " ");

    const challenge = await challengeAfterPassword(harness);
    const issued = await sessionCompleteTwoFactor(
      harness.dependencies,
      challenge,
      {
        kind: "recovery_code",
        code: spelledLoosely,
      },
    );
    expect(issued.actor.id).toBe(owner.id);
    expect(harness.recoveryCodes.unusedCount(owner.id)).toBe(9);

    const second = await challengeAfterPassword(harness);
    await expectDomainError(
      sessionCompleteTwoFactor(harness.dependencies, second, {
        kind: "recovery_code",
        code: firstCode,
      }),
      "invalid",
    );
  });

  it("rejects a recovery code that was never issued", async () => {
    const harness = await createTwoFactorTestHarness([owner]);
    await enableTwoFactor(harness, owner);
    const challenge = await challengeAfterPassword(harness);

    await expectDomainError(
      sessionCompleteTwoFactor(harness.dependencies, challenge, {
        kind: "recovery_code",
        code: "ZZZZZ-ZZZZZ",
      }),
      "invalid",
    );
  });

  it("rejects an unknown challenge token", async () => {
    const harness = await createTwoFactorTestHarness([owner]);
    await enableTwoFactor(harness, owner);

    await expectDomainError(
      sessionCompleteTwoFactor(harness.dependencies, "not-issued-token", {
        kind: "totp",
        code: "000000",
      }),
      "unauthenticated",
    );
  });

  it("locks second-step codes after repeated wrong codes", async () => {
    const harness = await createTwoFactorTestHarness([owner]);
    const enabled = await enableTwoFactor(harness, owner);
    const challenge = await challengeAfterPassword(harness);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expectDomainError(
        sessionCompleteTwoFactor(harness.dependencies, challenge, {
          kind: "totp",
          code: "000000",
        }),
        "invalid",
      );
    }
    await expectDomainError(
      sessionCompleteTwoFactor(harness.dependencies, challenge, {
        kind: "totp",
        code: await codeNow(harness, enabled.secretBase32),
      }),
      "unavailable",
    );
  });
});
