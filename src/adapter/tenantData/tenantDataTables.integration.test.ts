import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestHarness, type TestHarness } from "@/test/harness";
import {
  TENANT_DATA_GLOBAL_TABLES,
  TENANT_DATA_TABLES,
} from "./tenantDataTables";

type SchemaTable = { name: string; sql: string | null };

async function schemaTables(database: D1Database): Promise<SchemaTable[]> {
  const result = await database
    .prepare(
      "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'd1_%' ORDER BY name",
    )
    .all<SchemaTable>();
  const virtualNames = result.results
    .filter((table) => table.sql?.startsWith("CREATE VIRTUAL TABLE") === true)
    .map((table) => table.name);
  return result.results.filter(
    (table) =>
      !virtualNames.some(
        (virtual) =>
          table.name !== virtual && table.name.startsWith(`${virtual}_`),
      ),
  );
}

async function foreignKeys(
  database: D1Database,
  tables: SchemaTable[],
): Promise<{ child: string; parent: string }[]> {
  const edges: { child: string; parent: string }[] = [];
  for (const table of tables) {
    const result = await database
      .prepare(`SELECT "table" AS parent FROM pragma_foreign_key_list(?)`)
      .bind(table.name)
      .all<{ parent: string }>();
    for (const row of result.results) {
      edges.push({ child: table.name, parent: row.parent });
    }
  }
  return edges;
}

async function columnNamesOf(
  database: D1Database,
  table: string,
): Promise<string[]> {
  const result = await database
    .prepare(`SELECT name FROM pragma_table_info(?)`)
    .bind(table)
    .all<{ name: string }>();
  return result.results.map((column) => column.name);
}

function unclassifiedTables(names: string[]): string[] {
  const classified = new Set<string>([
    ...TENANT_DATA_TABLES.map((table) => table.table),
    ...TENANT_DATA_GLOBAL_TABLES,
  ]);
  return names.filter((name) => !classified.has(name)).sort();
}

function tenantOwnedTables(
  tables: SchemaTable[],
  edges: { child: string; parent: string }[],
  tenantColumns: Map<string, string[]>,
): string[] {
  const owned = new Set<string>(
    tables
      .map((table) => table.name)
      .filter(
        (name) => tenantColumns.get(name)?.includes("tenant_id") === true,
      ),
  );
  owned.add("tenants");
  let changed = true;
  while (changed) {
    changed = false;
    for (const edge of edges) {
      if (owned.has(edge.parent) && !owned.has(edge.child)) {
        owned.add(edge.child);
        changed = true;
      }
    }
  }
  return [...owned].sort();
}

describe("tenant data table classification", { timeout: 60000 }, () => {
  let harness: TestHarness;

  beforeAll(async () => {
    harness = await createTestHarness();
  }, 60000);

  afterAll(async () => harness.close());

  it("classifies every table of the migrated schema", async () => {
    const tables = await schemaTables(harness.env.DB);
    expect(unclassifiedTables(tables.map((table) => table.name))).toEqual([]);
  });

  it("classifies every table that a tenant reaches through a column or a foreign key", async () => {
    const tables = await schemaTables(harness.env.DB);
    const edges = await foreignKeys(harness.env.DB, tables);
    const tenantColumns = new Map<string, string[]>();
    for (const table of tables) {
      tenantColumns.set(
        table.name,
        await columnNamesOf(harness.env.DB, table.name),
      );
    }
    const owned = tenantOwnedTables(tables, edges, tenantColumns);
    const classified = new Set(TENANT_DATA_TABLES.map((table) => table.table));
    expect(owned.filter((name) => !classified.has(name))).toEqual([]);
    expect(
      owned.filter((name) => TENANT_DATA_GLOBAL_TABLES.includes(name)),
    ).toEqual([]);
  });

  it("orders every deletion so that a referencing table is deleted before the table it references", async () => {
    const tables = await schemaTables(harness.env.DB);
    const edges = await foreignKeys(harness.env.DB, tables);
    const order = new Map(
      TENANT_DATA_TABLES.map((table, index) => [table.table, index]),
    );
    const deleted = new Set(
      TENANT_DATA_TABLES.filter((table) => table.deletion === "delete").map(
        (table) => table.table,
      ),
    );
    const violations = edges.filter(
      (edge) =>
        deleted.has(edge.child) &&
        deleted.has(edge.parent) &&
        (order.get(edge.child) ?? -1) > (order.get(edge.parent) ?? -1),
    );
    expect(violations).toEqual([]);
  });

  it("reports a table added later without a classification", async () => {
    const probe = "tenant_data_probe_unclassified";
    await harness.env.DB.prepare(
      `CREATE TABLE ${probe} (id TEXT PRIMARY KEY, tenant_id TEXT REFERENCES tenants(id))`,
    ).run();
    try {
      const tables = await schemaTables(harness.env.DB);
      expect(unclassifiedTables(tables.map((table) => table.name))).toEqual([
        probe,
      ]);
    } finally {
      await harness.env.DB.prepare(`DROP TABLE ${probe}`).run();
    }
  });
});
