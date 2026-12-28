import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { OWNER_ROLE_NAME } from "../src/domain/entity/role.ts";
import { hashPassword } from "../src/domain/password.ts";

const password = process.env.SEED_PASSWORD ?? "";
const superAdminEmail = (process.env.SUPERADMIN_EMAIL ?? "")
  .trim()
  .toLowerCase();
if (password.length < 8 || !superAdminEmail.includes("@")) {
  console.error(
    "SEED_PASSWORD (8 characters or more) and SUPERADMIN_EMAIL are required",
  );
  process.exit(1);
}

const TENANT_ID = "seed-tenant-example";
const OWNER_ROLE_ID = "seed-role-owner";
const quote = (value: string | null): string =>
  value === null ? "NULL" : `'${value.replaceAll("'", "''")}'`;
const now = new Date().toISOString();

const users = [
  {
    id: "seed-user-superadmin",
    tenantId: null,
    email: superAdminEmail,
    name: "Owner A",
    superAdmin: 1,
  },
  {
    id: "seed-user-owner",
    tenantId: TENANT_ID,
    email: "admin@example.com",
    name: "Owner A",
    superAdmin: 0,
  },
  {
    id: "seed-user-staff",
    tenantId: TENANT_ID,
    email: "staff@example.com",
    name: "Staff A",
    superAdmin: 0,
  },
];

const statements = [
  `INSERT INTO tenants (id, name, status, created_at) VALUES (${quote(TENANT_ID)}, 'Example Co., Ltd.', 'active', ${quote(now)}) ON CONFLICT DO NOTHING`,
  `INSERT INTO roles (id, tenant_id, name, fixed, created_at) VALUES (${quote(OWNER_ROLE_ID)}, ${quote(TENANT_ID)}, ${quote(OWNER_ROLE_NAME)}, 1, ${quote(now)}) ON CONFLICT DO NOTHING`,
];
for (const user of users) {
  const hash = await hashPassword(password);
  statements.push(
    `INSERT INTO users (id, tenant_id, email, name, password_hash, status, is_super_admin, created_at) VALUES (${quote(user.id)}, ${quote(user.tenantId)}, ${quote(user.email)}, ${quote(user.name)}, ${quote(hash)}, 'active', ${user.superAdmin}, ${quote(now)}) ON CONFLICT DO NOTHING`,
  );
}
statements.push(
  `INSERT INTO user_roles (id, user_id, role_id, assigned_at) VALUES ('seed-user-role-owner', 'seed-user-owner', ${quote(OWNER_ROLE_ID)}, ${quote(now)}) ON CONFLICT DO NOTHING`,
);

const directory = mkdtempSync(join(tmpdir(), "mvp-change-request-seed-"));
const file = join(directory, "seed.sql");
try {
  writeFileSync(file, `${statements.join(";\n")};\n`, { mode: 0o600 });
  execFileSync(
    "npx",
    ["wrangler", "d1", "execute", "DB", "--local", "--file", file],
    { stdio: "inherit" },
  );
} finally {
  rmSync(directory, { recursive: true, force: true });
}
