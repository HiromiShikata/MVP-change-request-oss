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

  it("finds a section for a long Japanese query without spaces", async () => {
    const query = "長い日本語の検索語を正しく処理するための資料";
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
      .bind("section-a", tenantId, "document-a", 0, "1", query)
      .run();
    await harness.env.DB.prepare(
      "INSERT INTO document_section_search(section_id,tenant_id,body) VALUES(?,?,?)",
    )
      .bind("section-a", tenantId, query)
      .run();

    await expect(
      repository.sectionSearch({ tenantId, customerSystemId: null }, query),
    ).resolves.toEqual([
      expect.objectContaining({ id: "section-a", body: query }),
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

  it("finds a section matching a word at the end of a 60-word query", async () => {
    const db = harness.env.DB;
    await db
      .prepare(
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
        "2026-01-01",
      )
      .run();
    const words = Array.from(
      { length: 60 },
      (_, index) => `word${String(index).padStart(2, "0")}`,
    );
    const body = "word59";
    await db
      .prepare(
        "INSERT INTO document_sections(id,tenant_id,document_id,position,location,body) VALUES(?,?,?,?,?,?)",
      )
      .bind("section-a", tenantId, "document-a", 0, "1", body)
      .run();
    await db
      .prepare(
        "INSERT INTO document_section_search(section_id,tenant_id,body) VALUES(?,?,?)",
      )
      .bind("section-a", tenantId, body)
      .run();

    const results = await repository.sectionSearch(
      { tenantId, customerSystemId: null },
      words.join(" "),
    );

    expect(results).toEqual([
      expect.objectContaining({ id: "section-a", body }),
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
  it("ranks the short section matching distinctive terms before generic long sections", async () => {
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
    const genericBody = Array.from(
      { length: 9 },
      (_, index) =>
        `generic section ${index} discusses worker spawn in general terms`,
    );
    for (const [position, body] of genericBody.entries()) {
      await harness.env.DB.prepare(
        "INSERT INTO document_sections(id,tenant_id,document_id,position,location,body) VALUES(?,?,?,?,?,?)",
      )
        .bind(
          `generic-section-${position}`,
          tenantId,
          "document-a",
          position,
          String(position + 1),
          body,
        )
        .run();
      await harness.env.DB.prepare(
        "INSERT INTO document_section_search(section_id,tenant_id,body) VALUES(?,?,?)",
      )
        .bind(`generic-section-${position}`, tenantId, body)
        .run();
    }
    await harness.env.DB.prepare(
      "INSERT INTO document_sections(id,tenant_id,document_id,position,location,body) VALUES(?,?,?,?,?,?)",
    )
      .bind(
        "relevant-section",
        tenantId,
        "document-a",
        9,
        "10",
        "The -p --print flag classifies worker spawns.",
      )
      .run();
    await harness.env.DB.prepare(
      "INSERT INTO document_section_search(section_id,tenant_id,body) VALUES(?,?,?)",
    )
      .bind(
        "relevant-section",
        tenantId,
        "The -p --print flag classifies worker spawns.",
      )
      .run();

    const results = await repository.sectionSearch(
      { tenantId, customerSystemId: null },
      "worker spawn -p --print classification",
    );

    expect(results[0]?.id).toBe("relevant-section");
    expect(results.some((section) => section.id === "relevant-section")).toBe(
      true,
    );
  });

  it("ranks a section matching more distinct query terms above a longer section", async () => {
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
    const longBody = `${"alpha ".repeat(200)}generic section text`;
    await harness.env.DB.prepare(
      "INSERT INTO document_sections(id,tenant_id,document_id,position,location,body) VALUES(?,?,?,?,?,?)",
    )
      .bind("long-section", tenantId, "document-a", 0, "1", longBody)
      .run();
    await harness.env.DB.prepare(
      "INSERT INTO document_section_search(section_id,tenant_id,body) VALUES(?,?,?)",
    )
      .bind("long-section", tenantId, longBody)
      .run();
    await harness.env.DB.prepare(
      "INSERT INTO document_sections(id,tenant_id,document_id,position,location,body) VALUES(?,?,?,?,?,?)",
    )
      .bind("short-section", tenantId, "document-a", 1, "2", "alpha beta")
      .run();
    await harness.env.DB.prepare(
      "INSERT INTO document_section_search(section_id,tenant_id,body) VALUES(?,?,?)",
    )
      .bind("short-section", tenantId, "alpha beta")
      .run();

    const results = await repository.sectionSearch(
      { tenantId, customerSystemId: null },
      "alpha beta",
    );

    expect(results[0]?.id).toBe("short-section");
  });

  it("ranks the section holding the rare query term above long sections that match only common terms", async () => {
    await harness.env.DB.prepare(
      "INSERT INTO documents(id,tenant_id,title,kind,source_url,sha256,ingest_status,ingest_error,file_name,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
    )
      .bind(
        "document-a",
        tenantId,
        "README",
        "specification",
        null,
        "hash-a",
        "succeeded",
        null,
        "README.md",
        new Date().toISOString(),
      )
      .run();
    const genericBodies = Array.from(
      { length: 3 },
      (_, index) =>
        `${"message operations request section text ".repeat(40)}generic ${index}`,
    );
    for (const [index, body] of genericBodies.entries()) {
      const sectionId = `generic-section-${index}`;
      await harness.env.DB.prepare(
        "INSERT INTO document_sections(id,tenant_id,document_id,position,location,body) VALUES(?,?,?,?,?,?)",
      )
        .bind(sectionId, tenantId, "document-a", index, `g${index}`, body)
        .run();
      await harness.env.DB.prepare(
        "INSERT INTO document_section_search(section_id,tenant_id,body) VALUES(?,?,?)",
      )
        .bind(sectionId, tenantId, body)
        .run();
    }
    const rareBody = "changelog exporter reference";
    await harness.env.DB.prepare(
      "INSERT INTO document_sections(id,tenant_id,document_id,position,location,body) VALUES(?,?,?,?,?,?)",
    )
      .bind("rare-section", tenantId, "document-a", 3, "rare", rareBody)
      .run();
    await harness.env.DB.prepare(
      "INSERT INTO document_section_search(section_id,tenant_id,body) VALUES(?,?,?)",
    )
      .bind("rare-section", tenantId, rareBody)
      .run();

    const results = await repository.sectionSearch(
      { tenantId, customerSystemId: null },
      "changelog message operations request",
    );

    expect(results[0]?.id).toBe("rare-section");
  });

  it("ranks the short section about a single query term above a long section that mentions it once", async () => {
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
    const longBody = `${"background details about the product and its setup. ".repeat(40)}inventory is mentioned once here.`;
    const shortBody = "inventory control";
    for (const [id, position, location, body] of [
      ["long-mention", 0, "1", longBody],
      ["short-subject", 1, "2", shortBody],
    ] as const) {
      await harness.env.DB.prepare(
        "INSERT INTO document_sections(id,tenant_id,document_id,position,location,body) VALUES(?,?,?,?,?,?)",
      )
        .bind(id, tenantId, "document-a", position, location, body)
        .run();
      await harness.env.DB.prepare(
        "INSERT INTO document_section_search(section_id,tenant_id,body) VALUES(?,?,?)",
      )
        .bind(id, tenantId, body)
        .run();
    }

    const results = await repository.sectionSearch(
      { tenantId, customerSystemId: null },
      "inventory",
    );

    expect(results.map((section) => section.id)).toEqual([
      "short-subject",
      "long-mention",
    ]);
  });

  it("includes a short section when a long section has more matching chunks than the result limit", async () => {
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
    const longChunkBodies = Array.from(
      { length: 10 },
      (_, index) =>
        `${"alpha beta ".repeat(100)}chunk ${index} ${"filler ".repeat(120)}`,
    );
    for (const [index, body] of longChunkBodies.entries()) {
      await harness.env.DB.prepare(
        "INSERT INTO document_sections(id,tenant_id,document_id,position,location,body) VALUES(?,?,?,?,?,?)",
      )
        .bind(`long-section-${index}`, tenantId, "document-a", index, "1", body)
        .run();
      await harness.env.DB.prepare(
        "INSERT INTO document_section_search(section_id,tenant_id,body) VALUES(?,?,?)",
      )
        .bind(`long-section-${index}`, tenantId, body)
        .run();
    }
    await harness.env.DB.prepare(
      "INSERT INTO document_sections(id,tenant_id,document_id,position,location,body) VALUES(?,?,?,?,?,?)",
    )
      .bind("short-section", tenantId, "document-a", 1, "2", "alpha beta")
      .run();
    await harness.env.DB.prepare(
      "INSERT INTO document_section_search(section_id,tenant_id,body) VALUES(?,?,?)",
    )
      .bind("short-section", tenantId, "alpha beta")
      .run();

    const results = await repository.sectionSearch(
      { tenantId, customerSystemId: null },
      "alpha beta",
    );
    const resultCountsByLocation = results.reduce<Record<string, number>>(
      (counts, result) => {
        counts[result.location] = (counts[result.location] ?? 0) + 1;
        return counts;
      },
      {},
    );

    expect(results.some((section) => section.id === "short-section")).toBe(
      true,
    );
    expect(
      Object.values(resultCountsByLocation).every((count) => count <= 2),
    ).toBe(true);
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
  it("finds a rare-term section beyond the common-term search cap", async () => {
    const db = harness.env.DB;
    await db
      .prepare(
        "INSERT INTO documents(id,tenant_id,title,kind,source_url,sha256,ingest_status,ingest_error,file_name,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
      )
      .bind(
        "document-cap",
        tenantId,
        "Specification",
        "specification",
        null,
        "hash-cap",
        "succeeded",
        null,
        "spec.md",
        "2026-01-01",
      )
      .run();
    const statements = [];
    statements.push(
      db
        .prepare(
          "WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < 1099) INSERT INTO document_sections(id,tenant_id,document_id,position,location,body) SELECT 'common-' || i, ?, 'document-cap', i, 'common-' || i, 'commonword' FROM n",
        )
        .bind(tenantId),
    );
    statements.push(
      db
        .prepare(
          "WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < 1099) INSERT INTO document_section_search(section_id,tenant_id,body) SELECT 'common-' || i, ?, 'commonword' FROM n",
        )
        .bind(tenantId),
    );
    statements.push(
      db
        .prepare(
          "INSERT INTO document_sections(id,tenant_id,document_id,position,location,body) VALUES(?,?,?,?,?,?)",
        )
        .bind(
          "rare-after-cap",
          tenantId,
          "document-cap",
          1100,
          "rare",
          "uniqueword",
        ),
    );
    statements.push(
      db
        .prepare(
          "INSERT INTO document_section_search(section_id,tenant_id,body) VALUES(?,?,?)",
        )
        .bind("rare-after-cap", tenantId, "uniqueword"),
    );
    for (let offset = 0; offset < statements.length; offset += 100) {
      await db.batch(statements.slice(offset, offset + 100));
    }
    const results = await repository.sectionSearch(
      { tenantId, customerSystemId: null },
      "commonword uniqueword",
    );
    expect(results[0]?.id).toBe("rare-after-cap");
  });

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
