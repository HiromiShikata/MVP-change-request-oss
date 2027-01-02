import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { D1ChangeRequestRepository } from "@/adapter/repository/d1/d1ChangeRequestRepository";
import {
  createTestHarness,
  insertTenant,
  type TestHarness,
} from "@/test/harness";

const tenantA = "tenant-a";
const requestId = "request-a";

describe("D1 change request items by origin", { timeout: 60000 }, () => {
  let harness: TestHarness;
  let repository: D1ChangeRequestRepository;

  beforeAll(async () => {
    harness = await createTestHarness();
    repository = new D1ChangeRequestRepository(harness.env.DB);
  }, 60000);

  beforeEach(async () => {
    await harness.reset();
    await insertTenant(harness.env.DB, tenantA, "Tenant A");
    await harness.env.DB.prepare(
      "INSERT INTO change_requests (id, tenant_id, customer_system_id, assigned_user_id, title, body, received_on, status, created_at) VALUES (?, ?, NULL, NULL, ?, ?, ?, 'draft_failed', ?)",
    )
      .bind(
        requestId,
        tenantA,
        "Title",
        "Body",
        "2026-12-01",
        new Date().toISOString(),
      )
      .run();
  }, 60000);

  afterAll(async () => {
    await harness.close();
  });

  const itemsOf = async () =>
    (await repository.changeRequestGet(tenantA, "actor-a", requestId))?.items ??
    [];

  it("stores a manually added item with origin manual and no effort or sources", async () => {
    const added = await repository.changeRequestAddItem(tenantA, requestId, {
      category: "requirement",
      content: "Manual requirement",
    });

    expect(added).toMatchObject({
      category: "requirement",
      content: "Manual requirement",
      origin: "manual",
      reviewStatus: "unreviewed",
      effortDays: null,
      sections: [],
    });
    expect(await itemsOf()).toEqual([
      expect.objectContaining({ id: added?.id, origin: "manual" }),
    ]);
  });

  it("reads an old positional item insert as an AI item after migration 0009", async () => {
    await harness.env.DB.prepare(
      "INSERT INTO change_request_items VALUES(?,?,?,?,?,?,?,?)",
    )
      .bind(
        "old-item",
        tenantA,
        requestId,
        0,
        "requirement",
        "Old AI requirement",
        "unreviewed",
        null,
      )
      .run();

    await expect(itemsOf()).resolves.toEqual([
      expect.objectContaining({
        id: "old-item",
        content: "Old AI requirement",
        origin: "ai",
      }),
    ]);
  });

  it("keeps manual and confirmed items when the draft is created again", async () => {
    const manual = await repository.changeRequestAddItem(tenantA, requestId, {
      category: "test_viewpoint",
      content: "Manual check",
    });
    await repository.changeRequestReplaceItems(tenantA, requestId, [
      {
        category: "requirement",
        content: "Unconfirmed AI item",
        sectionIds: [],
        effortDays: null,
      },
      {
        category: "affected_scope",
        content: "Confirmed AI item",
        sectionIds: [],
        effortDays: null,
      },
    ]);
    const confirmedAi = (await itemsOf()).find(
      (item) => item.content === "Confirmed AI item",
    );
    if (!confirmedAi) throw new Error("expected the AI item to be stored");
    await repository.changeRequestConfirmItem(
      tenantA,
      requestId,
      confirmedAi.id,
    );

    await repository.changeRequestReplaceItems(tenantA, requestId, [
      {
        category: "requirement",
        content: "New AI item",
        sectionIds: [],
        effortDays: null,
      },
    ]);

    const items = await itemsOf();
    expect(
      items.map((item) => [item.content, item.origin, item.reviewStatus]),
    ).toEqual([
      ["Manual check", "manual", "unreviewed"],
      ["Confirmed AI item", "ai", "confirmed"],
      ["New AI item", "ai", "unreviewed"],
    ]);
    expect(manual).toBeDefined();
  });
});
