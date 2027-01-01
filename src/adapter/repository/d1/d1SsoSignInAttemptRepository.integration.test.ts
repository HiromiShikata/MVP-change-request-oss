import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { D1SsoSignInAttemptRepository } from "@/adapter/repository/d1/d1SsoSignInAttemptRepository";
import type { SsoSignInAttempt } from "@/domain/entity/ssoSignInAttempt";
import { createTestHarness, type TestHarness } from "@/test/harness";

const attempt: SsoSignInAttempt = {
  stateHash: "state-hash-a",
  tenantId: "tenant-a",
  nonce: "nonce-a",
  codeVerifier: "code-verifier-a",
  expiresAt: "2026-12-31T01:10:00.000Z",
  consumedAt: null,
  createdAt: "2026-12-31T01:00:00.000Z",
};

const consumedAt = "2026-12-31T01:05:00.000Z";

describe("D1 SSO sign-in attempt repository", { timeout: 60000 }, () => {
  let harness: TestHarness;
  let repository: D1SsoSignInAttemptRepository;

  beforeAll(async () => {
    harness = await createTestHarness();
    repository = new D1SsoSignInAttemptRepository(harness.env.DB);
  }, 60000);

  beforeEach(async () => {
    await harness.reset();
    await harness.env.DB.prepare(
      "INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)",
    )
      .bind("tenant-a", "Tenant A", "2026-12-31T00:00:00.000Z")
      .run();
  }, 60000);

  afterAll(async () => {
    await harness.close();
  });

  it("creates and finds an unconsumed attempt", async () => {
    await repository.create(attempt);

    await expect(
      repository.findByStateHash(attempt.stateHash),
    ).resolves.toEqual(attempt);
  });

  it("returns null for an unknown state hash", async () => {
    await expect(
      repository.findByStateHash("unknown-state-hash"),
    ).resolves.toBeNull();
  });

  it("rejects a duplicate state hash", async () => {
    await repository.create(attempt);

    await expect(repository.create(attempt)).rejects.toThrow();
  });

  it("consumes an attempt once and preserves the first consumed time", async () => {
    await repository.create(attempt);

    await expect(
      repository.markConsumed(attempt.stateHash, consumedAt),
    ).resolves.toBe(true);
    await expect(
      repository.findByStateHash(attempt.stateHash),
    ).resolves.toEqual({
      ...attempt,
      consumedAt,
    });
    await expect(
      repository.markConsumed(attempt.stateHash, "2026-12-31T01:06:00.000Z"),
    ).resolves.toBe(false);
    await expect(
      repository.findByStateHash(attempt.stateHash),
    ).resolves.toEqual({
      ...attempt,
      consumedAt,
    });
  });

  it("returns false when consuming an unknown state hash", async () => {
    await expect(
      repository.markConsumed("unknown-state-hash", consumedAt),
    ).resolves.toBe(false);
  });

  it("consumes a state hash atomically under concurrent calls", async () => {
    await repository.create(attempt);

    const results = await Promise.all([
      repository.markConsumed(attempt.stateHash, consumedAt),
      repository.markConsumed(attempt.stateHash, "2026-12-31T01:06:00.000Z"),
    ]);

    expect(results.filter((result) => result)).toHaveLength(1);
    await expect(
      repository.findByStateHash(attempt.stateHash),
    ).resolves.toEqual(
      expect.objectContaining({
        stateHash: attempt.stateHash,
        consumedAt: expect.any(String),
      }),
    );
  });
});
