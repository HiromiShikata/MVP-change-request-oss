import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { documentFileKey } from "@/domain/entity/documentFileKey";
import {
  createTestHarness,
  insertTenant,
  insertUser,
  type TestHarness,
} from "@/test/harness";
import {
  seedTenantData,
  tenantDataSecretValues,
  textBytes,
} from "@/test/tenantDataFixture";
import { readStoredZip, responseBytes } from "@/test/zipReader";
import { D1R2TenantDataExporter } from "./d1R2TenantDataExporter";
import { TENANT_DATA_TABLES } from "./tenantDataTables";

const alphaTenantId = "tenant-alpha";
const betaTenantId = "tenant-beta";

async function countRows(
  database: D1Database,
  table: string,
  scopeSql: string,
  tenantId: string,
): Promise<number> {
  const result = await database
    .prepare(`SELECT COUNT(*) AS count FROM "${table}" WHERE (${scopeSql})`)
    .bind(tenantId)
    .first<{ count: number }>();
  return Number(result?.count ?? 0);
}

describe("D1R2TenantDataExporter", { timeout: 60000 }, () => {
  let harness: TestHarness;

  beforeAll(async () => {
    harness = await createTestHarness();
  }, 60000);

  beforeEach(async () => {
    await harness.reset();
    await seedTenantData(
      harness.env.DB,
      harness.env.FILES,
      alphaTenantId,
      "alpha",
    );
    await seedTenantData(
      harness.env.DB,
      harness.env.FILES,
      betaTenantId,
      "beta",
    );
  }, 60000);

  afterAll(async () => harness.close());

  async function exportOf(tenantId: string) {
    const file = await new D1R2TenantDataExporter(
      harness.env.DB,
      harness.env.FILES,
    ).exportAllTenantData(tenantId);
    const bytes = await responseBytes(file.body);
    return { file, bytes, entries: readStoredZip(bytes) };
  }

  it("names the archive as a ZIP file", async () => {
    const { file } = await exportOf(alphaTenantId);
    expect({ fileName: file.fileName, mediaType: file.mediaType }).toEqual({
      fileName: "tenant-data.zip",
      mediaType: "application/zip",
    });
  });

  it("holds one table file per exported table with every row of the tenant", async () => {
    const { entries } = await exportOf(alphaTenantId);
    const tableEntries = entries.filter((entry) =>
      entry.name.startsWith("tables/"),
    );
    const exported = TENANT_DATA_TABLES.filter(
      (table) => table.export.kind === "exported",
    );
    expect(tableEntries.map((entry) => entry.name).sort()).toEqual(
      exported.map((table) => `tables/${table.table}.jsonl`).sort(),
    );
    for (const table of exported) {
      const entry = tableEntries.find(
        (candidate) => candidate.name === `tables/${table.table}.jsonl`,
      );
      const lines = new TextDecoder()
        .decode(entry?.data ?? new Uint8Array())
        .split("\n")
        .filter((line) => line.length > 0);
      const expected = await countRows(
        harness.env.DB,
        table.table,
        table.tenantScopeSql,
        alphaTenantId,
      );
      expect({ table: table.table, rows: lines.length }).toEqual({
        table: table.table,
        rows: expected,
      });
    }
  });

  it("includes the tenant files and no file of another tenant", async () => {
    const { entries } = await exportOf(alphaTenantId);
    const fileEntries = entries.filter((entry) =>
      entry.name.startsWith("files/"),
    );
    expect(fileEntries.map((entry) => entry.name)).toEqual(["files/alpha-doc"]);
    expect(fileEntries[0]?.data).toEqual(textBytes("FILE-alpha"));
  });

  it("holds no password hash, token hash, sealed secret or recovery code hash", async () => {
    const { bytes, entries } = await exportOf(alphaTenantId);
    const text = new TextDecoder().decode(bytes);
    for (const secret of tenantDataSecretValues("alpha")) {
      expect({ secret, found: text.includes(secret) }).toEqual({
        secret,
        found: false,
      });
    }
    const users = entries.find((entry) => entry.name === "tables/users.jsonl");
    const firstUser = JSON.parse(
      new TextDecoder().decode(users?.data ?? new Uint8Array()).split("\n")[0],
    ) as Record<string, unknown>;
    expect(firstUser).not.toHaveProperty("password_hash");
  });

  it("holds no row or file of another tenant", async () => {
    const { bytes } = await exportOf(alphaTenantId);
    const text = new TextDecoder().decode(bytes);
    for (const marker of [
      "Tenant beta",
      "owner-beta@",
      "FILE-beta",
      "beta-doc",
    ]) {
      expect({ marker, found: text.includes(marker) }).toEqual({
        marker,
        found: false,
      });
    }
  });

  it("exports rows beyond one page without losing or repeating any", {
    timeout: 60000,
  }, async () => {
    const existingRows = await countRows(
      harness.env.DB,
      "audit_logs",
      "tenant_id = ?",
      alphaTenantId,
    );
    const extra = Array.from(
      { length: Math.max(0, 501 - existingRows) },
      (_value, index) => index,
    );
    await harness.env.DB.batch(
      extra.map((index) =>
        harness.env.DB.prepare(
          "INSERT INTO audit_logs (id, tenant_id, actor_user_id, operation, object_type, object_id, outcome, occurred_at) VALUES (?, ?, ?, 'user.update', 'User', NULL, 'succeeded', ?)",
        ).bind(
          `alpha-bulk-${index}`,
          alphaTenantId,
          "alpha-owner",
          "2027-01-03T00:00:00.000Z",
        ),
      ),
    );
    const { entries } = await exportOf(alphaTenantId);
    const lines = new TextDecoder()
      .decode(
        entries.find((entry) => entry.name === "tables/audit_logs.jsonl")
          ?.data ?? new Uint8Array(),
      )
      .split("\n")
      .filter((line) => line.length > 0)
      .map((line) => (JSON.parse(line) as { id: string }).id);
    expect(lines.length).toBe(
      await countRows(
        harness.env.DB,
        "audit_logs",
        "tenant_id = ?",
        alphaTenantId,
      ),
    );
    expect(new Set(lines).size).toBe(lines.length);
    expect(lines.length).toBeGreaterThan(500);
  });

  it("reports a tenant file that disappears between the listing and the read", async () => {
    const files = harness.env.FILES;
    const vanishing = {
      list: (options: R2ListOptions) => files.list(options),
      get: async () => null,
    } as unknown as R2Bucket;
    const file = await new D1R2TenantDataExporter(
      harness.env.DB,
      vanishing,
    ).exportAllTenantData(alphaTenantId);
    await expect(responseBytes(file.body)).rejects.toThrow(
      `tenant file was removed during export: ${documentFileKey(alphaTenantId, "alpha-doc")}`,
    );
  });

  it("exports an empty tenant that has no rows beyond its tenant row", async () => {
    await insertTenant(harness.env.DB, "tenant-empty", "Tenant empty");
    await insertUser(harness.env.DB, {
      id: "empty-owner",
      tenantId: "tenant-empty",
      email: "owner-empty@example.test",
      name: "Owner empty",
    });
    const { entries } = await exportOf("tenant-empty");
    expect(entries.filter((entry) => entry.name.startsWith("files/"))).toEqual(
      [],
    );
    const tenants = entries.find(
      (entry) => entry.name === "tables/tenants.jsonl",
    );
    expect(
      new TextDecoder().decode(tenants?.data ?? new Uint8Array()),
    ).toContain("Tenant empty");
  });
});
