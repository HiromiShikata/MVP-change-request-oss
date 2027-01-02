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

  it("edits, estimates, confirms, and exports a manual item after draft failure", async () => {
    const cookie = await cookieOf("owner-a@example.com");
    const added = await addItem(cookie, {
      category: "requirement",
      content: "Manual requirement",
    });
    const item = (await added.json()) as { id: string };

    await harness.request(
      `/api/change-requests/${requestId}/items/${item.id}`,
      {
        method: "PUT",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ content: "Edited manual requirement" }),
      },
    );
    await harness.request(
      `/api/change-requests/${requestId}/items/${item.id}/effort`,
      {
        method: "PUT",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ effortDays: 3 }),
      },
    );
    await harness.request(
      `/api/change-requests/${requestId}/items/${item.id}/review`,
      {
        method: "PUT",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ reviewStatus: "confirmed" }),
      },
    );

    const output = await harness.request(
      `/api/change-requests/${requestId}/output`,
      { headers: { cookie } },
    );
    const outputText = await output.text();
    expect(outputText).toContain("Edited manual requirement");
    const request = await harness.request(
      `/api/change-requests/${requestId}`,
      { headers: { cookie } },
    );
    expect(request.status).toBe(200);
    expect(await request.json()).toMatchObject({
      items: expect.arrayContaining([
        expect.objectContaining({
          content: "Edited manual requirement",
          effortDays: 3,
          reviewStatus: "confirmed",
        }),
      ]),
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

  it("answers 404 to a user whose role does not cover the request's customer", async () => {
    const now = new Date().toISOString();
    await harness.env.DB.prepare(
      "INSERT INTO customers (id, tenant_id, name, status, created_at) VALUES (?, 'tenant-a', 'Customer A', 'active', ?), (?, 'tenant-a', 'Customer B', 'active', ?)",
    )
      .bind("customer-a", now, "customer-b", now)
      .run();
    await harness.env.DB.prepare(
      "INSERT INTO customer_systems (id, tenant_id, customer_id, name, product, version) VALUES (?, 'tenant-a', 'customer-a', 'System A', NULL, NULL)",
    )
      .bind("system-a")
      .run();
    await harness.env.DB.prepare(
      "INSERT INTO change_requests (id, tenant_id, customer_system_id, assigned_user_id, title, body, received_on, status, created_at) VALUES (?, 'tenant-a', 'system-a', NULL, 'Scoped title', 'Scoped body', '2026-12-01', 'draft_failed', ?)",
    )
      .bind("request-scoped", now)
      .run();
    await insertRole(harness.env.DB, {
      id: "review-role-b",
      tenantId: "tenant-a",
      name: "Review B only",
    });
    await grantScope(harness.env.DB, "review-role-b", "draft_review");
    await harness.env.DB.prepare(
      "INSERT INTO role_customers (id, role_id, customer_id) VALUES (?, 'review-role-b', 'customer-b')",
    )
      .bind(crypto.randomUUID())
      .run();
    await insertUser(harness.env.DB, {
      id: "scoped-a",
      tenantId: "tenant-a",
      email: "scoped-a@example.com",
      name: "Scoped A",
      password,
    });
    await assignRole(harness.env.DB, "scoped-a", "review-role-b");
    const cookie = await cookieOf("scoped-a@example.com");

    const response = await harness.request(
      "/api/change-requests/request-scoped/items",
      {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({
          category: "requirement",
          content: "Manual requirement",
        }),
      },
    );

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
