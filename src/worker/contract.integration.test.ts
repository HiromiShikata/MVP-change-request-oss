import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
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

async function seedTenant(
  harness: TestHarness,
  passwordHash: string,
): Promise<void> {
  await insertTenant(harness.env.DB, "tenant-a", "Tenant A");
  await insertTenant(harness.env.DB, "tenant-b", "Tenant B");
  await insertUser(harness.env.DB, {
    id: "owner-a",
    tenantId: "tenant-a",
    email: "OWNER@EXAMPLE.COM",
    name: "Owner A",
    passwordHash,
  });
  await insertUser(harness.env.DB, {
    id: "manager-a",
    tenantId: "tenant-a",
    email: "manager@example.com",
    name: "Manager A",
    passwordHash,
  });
  await insertUser(harness.env.DB, {
    id: "plain-a",
    tenantId: "tenant-a",
    email: "plain@example.com",
    name: "Plain A",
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
    id: "super-admin",
    tenantId: null,
    email: "super@example.com",
    name: "Super Admin",
    passwordHash,
    isSuperAdmin: 1,
  });
  await insertRole(harness.env.DB, {
    id: "owner-role-a",
    tenantId: "tenant-a",
    name: "Owner",
    fixed: 1,
  });
  await insertRole(harness.env.DB, {
    id: "manager-role-a",
    tenantId: "tenant-a",
    name: "Manager",
  });
  await assignRole(harness.env.DB, "owner-a", "owner-role-a");
  await assignRole(harness.env.DB, "manager-a", "manager-role-a");
  await grantScope(harness.env.DB, "manager-role-a", "user_role_management");
  await harness.env.DB.prepare(
    "INSERT INTO organizations (id, tenant_id, name, code, created_at) VALUES (?, ?, ?, ?, ?), (?, ?, ?, ?, ?)",
  )
    .bind(
      "org-a1",
      "tenant-a",
      "A One",
      "A1",
      new Date().toISOString(),
      "org-a2",
      "tenant-a",
      "A Two",
      "A2",
      new Date().toISOString(),
    )
    .run();
  await harness.env.DB.prepare(
    "INSERT INTO user_organizations (id, user_id, organization_id, is_primary) VALUES (?, ?, ?, ?), (?, ?, ?, ?)",
  )
    .bind(
      "membership-plain",
      "plain-a",
      "org-a1",
      1,
      "membership-manager",
      "manager-a",
      "org-a2",
      1,
    )
    .run();
  await harness.env.DB.prepare(
    "INSERT INTO user_viewable_organizations (id, user_id, organization_id) VALUES (?, ?, ?)",
  )
    .bind("view-manager", "manager-a", "org-a1")
    .run();
}

async function login(harness: TestHarness, email: string): Promise<string> {
  const response = await harness.request("/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  expect(response.status).toBe(200);
  const cookie = response.headers.get("set-cookie");
  expect(cookie).toMatch(/^session=[^;]+;/);
  if (!cookie) {
    throw new Error("session cookie missing");
  }
  return cookie.split(";", 1)[0];
}

function jsonRequest(
  _path: string,
  method: string,
  body: unknown,
  cookie?: string,
  origin?: string,
): RequestInit {
  return {
    method,
    headers: {
      "content-type": "application/json",
      ...(cookie ? { cookie } : {}),
      ...(origin ? { origin } : {}),
    },
    body: JSON.stringify(body),
  };
}

describe("Unit A HTTP contract", () => {
  let harness: TestHarness;
  let passwordHash: string;

  beforeAll(async () => {
    harness = await createTestHarness();
    passwordHash = await hashPassword(password);
  }, 60000);

  beforeEach(async () => {
    await harness.reset();
    await seedTenant(harness, passwordHash);
  }, 60000);

  afterAll(async () => {
    await harness.close();
  });

  it("returns health JSON and delegates non-API paths to ASSETS", async () => {
    const health = await harness.request("/api/health");

    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ status: "ok" });
    const asset = await harness.request("/login");
    expect(asset.status).toBe(200);
  });

  it("normalizes login email, exposes the Owner permissions, and manages the session cookie", async () => {
    const cookie = await login(harness, "owner@example.com");
    const session = await harness.request("/api/auth/session", {
      headers: { cookie },
    });
    const me = await session.json();

    expect(me).toMatchObject({
      email: "owner@example.com",
      tenantId: "tenant-a",
      tenantName: "Tenant A",
      isSuperAdmin: false,
      isOwner: true,
    });
    expect(me.permissions).toEqual(
      expect.arrayContaining([
        "change_request_intake",
        "draft_review",
        "estimate_management",
        "document_management",
        "customer_management",
        "user_role_management",
        "tenant_settings",
      ]),
    );
    const logout = await harness.request("/api/auth/logout", {
      method: "POST",
      headers: { cookie },
    });
    expect(logout.status).toBe(204);
    expect(
      (await harness.request("/api/auth/session", { headers: { cookie } }))
        .status,
    ).toBe(401);
  });

  it.each([
    ["unknown@example.com", password],
    ["owner@example.com", "wrong-password"],
  ])(
    "rejects invalid login credentials for %s",
    async (email, attemptedPassword) => {
      const response = await harness.request("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password: attemptedPassword }),
      });

      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: expect.any(String) });
    },
  );

  it("requires a session and blocks cross-origin mutations", async () => {
    const unauthenticated = await harness.request("/api/users");
    expect(unauthenticated.status).toBe(401);
    const cookie = await login(harness, "owner@example.com");
    const csrf = await harness.request(
      "/api/profile",
      jsonRequest(
        "/api/profile",
        "PUT",
        { name: "Changed" },
        cookie,
        "http://evil.example",
      ),
    );
    expect(csrf.status).toBe(403);
  });

  it("implements password reset without account enumeration and invalidates all sessions", async () => {
    const firstCookie = await login(harness, "owner@example.com");
    const secondCookie = await login(harness, "owner@example.com");
    const output: string[] = [];
    const logSpy = vi
      .spyOn(console, "log")
      .mockImplementation((value: string) => output.push(value));
    const reset = await harness.request(
      "/api/auth/password-reset",
      jsonRequest("/api/auth/password-reset", "POST", {
        email: "owner@example.com",
      }),
    );
    expect(reset.status).toBe(202);
    expect(output).toHaveLength(1);
    const token = output[0].match(/\/password-reset\/([^\s]+)$/)?.[1];
    expect(token).toBeTruthy();
    const confirm = await harness.request(
      "/api/auth/password-reset/confirm",
      jsonRequest("/api/auth/password-reset/confirm", "POST", {
        token,
        password: "New-pass-123",
      }),
    );
    expect(confirm.status).toBe(204);
    expect(
      (
        await harness.request("/api/auth/session", {
          headers: { cookie: firstCookie },
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await harness.request("/api/auth/session", {
          headers: { cookie: secondCookie },
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await harness.request(
          "/api/auth/password-reset/confirm",
          jsonRequest("/api/auth/password-reset/confirm", "POST", {
            token,
            password: "New-pass-123",
          }),
        )
      ).status,
    ).toBe(400);
    logSpy.mockRestore();
  });

  it("accepts invitations only with consent and notifies the inviter", async () => {
    const cookie = await login(harness, "owner@example.com");
    const output: string[] = [];
    const logSpy = vi
      .spyOn(console, "log")
      .mockImplementation((value: string) => output.push(value));
    const invitation = await harness.request(
      "/api/users/invitations",
      jsonRequest(
        "/api/users/invitations",
        "POST",
        {
          email: "new@example.com",
          name: "New User",
          roleIds: [],
          organizationIds: [],
        },
        cookie,
      ),
    );
    expect(invitation.status).toBe(201);
    const token = output[0].match(/\/invitations\/([^\s]+)$/)?.[1];
    expect(token).toBeTruthy();
    expect((await harness.request(`/api/invitations/${token}`)).status).toBe(
      200,
    );
    const noConsent = await harness.request(
      `/api/invitations/${token}/accept`,
      jsonRequest(`/api/invitations/${token}/accept`, "POST", {
        name: "New User",
        password,
        agreedToPrivacyPolicy: false,
      }),
    );
    expect(noConsent.status).toBe(400);
    const accepted = await harness.request(
      `/api/invitations/${token}/accept`,
      jsonRequest(`/api/invitations/${token}/accept`, "POST", {
        name: "New User",
        password,
        agreedToPrivacyPolicy: true,
      }),
    );
    expect(accepted.status).toBe(200);
    expect(
      (
        await harness.env.DB.prepare(
          "SELECT COUNT(*) AS count FROM user_notifications WHERE user_id = 'owner-a'",
        ).first<{ count: number }>()
      ).count,
    ).toBe(1);
    logSpy.mockRestore();
  });

  it.each([
    [
      "SuperAdmin",
      "super@example.com",
      [
        ["super@example.com", "/api/organizations", 403],
        ["super@example.com", "/api/users", 403],
        ["super@example.com", "/api/roles", 403],
        ["super@example.com", "/api/permission-scopes", 403],
        ["super@example.com", "/api/customers", 403],
        ["super@example.com", "/api/settings", 403],
        ["super@example.com", "/api/admin/tenants", 200],
      ],
    ],
    [
      "Owner",
      "owner@example.com",
      [
        ["owner@example.com", "/api/organizations", 200],
        ["owner@example.com", "/api/users", 200],
        ["owner@example.com", "/api/roles", 200],
        ["owner@example.com", "/api/permission-scopes", 200],
        ["owner@example.com", "/api/customers", 200],
        ["owner@example.com", "/api/settings", 200],
        ["owner@example.com", "/api/admin/tenants", 403],
      ],
    ],
    [
      "scoped role",
      "manager@example.com",
      [
        ["manager@example.com", "/api/organizations", 200],
        ["manager@example.com", "/api/users", 200],
        ["manager@example.com", "/api/roles", 200],
        ["manager@example.com", "/api/permission-scopes", 200],
        ["manager@example.com", "/api/customers", 200],
        ["manager@example.com", "/api/settings", 403],
        ["manager@example.com", "/api/admin/tenants", 403],
      ],
    ],
    [
      "plain user",
      "plain@example.com",
      [
        ["plain@example.com", "/api/organizations", 403],
        ["plain@example.com", "/api/users", 403],
        ["plain@example.com", "/api/roles", 403],
        ["plain@example.com", "/api/permission-scopes", 403],
        ["plain@example.com", "/api/customers", 403],
        ["plain@example.com", "/api/settings", 403],
        ["plain@example.com", "/api/admin/tenants", 403],
      ],
    ],
    [
      "anonymous user",
      undefined,
      [
        [undefined, "/api/organizations", 401],
        [undefined, "/api/users", 401],
        [undefined, "/api/roles", 401],
        [undefined, "/api/permission-scopes", 401],
        [undefined, "/api/customers", 401],
        [undefined, "/api/settings", 401],
        [undefined, "/api/admin/tenants", 401],
      ],
    ],
  ] as const)(
    "applies the authorization matrix to %s",
    async (_actor, email, cases) => {
      const cookie = email ? await login(harness, email) : undefined;
      for (const [caseEmail, path, status] of cases) {
        const response = await harness.request(
          path,
          cookie ? { headers: { cookie } } : undefined,
        );
        expect(response.status, `${caseEmail ?? "anonymous"} ${path}`).toBe(
          status,
        );
      }
    },
  );

  it("keeps tenant data isolated and limits non-Owner visibility to viewable organizations", async () => {
    const managerCookie = await login(harness, "manager@example.com");
    const users = await harness.json("/api/users", {
      headers: { cookie: managerCookie },
    });
    expect(users.items.map((user: { id: string }) => user.id)).toEqual(
      expect.arrayContaining(["manager-a", "plain-a"]),
    );
    expect(users.items.map((user: { id: string }) => user.id)).not.toContain(
      "owner-b",
    );
    const organizations = await harness.json("/api/organizations", {
      headers: { cookie: managerCookie },
    });
    expect(organizations.items).toEqual([
      { id: "org-a1", name: "A One", code: "A1" },
    ]);
    expect(
      (
        await harness.request("/api/users/owner-b", {
          headers: { cookie: managerCookie },
        })
      ).status,
    ).toBe(404);
    const ownerCookie = await login(harness, "owner@example.com");
    expect(
      (
        await harness.request("/api/users/owner-b", {
          headers: { cookie: ownerCookie },
        })
      ).status,
    ).toBe(404);
  });

  it("supports organization CRUD and rejects duplicate codes", async () => {
    const cookie = await login(harness, "owner@example.com");
    const duplicate = await harness.request(
      "/api/organizations",
      jsonRequest(
        "/api/organizations",
        "POST",
        { name: "Duplicate", code: "A1" },
        cookie,
      ),
    );
    expect(duplicate.status).toBe(409);
    const created = await harness.request(
      "/api/organizations",
      jsonRequest(
        "/api/organizations",
        "POST",
        { name: "A Three", code: "A3" },
        cookie,
      ),
    );
    expect(created.status).toBe(201);
    const id = (await created.json()).id;
    expect(
      (
        await harness.request(
          `/api/organizations/${id}`,
          jsonRequest(
            `/api/organizations/${id}`,
            "PUT",
            { name: "A Three Updated", code: "A3" },
            cookie,
          ),
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await harness.request(`/api/organizations/${id}`, {
          method: "DELETE",
          headers: { cookie },
        })
      ).status,
    ).toBe(204);
  });

  it("protects fixed Owner roles and enforces privilege and last-owner rules", async () => {
    const managerCookie = await login(harness, "manager@example.com");
    const fixedUpdate = await harness.request(
      "/api/roles/owner-role-a",
      jsonRequest(
        "/api/roles/owner-role-a",
        "PUT",
        { name: "Renamed", permissionCodes: [], customerIds: [] },
        managerCookie,
      ),
    );
    expect(fixedUpdate.status).toBe(409);
    const grantOwner = await harness.request(
      "/api/users/plain-a",
      jsonRequest(
        "/api/users/plain-a",
        "PUT",
        {
          name: "Plain A",
          status: "active",
          roleIds: ["owner-role-a"],
          organizationIds: [],
          viewableOrganizationIds: [],
        },
        managerCookie,
      ),
    );
    expect(grantOwner.status).toBe(403);
    const ownerCookie = await login(harness, "owner@example.com");
    const lastOwner = await harness.request(
      "/api/users/owner-a",
      jsonRequest(
        "/api/users/owner-a",
        "PUT",
        {
          name: "Owner A",
          status: "suspended",
          roleIds: [],
          organizationIds: [],
          viewableOrganizationIds: [],
        },
        ownerCookie,
      ),
    );
    expect(lastOwner.status).toBe(409);
  });

  it("allows role management only to Owners and creates roles with scopes and customers", async () => {
    const managerCookie = await login(harness, "manager@example.com");
    expect(
      (
        await harness.request(
          "/api/roles",
          jsonRequest(
            "/api/roles",
            "POST",
            { name: "Nope", permissionCodes: [], customerIds: [] },
            managerCookie,
          ),
        )
      ).status,
    ).toBe(403);
    const ownerCookie = await login(harness, "owner@example.com");
    const created = await harness.request(
      "/api/roles",
      jsonRequest(
        "/api/roles",
        "POST",
        {
          name: "Reviewer",
          permissionCodes: ["draft_review"],
          customerIds: [],
        },
        ownerCookie,
      ),
    );
    expect(created.status).toBe(201);
    expect(await created.json()).toMatchObject({
      name: "Reviewer",
      fixed: 0,
      permissionCodes: ["draft_review"],
      customerIds: [],
    });
  });

  it("supports settings, profile, notifications, and customer reads with their authorization", async () => {
    const ownerCookie = await login(harness, "owner@example.com");
    const settings = await harness.request(
      "/api/settings",
      jsonRequest(
        "/api/settings",
        "PUT",
        { name: "Tenant A Updated", aiModel: null, monthlyUsageLimit: 100 },
        ownerCookie,
      ),
    );
    expect(settings.status).toBe(200);
    expect(await settings.json()).toEqual({
      name: "Tenant A Updated",
      aiModel: null,
      monthlyUsageLimit: 100,
    });
    expect(
      (
        await harness.request(
          "/api/profile",
          jsonRequest(
            "/api/profile",
            "PUT",
            { name: "Updated Owner" },
            ownerCookie,
          ),
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await harness.request(
          "/api/profile/password",
          jsonRequest(
            "/api/profile/password",
            "PUT",
            { currentPassword: password, newPassword: "Another-123" },
            ownerCookie,
          ),
        )
      ).status,
    ).toBe(204);
    expect(
      (
        await harness.request("/api/notifications", {
          headers: { cookie: ownerCookie },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await harness.request("/api/customers", {
          headers: { cookie: ownerCookie },
        })
      ).status,
    ).toBe(200);
  });

  it.each([
    ["organizations", "code,name\nD1,Development\n", "utf8"],
    ["organizations", "\ufeffcode,name\nD2,Design\n", "bom"],
    [
      "users",
      "email,name,organization_code\nimported@example.com,Imported,A1\n",
      "users",
    ],
  ])("imports valid %s CSV files idempotently", async (kind, csv, variant) => {
    const cookie = await login(harness, "owner@example.com");
    const form = new FormData();
    form.append(
      "file",
      new File([csv], `${variant}.csv`, { type: "text/csv" }),
    );
    const first = await harness.request(`/api/imports/${kind}`, {
      method: "POST",
      headers: { cookie },
      body: form,
    });
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({
      status: "imported",
      created: 1,
      updated: 0,
    });
    const secondForm = new FormData();
    secondForm.append(
      "file",
      new File([csv], `${variant}.csv`, { type: "text/csv" }),
    );
    const second = await harness.request(`/api/imports/${kind}`, {
      method: "POST",
      headers: { cookie },
      body: secondForm,
    });
    expect(second.status).toBe(200);
    expect(await second.json()).toMatchObject({
      status: "already_imported",
      created: 0,
      updated: 0,
    });
    expect(
      (
        await harness.env.DB.prepare(
          "SELECT COUNT(*) AS count FROM file_imports WHERE tenant_id = 'tenant-a'",
        ).first<{ count: number }>()
      ).count,
    ).toBe(1);
  });

  it("rejects users with an unknown organization code without inserting them", async () => {
    const cookie = await login(harness, "owner@example.com");
    const form = new FormData();
    form.append(
      "file",
      new File(
        ["email,name,organization_code\nunknown@example.com,Unknown,D1\n"],
        "unknown-organization.csv",
        { type: "text/csv" },
      ),
    );
    const response = await harness.request("/api/imports/users", {
      method: "POST",
      headers: { cookie },
      body: form,
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ rows: [{ line: 2 }] });
    expect(
      (
        await harness.env.DB.prepare(
          "SELECT COUNT(*) AS count FROM users WHERE email = 'unknown@example.com'",
        ).first<{ count: number }>()
      ).count,
    ).toBe(0);
  });

  it("rejects invalid imports atomically and never mails imported users", async () => {
    const cookie = await login(harness, "owner@example.com");
    const output: string[] = [];
    const logSpy = vi
      .spyOn(console, "log")
      .mockImplementation((value: string) => output.push(value));
    const form = new FormData();
    form.append(
      "file",
      new File(["email,wrong\ninvalid,Row\n"], "invalid.csv", {
        type: "text/csv",
      }),
    );
    const response = await harness.request("/api/imports/users", {
      method: "POST",
      headers: { cookie },
      body: form,
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: expect.any(String),
      rows: [{ line: 1 }, { line: 2 }],
    });
    expect(
      (
        await harness.env.DB.prepare(
          "SELECT COUNT(*) AS count FROM users WHERE email = 'invalid'",
        ).first<{ count: number }>()
      ).count,
    ).toBe(0);
    expect(output).toEqual([]);
    logSpy.mockRestore();
  });

  it("creates SuperAdmin tenants and allows only SuperAdmin tenant administration", async () => {
    const superCookie = await login(harness, "super@example.com");
    const output: string[] = [];
    const logSpy = vi
      .spyOn(console, "log")
      .mockImplementation((value: string) => output.push(value));
    const created = await harness.request(
      "/api/admin/tenants",
      jsonRequest(
        "/api/admin/tenants",
        "POST",
        {
          name: "Tenant C",
          ownerName: "Owner C",
          ownerEmail: "owner-c@example.com",
        },
        superCookie,
      ),
    );
    expect(created.status).toBe(201);
    expect(output[0]).toContain("owner-c@example.com");
    const tenantId = (await created.json()).id;
    expect(
      (
        await harness.request(
          `/api/admin/tenants/${tenantId}/status`,
          jsonRequest(
            `/api/admin/tenants/${tenantId}/status`,
            "PUT",
            { status: "suspended" },
            superCookie,
          ),
        )
      ).status,
    ).toBe(200);
    const ownerCookie = await login(harness, "owner@example.com");
    expect(
      (
        await harness.request("/api/admin/tenants", {
          headers: { cookie: ownerCookie },
        })
      ).status,
    ).toBe(403);
    logSpy.mockRestore();
  });

  it("rejects suspended users and tenants through both login and existing sessions", async () => {
    const cookie = await login(harness, "owner@example.com");
    await harness.env.DB.prepare(
      "UPDATE users SET status = 'suspended' WHERE id = 'owner-a'",
    ).run();
    expect(
      (
        await harness.request(
          "/api/auth/login",
          jsonRequest(
            "/api/auth/login",
            "POST",
            { email: "owner@example.com", password },
            undefined,
          ),
        )
      ).status,
    ).toBe(401);
    expect(
      (await harness.request("/api/auth/session", { headers: { cookie } }))
        .status,
    ).toBe(401);
    await harness.env.DB.prepare(
      "UPDATE users SET status = 'active' WHERE id = 'owner-a'",
    ).run();
    await harness.env.DB.prepare(
      "UPDATE tenants SET status = 'suspended' WHERE id = 'tenant-a'",
    ).run();
    expect(
      (
        await harness.request(
          "/api/auth/login",
          jsonRequest(
            "/api/auth/login",
            "POST",
            { email: "owner@example.com", password },
            undefined,
          ),
        )
      ).status,
    ).toBe(401);
    expect(
      (await harness.request("/api/auth/session", { headers: { cookie } }))
        .status,
    ).toBe(401);
  });
});
