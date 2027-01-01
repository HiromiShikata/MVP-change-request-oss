import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  assignRole,
  createTestHarness,
  grantScope,
  insertRole,
  insertTenant,
  insertUser,
  type TestHarness,
} from "@/test/harness";

const password = "Password-123";
const requestId = "request-a";

describe("POST /api/change-requests/{id}/items", { timeout: 60000 }, () => {
  let harness: TestHarness;

  beforeAll(async () => {
    harness = await createTestHarness();
  }, 60000);

  beforeEach(async () => {
    await harness.reset();
    await insertTenant(harness.env.DB, "tenant-a", "Tenant A");
    await insertTenant(harness.env.DB, "tenant-b", "Tenant B");
    await insertRole(harness.env.DB, {
      id: "owner-role-a",
      tenantId: "tenant-a",
      name: "Owner",
      fixed: 1,
    });
    await insertRole(harness.env.DB, {
      id: "intake-role-a",
      tenantId: "tenant-a",
      name: "Intake",
    });
    await insertRole(harness.env.DB, {
      id: "owner-role-b",
      tenantId: "tenant-b",
      name: "Owner",
      fixed: 1,
    });
    await grantScope(harness.env.DB, "intake-role-a", "change_request_intake");
    await insertUser(harness.env.DB, {
      id: "owner-a",
      tenantId: "tenant-a",
      email: "owner-a@example.com",
      name: "Owner A",
      password,
    });
    await insertUser(harness.env.DB, {
      id: "intake-a",
      tenantId: "tenant-a",
      email: "intake-a@example.com",
      name: "Intake A",
      password,
    });
    await insertUser(harness.env.DB, {
      id: "owner-b",
      tenantId: "tenant-b",
      email: "owner-b@example.com",
      name: "Owner B",
      password,
    });
    await assignRole(harness.env.DB, "owner-a", "owner-role-a");
    await assignRole(harness.env.DB, "intake-a", "intake-role-a");
    await assignRole(harness.env.DB, "owner-b", "owner-role-b");
    await harness.env.DB.prepare(
      "INSERT INTO change_requests (id, tenant_id, customer_system_id, assigned_user_id, title, body, received_on, status, created_at) VALUES (?, 'tenant-a', NULL, NULL, 'Title', 'Body', '2026-12-01', 'draft_failed', ?)",
    )
      .bind(requestId, new Date().toISOString())
      .run();
  }, 60000);

  afterAll(async () => {
    await harness.close();
  });

  const cookieOf = async (email: string): Promise<string> => {
    const login = await harness.request("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    return login.headers.get("set-cookie")?.split(";", 1)[0] ?? "";
  };

  const addItem = async (cookie: string, body: unknown) =>
    harness.request(`/api/change-requests/${requestId}/items`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  it("adds a manual item and returns it with origin manual", async () => {
    const cookie = await cookieOf("owner-a@example.com");

    const response = await addItem(cookie, {
      category: "requirement",
      content: "Manual requirement",
    });

    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      category: "requirement",
      content: "Manual requirement",
      origin: "manual",
    });
  });

  it("answers 403 to a user without draft_review, even with a valid body", async () => {
    const cookie = await cookieOf("intake-a@example.com");

    const response = await addItem(cookie, {
      category: "requirement",
      content: "Manual requirement",
    });

    expect(response.status).toBe(403);
  });

  it("answers 404 to a user of another tenant", async () => {
    const cookie = await cookieOf("owner-b@example.com");

    const response = await addItem(cookie, {
      category: "requirement",
      content: "Manual requirement",
    });

    expect(response.status).toBe(404);
  });

  it("answers 400 when the content is over 50000 characters", async () => {
    const cookie = await cookieOf("owner-a@example.com");

    const response = await addItem(cookie, {
      category: "requirement",
      content: "あ".repeat(50001),
    });

    expect(response.status).toBe(400);
  });
});
