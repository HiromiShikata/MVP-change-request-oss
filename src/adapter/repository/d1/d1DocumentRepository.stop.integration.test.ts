import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { D1ChangeRequestRepository } from "@/adapter/repository/d1/d1ChangeRequestRepository";
import { D1DocumentRepository } from "@/adapter/repository/d1/d1DocumentRepository";
import {
  assignRole,
  createTestHarness,
  grantScope,
  insertRole,
  insertTenant,
  insertUser,
  type TestHarness,
} from "@/test/harness";

const tenantId = "tenant-a";
const managerId = "user-manager";
const outsiderId = "user-outsider";
const firstStoppedAt = "2026-12-28T00:00:00.000Z";

describe("D1 document stop", { timeout: 60000 }, () => {
  let harness: TestHarness;
  let documents: D1DocumentRepository;
  let changeRequests: D1ChangeRequestRepository;

  beforeAll(async () => {
    harness = await createTestHarness();
    documents = new D1DocumentRepository(harness.env.DB);
    changeRequests = new D1ChangeRequestRepository(harness.env.DB);
  }, 60000);

  beforeEach(async () => {
    await harness.reset();
    await insertTenant(harness.env.DB, tenantId);
    await insertUser(harness.env.DB, {
      id: managerId,
      tenantId,
      email: "manager@example.test",
      name: "Manager",
    });
    await insertUser(harness.env.DB, {
      id: outsiderId,
      tenantId,
      email: "outsider@example.test",
      name: "Outsider",
    });
    await insertRole(harness.env.DB, {
      id: "role-manager",
      tenantId,
      name: "Document manager",
    });
    await assignRole(harness.env.DB, managerId, "role-manager");
    await grantScope(harness.env.DB, "role-manager", "document_management");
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
      .bind("section-a", tenantId, "document-a", 0, "1", "stop word body")
      .run();
  }, 60000);

  afterAll(async () => {
    await harness.close();
  });

  const searchIds = async () =>
    (
      await changeRequests.sectionSearch(
        { tenantId, customerSystemId: null },
        "stop word",
      )
    ).map((section) => section.id);

  it("leaves a stopped document out of drafting search and restores it on resume", async () => {
    await expect(searchIds()).resolves.toEqual(["section-a"]);

    const stopped = await documents.setStopped(
      tenantId,
      managerId,
      "document-a",
      true,
      firstStoppedAt,
    );
    expect(stopped?.stoppedAt).toBe(firstStoppedAt);
    await expect(searchIds()).resolves.toEqual([]);

    const stoppedAgain = await documents.setStopped(
      tenantId,
      managerId,
      "document-a",
      true,
      "2027-01-02T00:00:00.000Z",
    );
    expect(stoppedAgain?.stoppedAt).toBe(firstStoppedAt);

    const resumed = await documents.setStopped(
      tenantId,
      managerId,
      "document-a",
      false,
      "2027-01-03T00:00:00.000Z",
    );
    expect(resumed?.stoppedAt).toBeNull();
    await expect(searchIds()).resolves.toEqual(["section-a"]);
  });

  it("lists the stopped state with the document", async () => {
    await documents.setStopped(
      tenantId,
      managerId,
      "document-a",
      true,
      firstStoppedAt,
    );

    await expect(documents.list(tenantId, managerId)).resolves.toEqual([
      expect.objectContaining({ id: "document-a", stoppedAt: firstStoppedAt }),
    ]);
  });

  it("does not change a document the actor cannot see", async () => {
    await expect(
      documents.setStopped(
        tenantId,
        outsiderId,
        "document-a",
        true,
        firstStoppedAt,
      ),
    ).resolves.toBeNull();
    await expect(searchIds()).resolves.toEqual(["section-a"]);
  });

  it("accepts the base branch positional document insert after migrations", async () => {
    await expect(
      harness.env.DB.prepare(
        "INSERT INTO documents VALUES(?,?,?,?,?,?,?,?,?,?)",
      )
        .bind(
          "document-positional",
          tenantId,
          "Specification",
          "specification",
          null,
          "hash-positional",
          "succeeded",
          null,
          "spec.md",
          new Date().toISOString(),
        )
        .run(),
    ).resolves.toBeDefined();
  });
});
