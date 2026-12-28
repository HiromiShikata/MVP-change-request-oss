import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { D1ChangeRequestRepository } from "@/adapter/repository/d1/d1ChangeRequestRepository";
import {
  createTestHarness,
  insertTenant,
  type TestHarness,
} from "@/test/harness";

const tenantId = "tenant-a";

const punctuationQueries = [
  "#101",
  "Node.js",
  "a-b",
  "token:list",
  "foo(bar)",
  'say "hi"',
  "path_to_file",
  "100%",
  "*",
  "AND",
  "OR NOT",
];

describe("D1 change request section search", { timeout: 60000 }, () => {
  let harness: TestHarness;
  let repository: D1ChangeRequestRepository;

  beforeAll(async () => {
    harness = await createTestHarness();
    repository = new D1ChangeRequestRepository(harness.env.DB);
  }, 60000);

  beforeEach(async () => {
    await harness.reset();
    await insertTenant(harness.env.DB, tenantId);
  }, 60000);

  afterAll(async () => {
    await harness.close();
  });

  it("keeps blank and short queries on their current behavior", async () => {
    await harness.env.DB.prepare(
      "INSERT INTO documents(id,tenant_id,title,kind,source_url,sha256,ingest_status,ingest_error,file_name,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
    )
      .bind(
        "document-a",
        tenantId,
        "Specification",
        "specification",
        null,
        "hash-a",
        "succeeded",
        null,
        "spec.md",
        new Date().toISOString(),
      )
      .run();
    await harness.env.DB.prepare(
      "INSERT INTO document_sections(id,tenant_id,document_id,position,location,body) VALUES(?,?,?,?,?,?)",
    )
      .bind("section-a", tenantId, "document-a", 0, "1", "a ab")
      .run();

    await expect(
      repository.sectionSearch({ tenantId, customerSystemId: null }, ""),
    ).resolves.toEqual([
      expect.objectContaining({ id: "section-a", body: "a ab" }),
    ]);
    await expect(
      repository.sectionSearch({ tenantId, customerSystemId: null }, "a"),
    ).resolves.toEqual([
      expect.objectContaining({ id: "section-a", body: "a ab" }),
    ]);
    await expect(
      repository.sectionSearch({ tenantId, customerSystemId: null }, "ab"),
    ).resolves.toEqual([
      expect.objectContaining({ id: "section-a", body: "a ab" }),
    ]);
  });

  it("keeps matching several whitespace-separated words", async () => {
    await harness.env.DB.prepare(
      "INSERT INTO documents(id,tenant_id,title,kind,source_url,sha256,ingest_status,ingest_error,file_name,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
    )
      .bind(
        "document-a",
        tenantId,
        "Specification",
        "specification",
        null,
        "hash-a",
        "succeeded",
        null,
        "spec.md",
        new Date().toISOString(),
      )
      .run();
    await harness.env.DB.prepare(
      "INSERT INTO document_sections(id,tenant_id,document_id,position,location,body) VALUES(?,?,?,?,?,?)",
    )
      .bind(
        "section-a",
        tenantId,
        "document-a",
        0,
        "1",
        "alpha appears before beta",
      )
      .run();
    await harness.env.DB.prepare(
      "INSERT INTO document_section_search(section_id,tenant_id,body) VALUES(?,?,?)",
    )
      .bind("section-a", tenantId, "alpha appears before beta")
      .run();

    const results = await repository.sectionSearch(
      { tenantId, customerSystemId: null },
      "alpha beta",
    );

    expect(results).toEqual([
      expect.objectContaining({
        id: "section-a",
        body: "alpha appears before beta",
      }),
    ]);
  });

  it.each(punctuationQueries)(
    "returns a matching section without error for %s",
    async (query) => {
      await harness.env.DB.prepare(
        "INSERT INTO documents(id,tenant_id,title,kind,source_url,sha256,ingest_status,ingest_error,file_name,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
      )
        .bind(
          "document-a",
          tenantId,
          "Specification",
          "specification",
          null,
          `hash-${query}`,
          "succeeded",
          null,
          "spec.md",
          new Date().toISOString(),
        )
        .run();
      await harness.env.DB.prepare(
        "INSERT INTO document_sections(id,tenant_id,document_id,position,location,body) VALUES(?,?,?,?,?,?)",
      )
        .bind("section-a", tenantId, "document-a", 0, "1", query)
        .run();
      await harness.env.DB.prepare(
        "INSERT INTO document_section_search(section_id,tenant_id,body) VALUES(?,?,?)",
      )
        .bind("section-a", tenantId, query)
        .run();

      const results = await repository.sectionSearch(
        { tenantId, customerSystemId: null },
        query,
      );

      expect(results).toEqual([
        expect.objectContaining({ id: "section-a", body: query }),
      ]);
    },
  );
});
