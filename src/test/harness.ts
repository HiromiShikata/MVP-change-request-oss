import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { getPlatformProxy } from "wrangler";

import { hashPassword } from "@/domain/password";
import { handleRequest } from "@/worker/index";
import { splitSqlStatements } from "./migrationStatements";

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

async function readMigrationStatements(): Promise<string[]> {
  const migrationDirectory = new URL("../../migrations/", import.meta.url);
  let migrationNames: string[] = [];
  try {
    migrationNames = (await readdir(migrationDirectory.pathname))
      .filter((name) => name.endsWith(".sql"))
      .sort();
  } catch {
    return [];
  }
  const statements: string[] = [];
  for (const migrationName of migrationNames) {
    const source = await readFile(
      new URL(migrationName, migrationDirectory),
      "utf8",
    );
    statements.push(...splitSqlStatements(source));
  }
  return statements;
}

async function runAsBatch(
  database: D1Database,
  statements: string[],
): Promise<void> {
  if (statements.length > 0) {
    await database.batch(statements.map((sql) => database.prepare(sql)));
  }
}

export async function applySqlSource(
  database: D1Database,
  source: string,
): Promise<void> {
  await runAsBatch(database, splitSqlStatements(source));
}

async function applyMigrations(database: D1Database): Promise<void> {
  await runAsBatch(database, await readMigrationStatements());
}

async function resetDatabase(database: D1Database): Promise<void> {
  const tables = await database
    .prepare(
      "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name != 'permission_scopes' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'document_section_search_%' AND name NOT LIKE '_cf_%' ORDER BY rowid DESC",
    )
    .all<{ name: string; sql: string | null }>();
  const statements = tables.results.flatMap((table) => {
    const quoted = `"${table.name.replaceAll('"', '""')}"`;
    const deleteRows = database.prepare(`DELETE FROM ${quoted}`);
    if (table.name === "audit_logs") {
      return [
        database.prepare(
          "INSERT OR IGNORE INTO audit_log_deletion_permits (tenant_id, granted_at) SELECT DISTINCT tenant_id, '1970-01-01T00:00:00.000Z' FROM audit_logs",
        ),
        deleteRows,
      ];
    }
    return table.sql?.includes("USING fts5")
      ? [
          deleteRows,
          database.prepare(
            `INSERT INTO ${quoted}(${quoted}) VALUES('optimize')`,
          ),
        ]
      : [deleteRows];
  });
  if (statements.length > 0) {
    await database.batch(statements);
  }
}

async function removeAllObjects(bucket: R2Bucket): Promise<void> {
  let cursor: string | undefined;
  do {
    const listed = await bucket.list({ cursor });
    const keys = listed.objects.map((object) => object.key);
    if (keys.length > 0) {
      await bucket.delete(keys);
    }
    cursor = listed.truncated ? listed.cursor : undefined;
  } while (cursor !== undefined);
}

async function startTestServer(): Promise<TestHarness> {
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
  const initialAssets = {
    fetch: async () => new Response("asset"),
  } as unknown as Fetcher;
  const initialDraftQueue = {
    send: async (message: unknown) => {
      draftMessages.push(message);
    },
  } as Queue;
  environment.ENVIRONMENT = "local";
  environment.ASSETS = initialAssets;
  environment.DRAFT_QUEUE = initialDraftQueue;
  await applyMigrations(environment.DB);
  const request = async (path: string, init: RequestInit = {}) =>
    handleRequest(new Request(`http://localhost${path}`, init), environment);
  const reset = async () => {
    await resetDatabase(environment.DB);
    await removeAllObjects(environment.FILES);
    environment.ENVIRONMENT = "local";
    environment.ASSETS = initialAssets;
    environment.DRAFT_QUEUE = initialDraftQueue;
    draftMessages.length = 0;
  };
  return {
    env: environment,
    request,
    json: async (path, init) => {
      const response = await request(path, init);
      return response.json();
    },
    draftMessages,
    reset,
    close: reset,
  };
}

let sharedHarness: Promise<TestHarness> | undefined;

export function sharedTestHarness(): Promise<TestHarness> {
  sharedHarness ??= startTestServer();
  return sharedHarness;
}

export async function createTestHarness(): Promise<TestHarness> {
  const shared = await sharedTestHarness();
  await shared.reset();
  return { ...shared };
}

const passwordHashes = new Map<string, Promise<string>>();

function hashPasswordOnce(password: string): Promise<string> {
  const existing = passwordHashes.get(password);
  if (existing) return existing;
  const hash = hashPassword(password);
  passwordHashes.set(password, hash);
  hash.catch(() => passwordHashes.delete(password));
  return hash;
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
    (values.password ? await hashPasswordOnce(values.password) : null);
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
