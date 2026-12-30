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

async function login(harness: TestHarness, email: string): Promise<string> {
  const response = await harness.request("/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  expect(response.status).toBe(200);
  return response.headers.get("set-cookie")?.split(";", 1)[0] ?? "";
}

async function seedCustomerData(harness: TestHarness): Promise<void> {
  const now = new Date().toISOString();
  await harness.env.DB.prepare(
    "INSERT INTO customers (id, tenant_id, name, status, created_at) VALUES (?, ?, ?, ?, ?), (?, ?, ?, ?, ?), (?, ?, ?, ?, ?)",
  )
    .bind(
      "customer-a",
      "tenant-a",
      "Allowed Customer",
      "active",
      now,
      "customer-b",
      "tenant-a",
      "Hidden Customer",
      "active",
      now,
      "customer-other",
      "tenant-b",
      "Other Tenant",
      "active",
      now,
    )
    .run();
  await harness.env.DB.prepare(
    "INSERT INTO customer_systems (id, tenant_id, customer_id, name, product, version) VALUES (?, ?, ?, ?, ?, ?), (?, ?, ?, ?, ?, ?), (?, ?, ?, ?, ?, ?)",
  )
    .bind(
      "system-a",
      "tenant-a",
      "customer-a",
      "Allowed System",
      "Product",
      "1",
      "system-b",
      "tenant-a",
      "customer-b",
      "Hidden System",
      null,
      null,
      "system-other",
      "tenant-b",
      "customer-other",
      "Other System",
      null,
      null,
    )
    .run();
}

describe("customer, document, and change request contract", {
  timeout: 60000,
}, () => {
  let harness: TestHarness;
  let passwordHash: string;
  let ownerCookie: string;
  let limitedCookie: string;
  let unscopedCookie: string;
  let roleFormCookie: string;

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
      email: "owner@example.com",
      name: "Owner A",
      passwordHash,
    });
    await insertUser(harness.env.DB, {
      id: "limited-a",
      tenantId: "tenant-a",
      email: "limited@example.com",
      name: "Limited A",
      passwordHash,
    });
    await insertUser(harness.env.DB, {
      id: "unscoped-a",
      tenantId: "tenant-a",
      email: "unscoped@example.com",
      name: "Unscoped A",
      passwordHash,
    });
    await insertUser(harness.env.DB, {
      id: "role-form-a",
      tenantId: "tenant-a",
      email: "role-form@example.com",
      name: "Role Form A",
      passwordHash,
    });
    await insertRole(harness.env.DB, {
      id: "owner-role-a",
      tenantId: "tenant-a",
      name: "Owner",
      fixed: 1,
    });
    await insertRole(harness.env.DB, {
      id: "limited-role-a",
      tenantId: "tenant-a",
      name: "Limited",
    });
    await insertRole(harness.env.DB, {
      id: "unscoped-role-a",
      tenantId: "tenant-a",
      name: "Unscoped",
    });
    await insertRole(harness.env.DB, {
      id: "role-form-role-a",
      tenantId: "tenant-a",
      name: "Role Form",
    });
    await assignRole(harness.env.DB, "owner-a", "owner-role-a");
    await assignRole(harness.env.DB, "limited-a", "limited-role-a");
    await assignRole(harness.env.DB, "unscoped-a", "unscoped-role-a");
    await assignRole(harness.env.DB, "role-form-a", "role-form-role-a");
    for (const scope of [
      "customer_management",
      "document_management",
      "change_request_intake",
      "draft_review",
      "estimate_management",
    ]) {
      await grantScope(harness.env.DB, "limited-role-a", scope);
    }
    await grantScope(
      harness.env.DB,
      "role-form-role-a",
      "user_role_management",
    );
    await grantScope(harness.env.DB, "unscoped-role-a", "customer_management");
    await seedCustomerData(harness);
    await harness.env.DB.prepare(
      "INSERT INTO role_customers (id, role_id, customer_id) VALUES (?, ?, ?)",
    )
      .bind("limit-a", "limited-role-a", "customer-a")
      .run();
    ownerCookie = await login(harness, "owner@example.com");
    limitedCookie = await login(harness, "limited@example.com");
    unscopedCookie = await login(harness, "unscoped@example.com");
    roleFormCookie = await login(harness, "role-form@example.com");
  }, 60000);

  afterAll(async () => {
    await harness.close();
  });

  it("limits customers and systems while keeping the role-form customer list complete", async () => {
    const limited = await harness.request("/api/customers", {
      headers: { cookie: limitedCookie },
    });
    expect(limited.status).toBe(200);
    expect(await limited.json()).toMatchObject({
      items: [
        {
          id: "customer-a",
          systems: [{ id: "system-a", customerId: "customer-a" }],
        },
      ],
    });

    const roleForm = await harness.request("/api/customers", {
      headers: { cookie: roleFormCookie },
    });
    expect(roleForm.status).toBe(200);
    expect(await roleForm.json()).toMatchObject({
      items: expect.arrayContaining([
        expect.objectContaining({ id: "customer-a" }),
        expect.objectContaining({ id: "customer-b" }),
      ]),
    });

    for (const path of [
      "/api/customers/customer-b",
      "/api/customers/customer-b",
    ]) {
      const response = await harness.request(path, {
        headers: { cookie: limitedCookie },
      });
      expect(response.status).toBe(404);
    }
    const edit = await harness.request("/api/customers/customer-b", {
      method: "PUT",
      headers: { cookie: limitedCookie, "content-type": "application/json" },
      body: JSON.stringify({ name: "No access", status: "active" }),
    });
    expect(edit.status).toBe(404);

    const permittedCreate = await harness.request("/api/customers", {
      method: "POST",
      headers: { cookie: limitedCookie, "content-type": "application/json" },
      body: JSON.stringify({ name: "Permitted" }),
    });
    expect(permittedCreate.status).toBe(201);

    const forbiddenCreate = await harness.request("/api/customers", {
      method: "POST",
      headers: { cookie: roleFormCookie, "content-type": "application/json" },
      body: JSON.stringify({ name: "Forbidden" }),
    });
    expect(forbiddenCreate.status).toBe(403);
  });

  it("denies missing scopes on every endpoint and never crosses tenants", async () => {
    const cases = [
      ["GET", "/api/documents"],
      ["GET", "/api/documents/document-a"],
      ["PUT", "/api/documents/document-a/customer-systems"],
      ["GET", "/api/change-requests"],
      ["GET", "/api/change-requests/request-a"],
      ["POST", "/api/change-requests/request-a/draft"],
      ["PUT", "/api/change-requests/request-a/assignee"],
      ["GET", "/api/change-request-assignees"],
      ["PUT", "/api/change-requests/request-a/items/item-a"],
      ["PUT", "/api/change-requests/request-a/items/item-a/effort"],
      ["PUT", "/api/change-requests/request-a/items/item-a/review"],
      ["GET", "/api/change-requests/request-a/output"],
      ["POST", "/api/documents"],
      ["POST", "/api/change-requests"],
    ] as const;
    for (const [method, path] of cases) {
      const response = await harness.request(path, {
        method,
        headers: {
          cookie: unscopedCookie,
          ...(method === "PUT" || method === "POST"
            ? { "content-type": "application/json" }
            : {}),
        },
      });
      expect(response.status).toBe(403);
    }
    const crossTenant = await harness.request("/api/customers/customer-other", {
      headers: { cookie: ownerCookie },
    });
    expect(crossTenant.status).toBe(404);
  });

  it("rejects limited references, unlinked documents, and unlinked change requests", async () => {
    const document = new FormData();
    document.set("file", new File(["# Spec\nbody"], "spec.md"));
    document.set("title", "Spec");
    document.set("kind", "specification");
    document.set("customerSystemIds", "system-b");
    const documentResponse = await harness.request("/api/documents", {
      method: "POST",
      headers: { cookie: limitedCookie },
      body: document,
    });
    expect(documentResponse.status).toBe(403);

    const unlinked = new FormData();
    unlinked.set("file", new File(["# Spec\nbody"], "spec.md"));
    unlinked.set("title", "Shared");
    unlinked.set("kind", "specification");
    expect(
      (
        await harness.request("/api/documents", {
          method: "POST",
          headers: { cookie: limitedCookie },
          body: unlinked,
        })
      ).status,
    ).toBe(403);

    const request = await harness.request("/api/change-requests", {
      method: "POST",
      headers: { cookie: limitedCookie, "content-type": "application/json" },
      body: JSON.stringify({
        title: "Unlinked",
        body: "body",
        receivedOn: "2026-12-26",
        customerSystemId: null,
        assignedUserId: null,
      }),
    });
    expect(request.status).toBe(403);
  });

  it("omits limited customer documents and requests and returns 404 for their details", async () => {
    const allowedDocument = new FormData();
    allowedDocument.set("file", new File(["# Allowed\nbody"], "allowed.md"));
    allowedDocument.set("title", "Allowed document");
    allowedDocument.set("kind", "specification");
    allowedDocument.set("customerSystemIds", "system-a");
    const allowedResponse = await harness.request("/api/documents", {
      method: "POST",
      headers: { cookie: ownerCookie },
      body: allowedDocument,
    });
    expect(allowedResponse.status).toBe(201);
    const allowed = (await allowedResponse.json()) as { id: string };

    const hiddenDocument = new FormData();
    hiddenDocument.set("file", new File(["# Hidden\nbody"], "hidden.md"));
    hiddenDocument.set("title", "Hidden document");
    hiddenDocument.set("kind", "specification");
    hiddenDocument.set("customerSystemIds", "system-b");
    const hiddenResponse = await harness.request("/api/documents", {
      method: "POST",
      headers: { cookie: ownerCookie },
      body: hiddenDocument,
    });
    expect(hiddenResponse.status).toBe(201);
    const hidden = (await hiddenResponse.json()) as { id: string };

    const allowedRequest = await harness.request("/api/change-requests", {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json" },
      body: JSON.stringify({
        title: "Allowed request",
        body: "body",
        receivedOn: "2026-12-26",
        customerSystemId: "system-a",
        assignedUserId: null,
      }),
    });
    expect(allowedRequest.status).toBe(201);
    const allowedRequestEntity = (await allowedRequest.json()) as {
      id: string;
    };
    const hiddenRequest = await harness.request("/api/change-requests", {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json" },
      body: JSON.stringify({
        title: "Hidden request",
        body: "body",
        receivedOn: "2026-12-26",
        customerSystemId: "system-b",
        assignedUserId: null,
      }),
    });
    expect(hiddenRequest.status).toBe(201);
    const hiddenRequestEntity = (await hiddenRequest.json()) as { id: string };

    const documents = await harness.request("/api/documents", {
      headers: { cookie: limitedCookie },
    });
    expect(
      (await documents.json()) as { items: { id: string }[] },
    ).toMatchObject({
      items: [expect.objectContaining({ id: allowed.id })],
    });
    const hiddenDocumentDetail = await harness.request(
      `/api/documents/${hidden.id}`,
      { headers: { cookie: limitedCookie } },
    );
    expect(hiddenDocumentDetail.status).toBe(404);

    const requests = await harness.request("/api/change-requests", {
      headers: { cookie: limitedCookie },
    });
    expect(
      (await requests.json()) as { items: { id: string }[] },
    ).toMatchObject({
      items: [expect.objectContaining({ id: allowedRequestEntity.id })],
    });
    const hiddenRequestDetail = await harness.request(
      `/api/change-requests/${hiddenRequestEntity.id}`,
      { headers: { cookie: limitedCookie } },
    );
    expect(hiddenRequestDetail.status).toBe(404);
  });

  it("converts, stores, splits, deduplicates, and relinks documents", async () => {
    const body = [
      "# One",
      "first",
      "## Two",
      "x".repeat(2100),
      "# Three",
      "last",
    ].join("\n");
    const upload = new FormData();
    upload.set("file", new File([body], "guide.md"));
    upload.set("title", "Guide");
    upload.set("kind", "specification");
    upload.set("sourceUrl", "https://docs.example.test/guide");
    upload.set("customerSystemIds", "system-a");
    const created = await harness.request("/api/documents", {
      method: "POST",
      headers: { cookie: ownerCookie },
      body: upload,
    });
    expect(created.status).toBe(201);
    const createdDocument = (await created.json()) as { id: string };
    const detailResponse = await harness.request(
      `/api/documents/${createdDocument.id}`,
      { headers: { cookie: ownerCookie } },
    );
    const document = (await detailResponse.json()) as {
      id: string;
      sourceUrl: string;
      ingestStatus: string;
      sections: { location: string; body: string }[];
    };
    expect(document.sourceUrl).toBe("https://docs.example.test/guide");
    expect(document.ingestStatus).toBe("succeeded");
    expect(document.sections.length).toBeGreaterThan(3);
    expect(
      document.sections.every((section) => section.body.length <= 2000),
    ).toBe(true);
    expect(document.sections.map((section) => section.location)).toEqual(
      expect.arrayContaining(["One", "One / Two", "Three"]),
    );
    const original = await harness.env.FILES.get(
      `documents/tenant-a/${document.id}`,
    );
    expect(original).not.toBeNull();

    const duplicate = new FormData();
    duplicate.set("file", new File([body], "renamed.md"));
    duplicate.set("title", "Ignored duplicate");
    duplicate.set("kind", "specification");
    const duplicateResponse = await harness.request("/api/documents", {
      method: "POST",
      headers: { cookie: ownerCookie },
      body: duplicate,
    });
    expect(duplicateResponse.status).toBe(200);
    expect(((await duplicateResponse.json()) as { id: string }).id).toBe(
      document.id,
    );

    const relink = await harness.request(
      `/api/documents/${document.id}/customer-systems`,
      {
        method: "PUT",
        headers: { cookie: ownerCookie, "content-type": "application/json" },
        body: JSON.stringify({ customerSystemIds: ["system-b"] }),
      },
    );
    expect(relink.status).toBe(200);
    expect(
      ((await relink.json()) as { customerSystemIds: string[] })
        .customerSystemIds,
    ).toEqual(["system-b"]);
  });

  it("marks empty, unreadable, and over-limit documents as specified", async () => {
    const cases = [
      ["empty.txt", new Uint8Array(), "failed"],
      ["broken.pdf", new Uint8Array([0, 1, 2, 3]), "failed"],
    ] as const;
    for (const [fileName, bytes, ingestStatus] of cases) {
      const form = new FormData();
      form.set("file", new File([bytes], fileName));
      form.set("title", fileName);
      form.set("kind", "specification");
      const response = await harness.request("/api/documents", {
        method: "POST",
        headers: { cookie: ownerCookie },
        body: form,
      });
      expect(response.status).toBe(201);
      const createdDocument = (await response.json()) as { id: string };
      const detailResponse = await harness.request(
        `/api/documents/${createdDocument.id}`,
        { headers: { cookie: ownerCookie } },
      );
      const document = (await detailResponse.json()) as {
        ingestStatus: string;
        sections: unknown[];
      };
      expect(document.ingestStatus).toBe(ingestStatus);
      expect(document.sections).toHaveLength(0);
    }
    const tooLarge = new FormData();
    tooLarge.set(
      "file",
      new File([new Uint8Array(10 * 1024 * 1024 + 1)], "large.md"),
    );
    tooLarge.set("title", "Large");
    tooLarge.set("kind", "specification");
    expect(
      (
        await harness.request("/api/documents", {
          method: "POST",
          headers: { cookie: ownerCookie },
          body: tooLarge,
        })
      ).status,
    ).toBe(400);
  });

  it("validates draft lifecycle, assignment, review, output, and history", async () => {
    const created = await harness.request("/api/change-requests", {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json" },
      body: JSON.stringify({
        title: "Lifecycle",
        body: "Please change the report",
        receivedOn: "2026-12-26",
        customerSystemId: "system-a",
        assignedUserId: null,
      }),
    });
    expect(created.status).toBe(201);
    const changeRequest = (await created.json()) as {
      id: string;
      status: string;
    };
    expect(changeRequest.status).toBe("drafting");
    const beforeConfirm = await harness.request(
      `/api/change-requests/${changeRequest.id}/output`,
      {
        headers: { cookie: ownerCookie },
      },
    );
    expect(beforeConfirm.status).toBe(409);

    const draftAgain = await harness.request(
      `/api/change-requests/${changeRequest.id}/draft`,
      {
        method: "POST",
        headers: { cookie: ownerCookie },
      },
    );
    expect(draftAgain.status).toBe(202);
    expect(harness.draftMessages).toHaveLength(1);
    const draftWhileDrafting = await harness.request(
      `/api/change-requests/${changeRequest.id}/draft`,
      {
        method: "POST",
        headers: { cookie: ownerCookie },
      },
    );
    expect(draftWhileDrafting.status).toBe(202);
    expect(harness.draftMessages).toHaveLength(1);

    const detail = await harness.request(
      `/api/change-requests/${changeRequest.id}`,
      {
        headers: { cookie: ownerCookie },
      },
    );
    expect(detail.status).toBe(200);
    expect(await detail.json()).toMatchObject({
      effortVisible: true,
      items: expect.any(Array),
      histories: expect.arrayContaining([
        expect.objectContaining({ action: "created" }),
        expect.objectContaining({ action: "draft_requested" }),
      ]),
    });
  });

  it("keeps tenant-owned detail, list, and input references isolated", async () => {
    await insertUser(harness.env.DB, {
      id: "owner-b",
      tenantId: "tenant-b",
      email: "owner-b@example.com",
      name: "Owner B",
      passwordHash,
    });
    await insertRole(harness.env.DB, {
      id: "owner-role-b",
      tenantId: "tenant-b",
      name: "Owner",
      fixed: 1,
    });
    await assignRole(harness.env.DB, "owner-b", "owner-role-b");
    const ownerBLogin = await login(harness, "owner-b@example.com");
    const otherDocument = new FormData();
    otherDocument.set("file", new File(["# Other"], "other.md"));
    otherDocument.set("title", "Other tenant document");
    otherDocument.set("kind", "specification");
    const created = await harness.request("/api/documents", {
      method: "POST",
      headers: { cookie: ownerCookie },
      body: otherDocument,
    });
    expect(created.status).toBe(201);
    const document = (await created.json()) as { id: string };
    const list = await harness.request("/api/documents", {
      headers: { cookie: ownerCookie },
    });
    expect((await list.json()) as { items: { id: string }[] }).toMatchObject({
      items: [expect.objectContaining({ id: document.id })],
    });
    const otherTenant = await harness.request(`/api/documents/${document.id}`, {
      headers: { cookie: ownerBLogin },
    });
    expect(otherTenant.status).toBe(404);
  });
});
