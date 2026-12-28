import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { hashPassword } from "@/domain/password";
import {
  assignRole,
  createTestHarness,
  insertRole,
  insertTenant,
  insertUser,
  type TestHarness,
} from "@/test/harness";

const password = "Password-123";

describe("customer, document, and change request HTTP contract", {
  timeout: 60000,
}, () => {
  let harness: TestHarness;
  let passwordHash: string;
  let cookie: string;

  beforeAll(async () => {
    harness = await createTestHarness();
    passwordHash = await hashPassword(password);
  }, 60000);

  beforeEach(async () => {
    await harness.reset();
    await insertTenant(harness.env.DB, "tenant-a", "Tenant A");
    await insertUser(harness.env.DB, {
      id: "owner-a",
      tenantId: "tenant-a",
      email: "owner@example.com",
      name: "Owner A",
      passwordHash,
    });
    await insertRole(harness.env.DB, {
      id: "owner-role-a",
      tenantId: "tenant-a",
      name: "Owner",
      fixed: 1,
    });
    await assignRole(harness.env.DB, "owner-a", "owner-role-a");
    const login = await harness.request("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "owner@example.com", password }),
    });
    cookie = login.headers.get("set-cookie")?.split(";", 1)[0] ?? "";
  }, 60000);

  afterAll(async () => {
    await harness.close();
  });

  it("keeps the existing customer list contract used by the role form", async () => {
    await harness.env.DB.prepare(
      "INSERT INTO customers (id, tenant_id, name, status, created_at) VALUES (?, ?, ?, ?, ?)",
    )
      .bind(
        "customer-a",
        "tenant-a",
        "Customer A",
        "active",
        new Date().toISOString(),
      )
      .run();

    const response = await harness.request("/api/customers", {
      headers: { cookie },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      items: [
        {
          id: "customer-a",
          name: "Customer A",
          status: "active",
          systems: [],
        },
      ],
    });
  });

  it("keeps the existing one-megabyte limit for CSV imports", async () => {
    const body = new FormData();
    body.set("file", new File([new Uint8Array(1024 * 1024 + 1)], "users.csv"));

    const response = await harness.request("/api/imports/users", {
      method: "POST",
      headers: { cookie },
      body,
    });

    expect(response.status).toBe(400);
  });

  it("creates and edits customers and customer systems", async () => {
    const created = await harness.request("/api/customers", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ name: "Customer A" }),
    });
    expect(created.status).toBe(201);
    const customer = (await created.json()) as { id: string };

    const system = await harness.request(
      `/api/customers/${customer.id}/systems`,
      {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({
          name: "System A",
          product: null,
          version: null,
        }),
      },
    );
    expect(system.status).toBe(201);
    const customerSystem = (await system.json()) as { id: string };

    const edited = await harness.request(
      `/api/customers/${customer.id}/systems/${customerSystem.id}`,
      {
        method: "PUT",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({
          name: "System B",
          product: "Product",
          version: "2",
        }),
      },
    );
    expect(edited.status).toBe(200);
  });

  it("uploads a document, exposes sections, and rejects an invalid source URL", async () => {
    const invalid = new FormData();
    invalid.set("file", new File(["# Heading\nbody"], "spec.md"));
    invalid.set("title", "Specification");
    invalid.set("kind", "specification");
    invalid.set("sourceUrl", "not-a-url");
    const invalidResponse = await harness.request("/api/documents", {
      method: "POST",
      headers: { cookie },
      body: invalid,
    });
    expect(invalidResponse.status).toBe(400);

    const valid = new FormData();
    valid.set("file", new File(["# Heading\nbody"], "spec.md"));
    valid.set("title", "Specification");
    valid.set("kind", "specification");
    valid.set("sourceUrl", "https://example.test/spec");
    const response = await harness.request("/api/documents", {
      method: "POST",
      headers: { cookie },
      body: valid,
    });
    expect(response.status).toBe(201);
    const document = (await response.json()) as {
      id: string;
      sections: unknown[];
    };
    expect(document.sections).toHaveLength(1);
  });

  it("creates a change request and enqueues exactly one draft job", async () => {
    const response = await harness.request("/api/change-requests", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        title: "Change request",
        body: "Please update the screen",
        receivedOn: "2026-12-26",
        customerSystemId: null,
        assignedUserId: null,
      }),
    });
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ status: "drafting" });
    expect(harness.draftMessages).toEqual([
      { tenantId: "tenant-a", changeRequestId: expect.any(String) },
    ]);
  });

  it.each([
    ["/api/documents", "GET"],
    ["/api/change-requests", "GET"],
    ["/api/customer-systems", "GET"],
  ])("rejects SuperAdmin access to %s", async (path, method) => {
    await insertUser(harness.env.DB, {
      id: "super-admin",
      tenantId: null,
      email: "super@example.com",
      name: "Super Admin",
      passwordHash,
      isSuperAdmin: 1,
    });
    const login = await harness.request("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "super@example.com", password }),
    });
    const superCookie = login.headers.get("set-cookie")?.split(";", 1)[0] ?? "";
    const response = await harness.request(path, {
      method,
      headers: { cookie: superCookie },
    });
    expect(response.status).toBe(403);
  });
});
