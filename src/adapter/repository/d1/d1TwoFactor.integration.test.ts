import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { D1TwoFactorCredentialRepository } from "@/adapter/repository/d1/d1TwoFactorCredentialRepository";
import { D1TwoFactorLoginChallengeRepository } from "@/adapter/repository/d1/d1TwoFactorLoginChallengeRepository";
import { D1TwoFactorRecoveryCodeRepository } from "@/adapter/repository/d1/d1TwoFactorRecoveryCodeRepository";
import {
  TWO_FACTOR_LOCK_MILLISECONDS,
  type TwoFactorCredential,
} from "@/domain/entity/twoFactorCredential";
import type { TwoFactorLoginChallenge } from "@/domain/entity/twoFactorLoginChallenge";
import {
  createTestHarness,
  insertTenant,
  insertUser,
  type TestHarness,
} from "@/test/harness";

const tenantId = "tenant-a";
const userId = "user-a";
const otherUserId = "user-b";
const now = new Date("2027-01-10T01:00:00.000Z");

function credentialFor(
  id: string,
  overrides: Partial<TwoFactorCredential> = {},
): TwoFactorCredential {
  return {
    userId: id,
    sealedSecret: { ciphertext: "1.nonce.ciphertext" },
    enabledAt: null,
    lastUsedTimeStep: null,
    failedAttemptCount: 0,
    lockedUntil: null,
    createdAt: "2027-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("D1 two-factor repositories", { timeout: 60000 }, () => {
  let harness: TestHarness;
  let credentials: D1TwoFactorCredentialRepository;
  let challenges: D1TwoFactorLoginChallengeRepository;
  let recoveryCodes: D1TwoFactorRecoveryCodeRepository;

  beforeAll(async () => {
    harness = await createTestHarness();
    credentials = new D1TwoFactorCredentialRepository(harness.env.DB);
    challenges = new D1TwoFactorLoginChallengeRepository(harness.env.DB);
    recoveryCodes = new D1TwoFactorRecoveryCodeRepository(harness.env.DB);
  }, 60000);

  beforeEach(async () => {
    await harness.reset();
    await insertTenant(harness.env.DB, tenantId);
    await insertUser(harness.env.DB, {
      id: userId,
      tenantId,
      email: "a@example.test",
      name: "A",
    });
    await insertUser(harness.env.DB, {
      id: otherUserId,
      tenantId,
      email: "b@example.test",
      name: "B",
    });
  }, 60000);

  afterAll(async () => {
    await harness.close();
  });

  describe("TwoFactorCredentialRepository", () => {
    it("returns null for a user without a credential and round-trips a saved credential", async () => {
      expect(await credentials.findByUserId(userId)).toBeNull();

      const saved = credentialFor(userId, {
        enabledAt: null,
        lockedUntil: null,
      });
      await credentials.save(saved);

      expect(await credentials.findByUserId(userId)).toEqual(saved);
    });

    it("replaces the stored credential on a second save of the same user", async () => {
      await credentials.save(credentialFor(userId));
      const confirmed = credentialFor(userId, {
        enabledAt: "2027-01-02T00:00:00.000Z",
        lastUsedTimeStep: 100,
        sealedSecret: { ciphertext: "1.other.value" },
      });
      await credentials.save(confirmed);

      expect(await credentials.findByUserId(userId)).toEqual(confirmed);
    });

    it.each([
      {
        label: "no step used yet",
        stored: null,
        attempted: 50,
        accepted: true,
      },
      { label: "a later step", stored: 50, attempted: 51, accepted: true },
      { label: "the same step", stored: 50, attempted: 50, accepted: false },
      { label: "an earlier step", stored: 50, attempted: 49, accepted: false },
    ])(
      "accepts a time step only when it is later than the stored one ($label)",
      async ({ stored, attempted, accepted }) => {
        await credentials.save(
          credentialFor(userId, { lastUsedTimeStep: stored }),
        );

        expect(await credentials.tryAcceptTimeStep(userId, attempted)).toBe(
          accepted,
        );
      },
    );

    it("lets exactly one of many concurrent acceptances of the same time step win", async () => {
      await credentials.save(credentialFor(userId, { lastUsedTimeStep: 10 }));

      const results = await Promise.all(
        Array.from({ length: 10 }, () =>
          credentials.tryAcceptTimeStep(userId, 11),
        ),
      );

      expect(results.filter(Boolean)).toHaveLength(1);
      expect((await credentials.findByUserId(userId))?.lastUsedTimeStep).toBe(
        11,
      );
    });

    it("counts concurrent failures exactly and locks at the maximum with the domain lock period", async () => {
      await credentials.save(credentialFor(userId));

      const counts = await Promise.all(
        Array.from({ length: 5 }, () => credentials.recordFailure(userId, now)),
      );

      expect([...counts].sort((left, right) => left - right)).toEqual([
        1, 2, 3, 4, 5,
      ]);
      const stored = await credentials.findByUserId(userId);
      expect(stored?.failedAttemptCount).toBe(5);
      expect(stored?.lockedUntil).toBe(
        new Date(now.getTime() + TWO_FACTOR_LOCK_MILLISECONDS).toISOString(),
      );
    });

    it("keeps the lock unset below the maximum and clears failures on reset", async () => {
      await credentials.save(credentialFor(userId));
      await credentials.recordFailure(userId, now);
      await credentials.recordFailure(userId, now);

      expect(await credentials.findByUserId(userId)).toMatchObject({
        failedAttemptCount: 2,
        lockedUntil: null,
      });

      await credentials.resetFailures(userId);

      expect(await credentials.findByUserId(userId)).toMatchObject({
        failedAttemptCount: 0,
        lockedUntil: null,
      });
    });

    it("rejects recording a failure for a user without a credential", async () => {
      await expect(credentials.recordFailure(userId, now)).rejects.toThrow(
        "two-factor credential does not exist",
      );
    });

    it("deletes only the given user's credential", async () => {
      await credentials.save(credentialFor(userId));
      await credentials.save(credentialFor(otherUserId));

      await credentials.delete(userId);

      expect(await credentials.findByUserId(userId)).toBeNull();
      expect(await credentials.findByUserId(otherUserId)).not.toBeNull();
    });
  });

  describe("TwoFactorLoginChallengeRepository", () => {
    const challenge: TwoFactorLoginChallenge = {
      tokenHash: "hash-a",
      userId,
      expiresAt: "2027-01-10T01:05:00.000Z",
      consumedAt: null,
      createdAt: "2027-01-10T01:00:00.000Z",
    };

    it("stores a challenge by its token hash and returns null for an unknown hash", async () => {
      await challenges.create(challenge);

      expect(await challenges.findByTokenHash("hash-a")).toEqual(challenge);
      expect(await challenges.findByTokenHash("unknown")).toBeNull();
    });

    it("lets exactly one of many concurrent consumptions of an open challenge win", async () => {
      await challenges.create(challenge);

      const results = await Promise.all(
        Array.from({ length: 10 }, () =>
          challenges.markConsumed("hash-a", "2027-01-10T01:01:00.000Z"),
        ),
      );

      expect(results.filter(Boolean)).toHaveLength(1);
      expect((await challenges.findByTokenHash("hash-a"))?.consumedAt).toBe(
        "2027-01-10T01:01:00.000Z",
      );
    });

    it.each([
      { label: "an expired challenge", consumedAt: "2027-01-10T01:05:00.000Z" },
      {
        label: "an unknown challenge",
        tokenHash: "unknown",
        consumedAt: "2027-01-10T01:01:00.000Z",
      },
    ])(
      "does not consume $label",
      async ({ tokenHash = "hash-a", consumedAt }) => {
        await challenges.create(challenge);

        expect(await challenges.markConsumed(tokenHash, consumedAt)).toBe(
          false,
        );
        expect(
          (await challenges.findByTokenHash("hash-a"))?.consumedAt,
        ).toBeNull();
      },
    );
  });

  describe("TwoFactorRecoveryCodeRepository", () => {
    it("lets exactly one of many concurrent uses of a code win", async () => {
      await recoveryCodes.replaceAll(userId, ["code-hash-1", "code-hash-2"]);

      const results = await Promise.all(
        Array.from({ length: 10 }, () =>
          recoveryCodes.consume(
            userId,
            "code-hash-1",
            "2027-01-10T01:01:00.000Z",
          ),
        ),
      );

      expect(results.filter(Boolean)).toHaveLength(1);
    });

    it.each([
      { label: "an unknown code", codeHash: "missing" },
      { label: "a code of another user", codeHash: "code-hash-other" },
    ])("does not consume $label", async ({ codeHash }) => {
      await recoveryCodes.replaceAll(userId, ["code-hash-1"]);
      await recoveryCodes.replaceAll(otherUserId, ["code-hash-other"]);

      expect(
        await recoveryCodes.consume(
          userId,
          codeHash,
          "2027-01-10T01:01:00.000Z",
        ),
      ).toBe(false);
    });

    it("replaces every code of the user and deletes them on deleteAll", async () => {
      await recoveryCodes.replaceAll(userId, ["old-code"]);
      await recoveryCodes.replaceAll(userId, ["new-code"]);

      expect(
        await recoveryCodes.consume(
          userId,
          "old-code",
          "2027-01-10T01:01:00.000Z",
        ),
      ).toBe(false);
      expect(
        await recoveryCodes.consume(
          userId,
          "new-code",
          "2027-01-10T01:01:00.000Z",
        ),
      ).toBe(true);

      await recoveryCodes.deleteAll(userId);

      expect(
        await recoveryCodes.consume(
          userId,
          "new-code",
          "2027-01-10T01:02:00.000Z",
        ),
      ).toBe(false);
    });
  });
});
