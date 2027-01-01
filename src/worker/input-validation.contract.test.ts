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

describe("input validation contract", { timeout: 60000 }, () => {
  let harness: TestHarness;
  let ownerCookie: string;

  beforeAll(async () => {
    harness = await createTestHarness();
  }, 60000);

  beforeEach(async () => {
    await harness.reset();
    await insertTenant(harness.env.DB, "tenant-a", "Tenant A");
    await insertUser(harness.env.DB, {
      id: "owner-a",
      tenantId: "tenant-a",
      email: "owner@example.com",
      name: "Owner A",
      passwordHash: await hashPassword(password),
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
    expect(login.status).toBe(200);
    ownerCookie = login.headers.get("set-cookie")?.split(";", 1)[0] ?? "";
  }, 60000);

  afterAll(async () => {
    await harness.close();
  });

  it("rejects blank customer names with 400 and accepts a named customer", async () => {
    const post = (name: string) =>
      harness.request("/api/customers", {
        method: "POST",
        headers: { cookie: ownerCookie, "content-type": "application/json" },
        body: JSON.stringify({ name, status: "active" }),
      });

    expect((await post("  \t")).status).toBe(400);
    expect((await post("Named Customer")).status).toBe(201);
  });

  it("rejects a customer name over 200 characters with 400 naming the field and limit, and accepts exactly 200", async () => {
    const post = (name: string) =>
      harness.request("/api/customers", {
        method: "POST",
        headers: { cookie: ownerCookie, "content-type": "application/json" },
        body: JSON.stringify({ name, status: "active" }),
      });

    const rejected = await post("a".repeat(201));
    expect(rejected.status).toBe(400);
    expect(await rejected.text()).toContain("顧客名は200文字以内");
    expect((await post("a".repeat(200))).status).toBe(201);
  });

  it("rejects a change request body over 50,000 characters with 400 and accepts exactly 50,000", async () => {
    const post = (body: string) =>
      harness.request("/api/change-requests", {
        method: "POST",
        headers: { cookie: ownerCookie, "content-type": "application/json" },
        body: JSON.stringify({
          title: "Title",
          body,
          receivedOn: "2026-05-01",
          customerSystemId: null,
          assignedUserId: null,
        }),
      });

    const rejected = await post("あ".repeat(50001));
    expect(rejected.status).toBe(400);
    expect(await rejected.text()).toContain("本文は50000文字以内");
    expect((await post("あ".repeat(50000))).status).toBe(201);
  });

  it("rejects a receivedOn date that does not exist with 400", async () => {
    for (const receivedOn of ["2026-02-31", "2026-13-45"]) {
      const response = await harness.request("/api/change-requests", {
        method: "POST",
        headers: { cookie: ownerCookie, "content-type": "application/json" },
        body: JSON.stringify({
          title: "Title",
          body: "Body",
          receivedOn,
          customerSystemId: null,
          assignedUserId: null,
        }),
      });
      expect(response.status).toBe(400);
    }
  });

  it("rejects a document upload without a kind with 400, not 500", async () => {
    const document = new FormData();
    document.set("file", new File(["# Spec\nbody"], "spec.md"));
    document.set("title", "Spec");
    const response = await harness.request("/api/documents", {
      method: "POST",
      headers: { cookie: ownerCookie },
      body: document,
    });
    expect(response.status).toBe(400);
  });
});
