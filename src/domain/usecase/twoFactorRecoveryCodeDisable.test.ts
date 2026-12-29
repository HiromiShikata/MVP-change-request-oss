import { describe, expect, it } from "vitest";
import { TWO_FACTOR_LOCK_MILLISECONDS } from "@/domain/entity/twoFactorCredential";
import { twoFactorRecoveryCodeHash } from "@/domain/entity/twoFactorRecoveryCode";
import { twoFactorCredentialDisableWithRecoveryCode } from "@/domain/usecase/twoFactorRecoveryCodeDisable";
import {
  createTwoFactorTestHarness,
  type TestUser,
} from "@/domain/usecase/twoFactorTestDoubles";
import { twoFactorCredentialDisable } from "@/domain/usecase/twoFactorUseCase";

const user: TestUser = {
  id: "user-a",
  tenantId: "tenant-a",
  email: "a@example.com",
  name: "A",
  password: "pw",
  status: "active",
  isOwner: true,
  isSuperAdmin: false,
};

async function enabledHarness(recoveryCode = "recovery-1") {
  const harness = await createTwoFactorTestHarness([user]);
  const now = harness.clock.now().toISOString();

  await harness.credentials.save({
    userId: user.id,
    sealedSecret: { ciphertext: "sealed" },
    enabledAt: now,
    lastUsedTimeStep: null,
    failedAttemptCount: 0,
    lockedUntil: null,
    createdAt: now,
  });
  await harness.recoveryCodes.replaceAll(user.id, [
    await twoFactorRecoveryCodeHash(recoveryCode),
    await twoFactorRecoveryCodeHash("recovery-2"),
  ]);

  return harness;
}

describe("twoFactorCredentialDisableWithRecoveryCode", () => {
  it.each(["ABCDE-FGHIJ", "abcde-fghij", "ABCDEFGHIJ"])(
    "accepts the issued recovery code as %s when disabling two-factor",
    async (recoveryCode) => {
      const harness = await enabledHarness("ABCDEFGHIJ");

      await twoFactorCredentialDisableWithRecoveryCode(
        harness.dependencies,
        harness.actorOf(user),
        recoveryCode,
      );

      expect(await harness.credentials.findByUserId(user.id)).toBeNull();
      expect(harness.recoveryCodes.hashesOf(user.id)).toEqual([]);
    },
  );

  it("rejects a recovery code with a different value as invalid", async () => {
    const harness = await enabledHarness("ABCDEFGHIJ");

    await expect(
      twoFactorCredentialDisableWithRecoveryCode(
        harness.dependencies,
        harness.actorOf(user),
        "KLMNO-PQRST",
      ),
    ).rejects.toMatchObject({ kind: "invalid" });

    expect(
      (await harness.credentials.findByUserId(user.id))?.failedAttemptCount,
    ).toBe(1);
  });

  it("disables two-factor with a correct unused recovery code", async () => {
    const harness = await enabledHarness();

    await twoFactorCredentialDisableWithRecoveryCode(
      harness.dependencies,
      harness.actorOf(user),
      "recovery-1",
    );

    expect(await harness.credentials.findByUserId(user.id)).toBeNull();
    expect(harness.recoveryCodes.hashesOf(user.id)).toEqual([]);
    expect(harness.auditLogs.rows).toHaveLength(1);
    expect(harness.auditLogs.rows[0]).toMatchObject({
      operation: "two_factor.disable",
      outcome: "succeeded",
    });
  });

  it("consumes the recovery code so it cannot be used again", async () => {
    const harness = await enabledHarness();

    await twoFactorCredentialDisableWithRecoveryCode(
      harness.dependencies,
      harness.actorOf(user),
      "recovery-1",
    );

    await expect(
      twoFactorCredentialDisableWithRecoveryCode(
        harness.dependencies,
        harness.actorOf(user),
        "recovery-1",
      ),
    ).rejects.toMatchObject({ kind: "not_found" });
  });

  it("rejects one wrong recovery code and records one failure", async () => {
    const harness = await enabledHarness();

    await expect(
      twoFactorCredentialDisableWithRecoveryCode(
        harness.dependencies,
        harness.actorOf(user),
        "wrong-code",
      ),
    ).rejects.toMatchObject({ kind: "invalid" });

    expect(
      (await harness.credentials.findByUserId(user.id))?.failedAttemptCount,
    ).toBe(1);
  });

  it("locks after five wrong recovery codes and refuses both factors", async () => {
    const harness = await enabledHarness();

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expect(
        twoFactorCredentialDisableWithRecoveryCode(
          harness.dependencies,
          harness.actorOf(user),
          `wrong-${attempt}`,
        ),
      ).rejects.toMatchObject({ kind: "invalid" });
    }

    await expect(
      twoFactorCredentialDisable(
        harness.dependencies,
        harness.actorOf(user),
        "000000",
      ),
    ).rejects.toMatchObject({ kind: "unavailable" });
    await expect(
      twoFactorCredentialDisableWithRecoveryCode(
        harness.dependencies,
        harness.actorOf(user),
        "recovery-1",
      ),
    ).rejects.toMatchObject({ kind: "unavailable" });
  });

  it("keeps the lock for exactly TWO_FACTOR_LOCK_MILLISECONDS", async () => {
    const harness = await enabledHarness();

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expect(
        twoFactorCredentialDisableWithRecoveryCode(
          harness.dependencies,
          harness.actorOf(user),
          `wrong-${attempt}`,
        ),
      ).rejects.toMatchObject({ kind: "invalid" });
    }

    harness.clock.advanceMilliseconds(TWO_FACTOR_LOCK_MILLISECONDS - 1);
    await expect(
      twoFactorCredentialDisableWithRecoveryCode(
        harness.dependencies,
        harness.actorOf(user),
        "recovery-1",
      ),
    ).rejects.toMatchObject({ kind: "unavailable" });
    harness.clock.advanceMilliseconds(1);
    await expect(
      twoFactorCredentialDisableWithRecoveryCode(
        harness.dependencies,
        harness.actorOf(user),
        "recovery-1",
      ),
    ).resolves.toBeUndefined();
  });

  it("returns not_found when the user has no enabled two-factor credential", async () => {
    const harness = await createTwoFactorTestHarness([user]);

    await expect(
      twoFactorCredentialDisableWithRecoveryCode(
        harness.dependencies,
        harness.actorOf(user),
        "recovery-1",
      ),
    ).rejects.toMatchObject({ kind: "not_found" });
  });
});
