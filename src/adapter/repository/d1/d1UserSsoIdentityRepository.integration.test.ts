import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { D1UserSsoIdentityRepository } from "@/adapter/repository/d1/d1UserSsoIdentityRepository";
import type { UserSsoIdentity } from "@/domain/entity/userSsoIdentity";
import { createTestHarness, type TestHarness } from "@/test/harness";

const identity: UserSsoIdentity = {
  tenantId: "tenant-a",
  userId: "user-a",
  issuer: "https://id.example.com",
  subject: "subject-a",
  linkedAt: "2026-12-31T01:00:00.000Z",
};

describe("D1 user SSO identity repository", { timeout: 60000 }, () => {
  let harness: TestHarness;
  let repository: D1UserSsoIdentityRepository;

  beforeAll(async () => {
    harness = await createTestHarness();
    repository = new D1UserSsoIdentityRepository(harness.env.DB);
  }, 60000);

  beforeEach(async () => {
    await harness.reset();
    await harness.env.DB.prepare(
      "INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)",
    )
      .bind("tenant-a", "Tenant A", "2026-12-31T00:00:00.000Z")
      .run();
    await harness.env.DB.prepare(
      "INSERT INTO users (id, tenant_id, email, name, created_at) VALUES (?, ?, ?, ?, ?)",
    )
      .bind(
        "user-a",
        "tenant-a",
        "user@example.com",
        "User A",
        "2026-12-31T00:00:00.000Z",
      )
      .run();
  }, 60000);

  afterAll(async () => {
    await harness.close();
  });

  it("creates and finds an identity by issuer and subject", async () => {
    await repository.create(identity);

    await expect(
      repository.findByIssuerAndSubject(identity.issuer, identity.subject),
    ).resolves.toEqual(identity);
  });

  it("does not match the same subject under a different issuer", async () => {
    await repository.create(identity);

    await expect(
      repository.findByIssuerAndSubject(
        "https://other.example.com",
        identity.subject,
      ),
    ).resolves.toBeNull();
  });

  it("finds an identity by user and issuer and rejects a different issuer", async () => {
    await repository.create(identity);

    await expect(
      repository.findByUserIdAndIssuer(identity.userId, identity.issuer),
    ).resolves.toEqual(identity);
    await expect(
      repository.findByUserIdAndIssuer(
        identity.userId,
        "https://other.example.com",
      ),
    ).resolves.toBeNull();
  });

  it("rejects a duplicate issuer and subject", async () => {
    await repository.create(identity);

    await expect(repository.create(identity)).rejects.toThrow();
  });

  it("rejects a duplicate user and issuer", async () => {
    await repository.create(identity);
    const duplicateUserIdentity = {
      ...identity,
      subject: "subject-b",
    };

    await expect(repository.create(duplicateUserIdentity)).rejects.toThrow();
  });
});
