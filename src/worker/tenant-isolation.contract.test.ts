import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { hashPassword } from "@/domain/password";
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
const ownerASystemId = "system-a";
const ownerBSystemId = "system-b";
const ownerADocumentId = "document-a";
const ownerBDocumentId = "document-b";
const ownerBChangeRequestId = "change-request-b";

async function login(harness: TestHarness, email: string): Promise<string> {
  const response = await harness.request("/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  expect(response.status).toBe(200);
  return response.headers.get("set-cookie")?.split(";", 1)[0] ?? "";
}

function expectRejected(status: number): void {
  expect(status < 200 || status >= 300).toBe(true);
}

async function seedTenantData(harness: TestHarness): Promise<void> {
  const now = new Date().toISOString();
  await harness.env.DB.prepare(
    "INSERT INTO customers (id, tenant_id, name, status, created_at) VALUES (?, ?, ?, ?, ?), (?, ?, ?, ?, ?)",
  )
    .bind(
      "customer-a",
      "tenant-a",
      "Customer A",
      "active",
      now,
      "customer-b",
      "tenant-b",
      "Customer B",
      "active",
      now,
    )
    .run();
  await harness.env.DB.prepare(
    "INSERT INTO customer_systems (id, tenant_id, customer_id, name, product, version) VALUES (?, ?, ?, ?, ?, ?), (?, ?, ?, ?, ?, ?)",
  )
    .bind(
      ownerASystemId,
      "tenant-a",
      "customer-a",
      "System A",
      "Product A",
      "1",
      ownerBSystemId,
      "tenant-b",
      "customer-b",
      "System B",
      "Product B",
      "1",
    )
    .run();
  await harness.env.DB.prepare(
    "INSERT INTO documents (id, tenant_id, title, kind, source_url, sha256, ingest_status, ingest_error, file_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?), (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(
      ownerADocumentId,
      "tenant-a",
      "Tenant A document",
      "specification",
      null,
      "sha-a",
      "succeeded",
      null,
      "a.md",
      now,
      ownerBDocumentId,
      "tenant-b",
      "Tenant B linked document",
      "specification",
      null,
      "sha-b",
      "succeeded",
      null,
      "b.md",
      now,
    )
    .run();
  await harness.env.DB.prepare(
    "INSERT INTO document_sections (id, tenant_id, document_id, position, location, body) VALUES (?, ?, ?, ?, ?, ?), (?, ?, ?, ?, ?, ?)",
  )
    .bind(
      "section-a",
      "tenant-a",
      ownerADocumentId,
      0,
      "A section",
      "A section body",
      "section-b",
      "tenant-b",
      ownerBDocumentId,
      0,
      "B section",
      "B secret section body",
    )
    .run();
  await harness.env.DB.prepare(
    "INSERT INTO document_customer_systems (id, document_id, customer_system_id) VALUES (?, ?, ?), (?, ?, ?)",
  )
    .bind(
      "document-system-a",
      ownerADocumentId,
      ownerASystemId,
      "document-system-b",
      ownerBDocumentId,
      ownerBSystemId,
    )
    .run();
  await harness.env.DB.prepare(
    "INSERT INTO change_requests (id, tenant_id, customer_system_id, assigned_user_id, title, body, received_on, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(
      ownerBChangeRequestId,
      "tenant-b",
      ownerBSystemId,
      null,
      "Tenant B request",
      "Tenant B request body",
      "2026-12-30",
      "received",
      now,
    )
    .run();
}

describe("tenant isolation contract", { timeout: 60000 }, () => {
  let harness: TestHarness;
  let passwordHash: string;
  let ownerACookie: string;
  let unrestrictedDocumentManagerCookie: string;

  beforeAll(async () => {
    harness = await createTestHarness();
    passwordHash = await hashPassword(password);
  }, 60000);

  beforeEach(async () => {
    await harness.reset();
    await insertTenant(harness.env.DB, "tenant-a", "Tenant A");
    await insertTenant(harness.env.DB, "tenant-b", "Tenant B");
    await insertUser(harness.env.DB, {
      id: "owner-a",
      tenantId: "tenant-a",
      email: "owner-a@example.com",
      name: "Owner A",
      passwordHash,
    });
    await insertUser(harness.env.DB, {
      id: "owner-b",
      tenantId: "tenant-b",
      email: "owner-b@example.com",
      name: "Owner B",
      passwordHash,
    });
    await insertUser(harness.env.DB, {
      id: "unrestricted-document-manager-a",
      tenantId: "tenant-a",
      email: "unrestricted-document-manager-a@example.com",
      name: "Unrestricted Document Manager A",
      passwordHash,
    });
    await insertRole(harness.env.DB, {
      id: "owner-role-a",
      tenantId: "tenant-a",
      name: "Owner",
      fixed: 1,
    });
    await insertRole(harness.env.DB, {
      id: "owner-role-b",
      tenantId: "tenant-b",
      name: "Owner",
      fixed: 1,
    });
    await insertRole(harness.env.DB, {
      id: "unrestricted-document-manager-role-a",
      tenantId: "tenant-a",
      name: "Unrestricted Document Manager",
    });
    await assignRole(harness.env.DB, "owner-a", "owner-role-a");
    await assignRole(harness.env.DB, "owner-b", "owner-role-b");
    await assignRole(
      harness.env.DB,
      "unrestricted-document-manager-a",
      "unrestricted-document-manager-role-a",
    );
    await grantScope(
      harness.env.DB,
      "unrestricted-document-manager-role-a",
      "document_management",
    );
    await seedTenantData(harness);
    ownerACookie = await login(harness, "owner-a@example.com");
    await login(harness, "owner-b@example.com");
    unrestrictedDocumentManagerCookie = await login(
      harness,
      "unrestricted-document-manager-a@example.com",
    );
  }, 60000);

  afterAll(async () => {
    await harness.close();
  });

  it("lists only linked documents from the owner's tenant", async () => {
    const response = await harness.request("/api/documents", {
      headers: { cookie: ownerACookie },
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { items: { id: string }[] };
    expect(body.items.map((item) => item.id)).toContain(ownerADocumentId);
    expect(body.items.map((item) => item.id)).not.toContain(ownerBDocumentId);
  });

  it("does not return another tenant's linked document detail", async () => {
    const response = await harness.request(
      `/api/documents/${ownerBDocumentId}`,
      { headers: { cookie: ownerACookie } },
    );
    expect(response.status).not.toBe(200);
    const body = await response.text();
    expect(body).not.toContain("Tenant B linked document");
    expect(body).not.toContain("B secret section body");
  });

  it("rejects relinking an own document to another tenant's system", async () => {
    const response = await harness.request(
      `/api/documents/${ownerADocumentId}/customer-systems`,
      {
        method: "PUT",
        headers: { cookie: ownerACookie, "content-type": "application/json" },
        body: JSON.stringify({ customerSystemIds: [ownerBSystemId] }),
      },
    );
    expectRejected(response.status);

    const detail = await harness.request(`/api/documents/${ownerADocumentId}`, {
      headers: { cookie: ownerACookie },
    });
    expect(detail.status).toBe(200);
    expect((await detail.json()).customerSystemIds).toEqual([ownerASystemId]);
  });

  it("rejects creating a document with another tenant's system", async () => {
    const before = await harness.request("/api/documents", {
      headers: { cookie: ownerACookie },
    });
    const beforeItems = (await before.json()) as { items: unknown[] };

    const form = new FormData();
    form.set("file", new File(["# New document\ncontent"], "new.md"));
    form.set("title", "Rejected cross-tenant document");
    form.set("kind", "specification");
    form.set("customerSystemIds", ownerBSystemId);
    const response = await harness.request("/api/documents", {
      method: "POST",
      headers: { cookie: ownerACookie },
      body: form,
    });
    expectRejected(response.status);

    const after = await harness.request("/api/documents", {
      headers: { cookie: ownerACookie },
    });
    const afterItems = (await after.json()) as { items: unknown[] };
    expect(afterItems.items).toHaveLength(beforeItems.items.length);
  });

  it("allows an unrestricted document manager to create an unlinked document", async () => {
    const form = new FormData();
    form.set("file", new File(["# Unlinked document\ncontent"], "unlinked.md"));
    form.set("title", "Unlinked document");
    form.set("kind", "specification");
    const response = await harness.request("/api/documents", {
      method: "POST",
      headers: { cookie: unrestrictedDocumentManagerCookie },
      body: form,
    });
    expect(response.status).toBe(201);
  });

  it("allows an unrestricted document manager to create a document linked to an own-tenant system", async () => {
    const form = new FormData();
    form.set("file", new File(["# Linked document\ncontent"], "linked.md"));
    form.set("title", "Linked document");
    form.set("kind", "specification");
    form.set("customerSystemIds", ownerASystemId);
    const response = await harness.request("/api/documents", {
      method: "POST",
      headers: { cookie: unrestrictedDocumentManagerCookie },
      body: form,
    });
    expect(response.status).toBe(201);
  });

  it("rejects adding a system to another tenant's customer", async () => {
    const before = await harness.env.DB.prepare(
      "SELECT count(*) AS count FROM customer_systems WHERE customer_id=?",
    )
      .bind("customer-b")
      .first<{ count: number }>();
    const response = await harness.request(
      "/api/customers/customer-b/systems",
      {
        method: "POST",
        headers: { cookie: ownerACookie, "content-type": "application/json" },
        body: JSON.stringify({
          name: "Rejected system",
          product: null,
          version: null,
        }),
      },
    );
    expect(response.status).not.toBe(201);

    const after = await harness.env.DB.prepare(
      "SELECT count(*) AS count FROM customer_systems WHERE customer_id=?",
    )
      .bind("customer-b")
      .first<{ count: number }>();
    expect(after?.count).toBe(before?.count);
  });

  it("rejects a change request referencing another tenant's system", async () => {
    const before = await harness.env.DB.prepare(
      "SELECT tenant_id, count(*) AS count FROM change_requests GROUP BY tenant_id ORDER BY tenant_id",
    ).all<{ tenant_id: string; count: number }>();
    const response = await harness.request("/api/change-requests", {
      method: "POST",
      headers: { cookie: ownerACookie, "content-type": "application/json" },
      body: JSON.stringify({
        title: "Rejected request",
        body: "Cross-tenant system",
        receivedOn: "2026-12-30",
        customerSystemId: ownerBSystemId,
        assignedUserId: null,
      }),
    });
    expectRejected(response.status);

    const after = await harness.env.DB.prepare(
      "SELECT tenant_id, count(*) AS count FROM change_requests GROUP BY tenant_id ORDER BY tenant_id",
    ).all<{ tenant_id: string; count: number }>();
    expect(after.results).toEqual(before.results);
  });

  it("rejects reading another tenant's customer", async () => {
    const response = await harness.request("/api/customers/customer-b", {
      headers: { cookie: ownerACookie },
    });
    expect([403, 404]).toContain(response.status);

    const customer = await harness.env.DB.prepare(
      "SELECT name FROM customers WHERE id=?",
    )
      .bind("customer-b")
      .first<{ name: string }>();
    expect(customer?.name).toBe("Customer B");
  });

  it("rejects updating another tenant's customer", async () => {
    const response = await harness.request("/api/customers/customer-b", {
      method: "PUT",
      headers: { cookie: ownerACookie, "content-type": "application/json" },
      body: JSON.stringify({ name: "Changed by A", status: "active" }),
    });
    expect([403, 404]).toContain(response.status);

    const customer = await harness.env.DB.prepare(
      "SELECT name FROM customers WHERE id=?",
    )
      .bind("customer-b")
      .first<{ name: string }>();
    expect(customer?.name).toBe("Customer B");
  });

  it("rejects updating another tenant's system", async () => {
    const response = await harness.request(
      "/api/customers/customer-b/systems/system-b",
      {
        method: "PUT",
        headers: { cookie: ownerACookie, "content-type": "application/json" },
        body: JSON.stringify({
          name: "Changed by A",
          product: "Product B",
          version: "2",
        }),
      },
    );
    expect([403, 404]).toContain(response.status);

    const system = await harness.env.DB.prepare(
      "SELECT name FROM customer_systems WHERE id=?",
    )
      .bind(ownerBSystemId)
      .first<{ name: string }>();
    expect(system?.name).toBe("System B");
  });

  it("rejects reading another tenant's change request", async () => {
    const response = await harness.request(
      `/api/change-requests/${ownerBChangeRequestId}`,
      { headers: { cookie: ownerACookie } },
    );
    expect([403, 404]).toContain(response.status);

    const request = await harness.env.DB.prepare(
      "SELECT title FROM change_requests WHERE id=?",
    )
      .bind(ownerBChangeRequestId)
      .first<{ title: string }>();
    expect(request?.title).toBe("Tenant B request");
  });

  it("rejects reading another tenant's change-request output", async () => {
    const response = await harness.request(
      `/api/change-requests/${ownerBChangeRequestId}/output`,
      { headers: { cookie: ownerACookie } },
    );
    expect([403, 404]).toContain(response.status);

    const request = await harness.env.DB.prepare(
      "SELECT status FROM change_requests WHERE id=?",
    )
      .bind(ownerBChangeRequestId)
      .first<{ status: string }>();
    expect(request?.status).toBe("received");
  });

  it("rejects requesting a draft for another tenant's change request", async () => {
    const response = await harness.request(
      `/api/change-requests/${ownerBChangeRequestId}/draft`,
      { method: "POST", headers: { cookie: ownerACookie } },
    );
    expect([403, 404]).toContain(response.status);

    const request = await harness.env.DB.prepare(
      "SELECT status FROM change_requests WHERE id=?",
    )
      .bind(ownerBChangeRequestId)
      .first<{ status: string }>();
    expect(request?.status).toBe("received");
    expect(harness.draftMessages).toHaveLength(0);
  });

  it("rejects assigning another tenant's change request", async () => {
    const response = await harness.request(
      `/api/change-requests/${ownerBChangeRequestId}/assignee`,
      {
        method: "PUT",
        headers: { cookie: ownerACookie, "content-type": "application/json" },
        body: JSON.stringify({ assignedUserId: "owner-a" }),
      },
    );
    expect([403, 404]).toContain(response.status);

    const request = await harness.env.DB.prepare(
      "SELECT assigned_user_id FROM change_requests WHERE id=?",
    )
      .bind(ownerBChangeRequestId)
      .first<{ assigned_user_id: string | null }>();
    expect(request?.assigned_user_id).toBeNull();
  });

  it("allows reading a change request from the owner's tenant", async () => {
    await harness.env.DB.prepare(
      "INSERT INTO change_requests (id, tenant_id, customer_system_id, assigned_user_id, title, body, received_on, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
      .bind(
        "change-request-a",
        "tenant-a",
        ownerASystemId,
        null,
        "Tenant A request",
        "Tenant A request body",
        "2026-12-30",
        "received",
        new Date().toISOString(),
      )
      .run();

    const response = await harness.request(
      "/api/change-requests/change-request-a",
      { headers: { cookie: ownerACookie } },
    );
    expect(response.status).toBe(200);
  });

  it("allows own-tenant customer systems, change requests, and document details", async () => {
    const systemResponse = await harness.request(
      "/api/customers/customer-a/systems",
      {
        method: "POST",
        headers: { cookie: ownerACookie, "content-type": "application/json" },
        body: JSON.stringify({
          name: "System A added",
          product: null,
          version: null,
        }),
      },
    );
    expect(systemResponse.status).toBe(201);

    const requestResponse = await harness.request("/api/change-requests", {
      method: "POST",
      headers: { cookie: ownerACookie, "content-type": "application/json" },
      body: JSON.stringify({
        title: "Allowed request",
        body: "Own-tenant system",
        receivedOn: "2026-12-30",
        customerSystemId: ownerASystemId,
        assignedUserId: null,
      }),
    });
    expect(requestResponse.status).toBe(201);

    const detail = await harness.request(`/api/documents/${ownerADocumentId}`, {
      headers: { cookie: ownerACookie },
    });
    expect(detail.status).toBe(200);
  });
});
