import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { getPlatformProxy } from "wrangler";

import { hashPassword } from "@/domain/password";
import { handleRequest } from "@/worker/index";

type Platform = Awaited<ReturnType<typeof getPlatformProxy>>;

export type TestEnvironment = Platform["env"] & {
  ASSETS: Fetcher;
  DB: D1Database;
  FILES: R2Bucket;
  ENVIRONMENT: "local";
  DRAFT_QUEUE: Queue;
};

export type TestHarness = {
  env: TestEnvironment;
  request: (path: string, init?: RequestInit) => Promise<Response>;
  json: (path: string, init?: RequestInit) => Promise<unknown>;
  draftMessages: unknown[];
  reset: () => Promise<void>;
  close: () => Promise<void>;
};

function removeSqlComments(sql: string): string {
  return sql.replace(/\/\*[\s\S]*?\*\//g, "").replace(/--[^\n]*\n/g, "\n");
}

async function applyMigrations(database: D1Database): Promise<void> {
  const migrationDirectory = new URL("../../migrations/", import.meta.url);
  let migrationNames: string[] = [];
  try {
    migrationNames = (await readdir(migrationDirectory.pathname))
      .filter((name) => name.endsWith(".sql"))
      .sort();
  } catch {
    return;
  }
  for (const migrationName of migrationNames) {
    const source = removeSqlComments(
      await readFile(new URL(migrationName, migrationDirectory), "utf8"),
    );
    const statements = source
      .split(";")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((statement) => database.prepare(statement));
    if (statements.length > 0) {
      await database.batch(statements);
    }
  }
}

async function resetDatabase(database: D1Database): Promise<void> {
  const tables = await database
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name != 'permission_scopes' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'document_section_search_%' AND name NOT LIKE '_cf_%' ORDER BY rowid DESC",
    )
    .all<{ name: string }>();
  const statements = tables.results.map((table) =>
    database.prepare(`DELETE FROM "${table.name.replaceAll('"', '""')}"`),
  );
  if (statements.length > 0) {
    await database.batch(statements);
  }
}

export async function createTestHarness(): Promise<TestHarness> {
  const platform = await getPlatformProxy({
    persist: false,
    remoteBindings: false,
  });
  const environment = platform.env as TestEnvironment;
  const draftMessages: unknown[] = [];
  environment.ENVIRONMENT = "local";
  environment.CREDENTIAL_PAIR_RATE_LIMITER = undefined;
  environment.CREDENTIAL_IP_RATE_LIMITER = undefined;
  environment.CREDENTIAL_ATTEMPT_LIMIT = "disabled";
  environment.ASSETS = {
    fetch: async () => new Response("asset"),
  } as unknown as Fetcher;
  environment.DRAFT_QUEUE = {
    send: async (message: unknown) => {
      draftMessages.push(message);
    },
  } as Queue;
  await applyMigrations(environment.DB);
  const request = async (path: string, init: RequestInit = {}) =>
    handleRequest(new Request(`http://localhost${path}`, init), environment);
  return {
    env: environment,
    request,
    json: async (path, init) => {
      const response = await request(path, init);
      return response.json();
    },
    draftMessages,
    reset: async () => {
      await resetDatabase(environment.DB);
      draftMessages.length = 0;
    },
    close: async () => {
      await platform.dispose();
    },
  };
}

export async function insertUser(
  database: D1Database,
  values: {
    id: string;
    tenantId: string | null;
    email: string;
    name: string;
    password?: string;
    passwordHash?: string;
    status?: string;
    isSuperAdmin?: number;
  },
): Promise<void> {
  const passwordHash =
    values.passwordHash ??
    (values.password ? await hashPassword(values.password) : null);
  await database
    .prepare(
      "INSERT INTO users (id, tenant_id, email, name, password_hash, status, is_super_admin, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(
      values.id,
      values.tenantId,
      values.email.toLowerCase(),
      values.name,
      passwordHash,
      values.status ?? "active",
      values.isSuperAdmin ?? 0,
      new Date().toISOString(),
    )
    .run();
}

export async function insertTenant(
  database: D1Database,
  id: string,
  name = "Test tenant",
): Promise<void> {
  await database
    .prepare(
      "INSERT INTO tenants (id, name, status, ai_model, monthly_usage_limit, created_at) VALUES (?, ?, 'active', NULL, NULL, ?)",
    )
    .bind(id, name, new Date().toISOString())
    .run();
}

export async function insertRole(
  database: D1Database,
  values: { id: string; tenantId: string; name: string; fixed?: number },
): Promise<void> {
  await database
    .prepare(
      "INSERT INTO roles (id, tenant_id, name, fixed, created_at) VALUES (?, ?, ?, ?, ?)",
    )
    .bind(
      values.id,
      values.tenantId,
      values.name,
      values.fixed ?? 0,
      new Date().toISOString(),
    )
    .run();
}

export async function assignRole(
  database: D1Database,
  userId: string,
  roleId: string,
): Promise<void> {
  await database
    .prepare(
      "INSERT INTO user_roles (id, user_id, role_id, assigned_at) VALUES (?, ?, ?, ?)",
    )
    .bind(crypto.randomUUID(), userId, roleId, new Date().toISOString())
    .run();
}

export async function grantScope(
  database: D1Database,
  roleId: string,
  permissionCode: string,
): Promise<void> {
  await database
    .prepare(
      "INSERT INTO role_permission_scopes (id, role_id, permission_code) VALUES (?, ?, ?)",
    )
    .bind(crypto.randomUUID(), roleId, permissionCode)
    .run();
}

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
