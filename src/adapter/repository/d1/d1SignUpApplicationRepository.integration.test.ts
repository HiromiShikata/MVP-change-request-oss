import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { SignUpApplication } from "@/domain/entity/signUpApplication";
import type { SignUpApplicationCompletion } from "@/domain/usecase/adapter-interface/repository/signUpApplicationRepository";
import { createTestHarness, type TestHarness } from "@/test/harness";

import { D1SignUpApplicationRepository } from "./d1SignUpApplicationRepository";

const createdAt = "2026-01-01T00:00:00.000Z";
const tokenExpiresAt = "2026-01-02T00:00:00.000Z";

function makeApplication(
  overrides: Partial<SignUpApplication> = {},
): SignUpApplication {
  return {
    id: "application-a",
    organizationName: "Example Org",
    ownerName: "Owner Name",
    email: "visitor@example.com",
    passwordHash: "password-hash-a",
    consents: [
      {
        documentKind: "terms_of_service",
        documentVersion: "2026-01",
        consentedAt: createdAt,
      },
      {
        documentKind: "privacy_policy",
        documentVersion: "2026-01",
        consentedAt: createdAt,
      },
    ],
    status: "pending",
    tokenHash: "token-hash-a",
    tokenExpiresAt,
    createdAt,
    confirmedAt: null,
    ...overrides,
  };
}

function makeCompletion(
  application: SignUpApplication,
  tenantId: string,
): SignUpApplicationCompletion {
  const ownerUserId = `owner-${tenantId}`;
  return {
    applicationId: application.id,
    tenant: {
      tenantId,
      tenantName: application.organizationName,
      ownerRoleId: `role-${tenantId}`,
      ownerUserId,
      ownerName: application.ownerName,
      ownerEmail: application.email,
      createdAt: "2026-01-01T01:00:00.000Z",
    },
    ownerPasswordHash: application.passwordHash,
    consents: application.consents.map((consent) => ({
      id: `consent-${tenantId}-${consent.documentKind}`,
      userId: ownerUserId,
      documentKind: consent.documentKind,
      documentVersion: consent.documentVersion,
      consentedAt: consent.consentedAt,
    })),
    subscription: {
      tenantId,
      planCode: "small",
      status: "awaiting_first_payment",
      currentPeriodStartAt: null,
      currentPeriodEndAt: null,
      contractEndedAt: null,
      dataDeletedAt: null,
      notificationIdsAtLastOccurredAt: [],
      lastNotificationOccurredAt: null,
      version: 0,
    },
    confirmedAt: "2026-01-01T01:00:00.000Z",
  };
}

describe("D1 sign-up application repository", { timeout: 60000 }, () => {
  let harness: TestHarness;
  let repository: D1SignUpApplicationRepository;

  const count = async (table: string): Promise<number> => {
    const row = await harness.env.DB.prepare(
      `SELECT COUNT(*) AS count FROM ${table}`,
    ).first<{ count: number }>();
    return row?.count ?? 0;
  };

  beforeAll(async () => {
    harness = await createTestHarness();
    repository = new D1SignUpApplicationRepository(harness.env.DB);
  }, 60000);

  beforeEach(async () => {
    await harness.reset();
  }, 60000);

  afterAll(async () => {
    await harness.close();
  });

  it("saves a pending application with its consents and finds it by email and token hash", async () => {
    const application = makeApplication();

    await repository.savePending(application);

    await expect(
      repository.findPendingByEmail(application.email),
    ).resolves.toEqual(application);
    await expect(
      repository.findByTokenHash(application.tokenHash),
    ).resolves.toEqual(application);
  });

  it("invalidates an earlier pending application for the same email", async () => {
    const earlier = makeApplication({
      id: "application-earlier",
      tokenHash: "token-hash-earlier",
    });
    const later = makeApplication({
      id: "application-later",
      tokenHash: "token-hash-later",
      createdAt: "2026-01-01T00:10:00.000Z",
    });
    await repository.savePending(earlier);

    await repository.savePending(later);

    await expect(
      repository.findByTokenHash(earlier.tokenHash),
    ).resolves.toBeNull();
    await expect(repository.findPendingByEmail(later.email)).resolves.toEqual(
      later,
    );
  });

  it("keeps a pending application for another email", async () => {
    const mine = makeApplication();
    const other = makeApplication({
      id: "application-other",
      email: "other@example.com",
      tokenHash: "token-hash-other",
    });
    await repository.savePending(mine);

    await repository.savePending(other);

    await expect(repository.findByTokenHash(mine.tokenHash)).resolves.toEqual(
      mine,
    );
  });

  it("replaces the token of the pending application and invalidates the old token", async () => {
    const application = makeApplication();
    await repository.savePending(application);
    const newTokenExpiresAt = "2026-01-03T00:00:00.000Z";

    await repository.replaceToken(
      application.email,
      "token-hash-new",
      newTokenExpiresAt,
    );

    await expect(
      repository.findByTokenHash(application.tokenHash),
    ).resolves.toBeNull();
    await expect(repository.findByTokenHash("token-hash-new")).resolves.toEqual(
      {
        ...application,
        tokenHash: "token-hash-new",
        tokenExpiresAt: newTokenExpiresAt,
      },
    );
  });

  it("replaces no token and writes no application when no pending application exists", async () => {
    await repository.replaceToken(
      "nobody@example.com",
      "token-hash-unused",
      tokenExpiresAt,
    );

    await expect(
      repository.findPendingByEmail("nobody@example.com"),
    ).resolves.toBeNull();
    await expect(
      repository.findByTokenHash("token-hash-unused"),
    ).resolves.toBeNull();
    await expect(count("sign_up_applications")).resolves.toBe(0);
  });

  it("completes the application and writes the tenant, Owner, role, consents and subscription", async () => {
    const application = makeApplication();
    await repository.savePending(application);

    await expect(
      repository.complete(makeCompletion(application, "tenant-a")),
    ).resolves.toBe("completed");

    await expect(
      harness.env.DB.prepare(
        "SELECT name, status FROM tenants WHERE id = 'tenant-a'",
      ).first(),
    ).resolves.toEqual({ name: "Example Org", status: "active" });
    await expect(
      harness.env.DB.prepare(
        "SELECT name, fixed FROM roles WHERE id = 'role-tenant-a'",
      ).first(),
    ).resolves.toEqual({ name: "Owner", fixed: 1 });
    await expect(
      harness.env.DB.prepare(
        "SELECT email, name, password_hash, status, is_super_admin FROM users WHERE id = 'owner-tenant-a'",
      ).first(),
    ).resolves.toEqual({
      email: "visitor@example.com",
      name: "Owner Name",
      password_hash: "password-hash-a",
      status: "active",
      is_super_admin: 0,
    });
    await expect(
      harness.env.DB.prepare(
        "SELECT role_id FROM user_roles WHERE user_id = 'owner-tenant-a'",
      ).all(),
    ).resolves.toMatchObject({ results: [{ role_id: "role-tenant-a" }] });
    await expect(
      harness.env.DB.prepare(
        "SELECT document_kind, document_version, consented_at FROM user_consents WHERE user_id = 'owner-tenant-a' ORDER BY document_kind",
      ).all(),
    ).resolves.toMatchObject({
      results: [
        {
          document_kind: "privacy_policy",
          document_version: "2026-01",
          consented_at: createdAt,
        },
        {
          document_kind: "terms_of_service",
          document_version: "2026-01",
          consented_at: createdAt,
        },
      ],
    });
    await expect(
      harness.env.DB.prepare(
        "SELECT plan_code, status, version FROM subscriptions WHERE tenant_id = 'tenant-a'",
      ).first(),
    ).resolves.toEqual({
      plan_code: "small",
      status: "awaiting_first_payment",
      version: 0,
    });
    await expect(
      repository.findByTokenHash(application.tokenHash),
    ).resolves.toMatchObject({
      status: "confirmed",
      confirmedAt: "2026-01-01T01:00:00.000Z",
    });
  });

  it("returns already_confirmed and writes nothing when the application is completed again", async () => {
    const application = makeApplication();
    await repository.savePending(application);
    await repository.complete(makeCompletion(application, "tenant-a"));

    await expect(
      repository.complete(makeCompletion(application, "tenant-b")),
    ).resolves.toBe("already_confirmed");

    await expect(count("tenants")).resolves.toBe(1);
    await expect(count("roles")).resolves.toBe(1);
    await expect(count("users")).resolves.toBe(1);
    await expect(count("user_roles")).resolves.toBe(1);
    await expect(count("user_consents")).resolves.toBe(2);
    await expect(count("subscriptions")).resolves.toBe(1);
  });

  it("creates one tenant when two confirmations of the same application run concurrently", async () => {
    const application = makeApplication();
    await repository.savePending(application);

    const results = await Promise.all([
      repository.complete(makeCompletion(application, "tenant-a")),
      repository.complete(makeCompletion(application, "tenant-b")),
    ]);

    expect([...results].sort()).toEqual(["already_confirmed", "completed"]);
    await expect(count("tenants")).resolves.toBe(1);
    await expect(count("subscriptions")).resolves.toBe(1);
    await expect(count("user_consents")).resolves.toBe(2);
  });
});
