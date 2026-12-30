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

  it("accepts the previous Worker's positional citation insert", async () => {
    const db = harness.env.DB;
    await db
      .prepare("INSERT INTO change_requests VALUES(?,?,?,?,?,?,?,?,?)")
      .bind(
        "request-a",
        tenantId,
        null,
        null,
        "Title",
        "Body",
        "2026-12-26",
        "received",
        "2026-12-26T00:00:00.000Z",
      )
      .run();
    await db
      .prepare("INSERT INTO change_request_items VALUES(?,?,?,?,?,?,?,?)")
      .bind(
        "item-a",
        tenantId,
        "request-a",
        0,
        "requirement",
        "Content",
        "unreviewed",
        null,
      )
      .run();
    await db
      .prepare("INSERT INTO documents VALUES(?,?,?,?,?,?,?,?,?,?)")
      .bind(
        "document-a",
        tenantId,
        "Document",
        "specification",
        null,
        "hash",
        "succeeded",
        null,
        "document.md",
        "2026-12-26T00:00:00.000Z",
      )
      .run();
    await db
      .prepare("INSERT INTO document_sections VALUES(?,?,?,?,?,?)")
      .bind("section-a", tenantId, "document-a", 0, "1", "Body")
      .run();
    await expect(
      db
        .prepare(
          "INSERT INTO change_request_item_document_sections VALUES(?,?,?)",
        )
        .bind("citation-a", "item-a", "section-a")
        .run(),
    ).resolves.toMatchObject({ success: true });
    const result = await repository.changeRequestGet(
      tenantId,
      "actor-a",
      "request-a",
    );
    expect(result?.items[0].sections[0].quote).toBe("");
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
  it("persists citation quotes and returns them with item sections", async () => {
    const quote = "A complete supporting sentence.";
    await harness.env.DB.prepare(
      "INSERT INTO documents(id,tenant_id,title,kind,source_url,sha256,ingest_status,ingest_error,file_name,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
    )
      .bind(
        "document-a",
        tenantId,
        "Specification",
        "specification",
        null,
        "hash",
        "succeeded",
        null,
        "spec.md",
        "2026-01-01",
      )
      .run();
    await harness.env.DB.prepare(
      "INSERT INTO document_sections(id,tenant_id,document_id,position,location,body) VALUES(?,?,?,?,?,?)",
    )
      .bind("section-a", tenantId, "document-a", 0, "1", quote)
      .run();
    await harness.env.DB.prepare(
      "INSERT INTO change_requests(id,tenant_id,customer_system_id,assigned_user_id,title,body,received_on,status,created_at) VALUES(?,?,?,?,?,?,?,?,?)",
    )
      .bind(
        "request-a",
        tenantId,
        null,
        null,
        "Title",
        "Body",
        "2026-01-01",
        "drafting",
        "2026-01-01",
      )
      .run();
    await repository.changeRequestReplaceItems(tenantId, "request-a", [
      {
        category: "requirement",
        content: "Requirement",
        sectionIds: ["section-a"],
        quotes: { "section-a": quote },
        effortDays: null,
      },
    ]);
    const request = await repository.changeRequestGet(
      tenantId,
      "actor-a",
      "request-a",
    );
    expect(request?.items).toEqual([
      expect.objectContaining({
        sections: [expect.objectContaining({ id: "section-a", quote })],
      }),
    ]);
  });
});
