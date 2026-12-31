import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { D1SsoConfigurationRepository } from "@/adapter/repository/d1/d1SsoConfigurationRepository";
import type { SsoConfiguration } from "@/domain/entity/ssoConfiguration";
import { createTestHarness, type TestHarness } from "@/test/harness";

const tenantA = "tenant-a";
const tenantB = "tenant-b";

const configurations: SsoConfiguration[] = [
  {
    tenantId: tenantA,
    issuer: "https://id.example.com",
    clientId: "client-a",
    sealedClientSecret: { ciphertext: "ciphertext-a" },
    allowedEmailDomains: ["example.com", "example.jp"],
    enabled: true,
    updatedAt: "2026-12-31T01:00:00.000Z",
  },
  {
    tenantId: tenantA,
    issuer: "https://login.example.net",
    clientId: "client-b",
    sealedClientSecret: { ciphertext: "ciphertext-b" },
    allowedEmailDomains: ["example.net"],
    enabled: false,
    updatedAt: "2026-12-31T02:00:00.000Z",
  },
];

describe("D1 SSO configuration repository", { timeout: 60000 }, () => {
  let harness: TestHarness;
  let repository: D1SsoConfigurationRepository;

  beforeAll(async () => {
    harness = await createTestHarness();
    repository = new D1SsoConfigurationRepository(harness.env.DB);
  }, 60000);

  beforeEach(async () => {
    await harness.reset();
    await harness.env.DB.prepare(
      "INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?), (?, ?, ?)",
    )
      .bind(
        tenantA,
        "Tenant A",
        "2026-12-31T00:00:00.000Z",
        tenantB,
        "Tenant B",
        "2026-12-31T00:00:00.000Z",
      )
      .run();
  }, 60000);

  afterAll(async () => {
    await harness.close();
  });

  it("round-trips each configuration combination", async () => {
    for (const configuration of configurations) {
      await repository.save(configuration);
      await expect(
        repository.findByTenantId(configuration.tenantId),
      ).resolves.toEqual(configuration);
    }
  });

  it("returns null for an unknown tenant", async () => {
    await expect(
      repository.findByTenantId("unknown-tenant"),
    ).resolves.toBeNull();
  });

  it("updates the configuration instead of creating a second row", async () => {
    await repository.save(configurations[0]);
    await repository.save(configurations[1]);

    await expect(repository.findByTenantId(tenantA)).resolves.toEqual(
      configurations[1],
    );
    const rows = await harness.env.DB.prepare(
      "SELECT COUNT(*) AS count FROM sso_configurations WHERE tenant_id = ?",
    )
      .bind(tenantA)
      .all<{ count: number }>();
    expect(rows.results[0]?.count).toBe(1);
  });

  it("does not return a configuration for a different tenant", async () => {
    await repository.save(configurations[0]);

    await expect(repository.findByTenantId(tenantB)).resolves.toBeNull();
  });
});
