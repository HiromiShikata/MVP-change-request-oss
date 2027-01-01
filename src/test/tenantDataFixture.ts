import { documentFileKey } from "@/domain/entity/documentFileKey";
import {
  assignRole,
  grantScope,
  insertRole,
  insertTenant,
  insertUser,
} from "./harness";

export function tenantDataSecretValues(label: string): string[] {
  return [
    `SECRET-password-${label}`,
    `SECRET-two-factor-secret-${label}`,
    `SECRET-recovery-code-${label}`,
    `SECRET-login-challenge-${label}`,
    `SECRET-invitation-token-${label}`,
    `SECRET-reset-token-${label}`,
    `SECRET-session-token-${label}`,
    `SECRET-sso-client-secret-${label}`,
    `SECRET-sso-state-${label}`,
    `SECRET-sso-nonce-${label}`,
    `SECRET-sso-verifier-${label}`,
  ];
}

async function run(
  database: D1Database,
  sql: string,
  values: (string | number | null)[],
): Promise<void> {
  await database
    .prepare(sql)
    .bind(...values)
    .run();
}

export async function seedTenantData(
  database: D1Database,
  files: R2Bucket,
  tenantId: string,
  label: string,
): Promise<void> {
  const secrets = tenantDataSecretValues(label);
  const now = "2027-01-02T00:00:00.000Z";
  await insertTenant(database, tenantId, `Tenant ${label}`);
  const ownerId = `${label}-owner`;
  const memberId = `${label}-member`;
  await insertUser(database, {
    id: ownerId,
    tenantId,
    email: `owner-${label}@example.test`,
    name: `Owner ${label}`,
    passwordHash: secrets[0],
  });
  await insertUser(database, {
    id: memberId,
    tenantId,
    email: `member-${label}@example.test`,
    name: `Member ${label}`,
  });
  await insertRole(database, {
    id: `${label}-role`,
    tenantId,
    name: `Role ${label}`,
  });
  await assignRole(database, ownerId, `${label}-role`);
  await grantScope(database, `${label}-role`, "tenant_settings");
  await run(
    database,
    "INSERT INTO customers (id, tenant_id, name, status, created_at) VALUES (?, ?, ?, ?, ?)",
    [`${label}-customer`, tenantId, `Customer ${label}`, "active", now],
  );
  await run(
    database,
    "INSERT INTO customer_systems (id, customer_id, name, product, version, tenant_id) VALUES (?, ?, ?, ?, ?, ?)",
    [
      `${label}-system`,
      `${label}-customer`,
      `System ${label}`,
      "product",
      "1",
      tenantId,
    ],
  );
  await run(
    database,
    "INSERT INTO role_customers (id, role_id, customer_id) VALUES (?, ?, ?)",
    [`${label}-role-customer`, `${label}-role`, `${label}-customer`],
  );
  await run(
    database,
    "INSERT INTO organizations (id, tenant_id, name, code, created_at) VALUES (?, ?, ?, ?, ?)",
    [`${label}-org`, tenantId, `Org ${label}`, `org-${label}`, now],
  );
  await run(
    database,
    "INSERT INTO user_organizations (id, user_id, organization_id, is_primary) VALUES (?, ?, ?, 1)",
    [`${label}-user-org`, ownerId, `${label}-org`],
  );
  await run(
    database,
    "INSERT INTO user_viewable_organizations (id, user_id, organization_id) VALUES (?, ?, ?)",
    [`${label}-viewable-org`, memberId, `${label}-org`],
  );
  await run(
    database,
    "INSERT INTO file_imports (id, tenant_id, kind, file_name, sha256, status, imported_at) VALUES (?, ?, 'users', ?, ?, 'succeeded', ?)",
    [
      `${label}-import`,
      tenantId,
      `import-${label}.csv`,
      `sha-import-${label}`,
      now,
    ],
  );
  await run(
    database,
    "INSERT INTO user_notifications (id, user_id, message, read_at, created_at) VALUES (?, ?, ?, NULL, ?)",
    [`${label}-notification`, memberId, `Notice ${label}`, now],
  );
  await run(
    database,
    "INSERT INTO user_consents (id, user_id, document_kind, document_version, consented_at) VALUES (?, ?, 'terms_of_service', 'v1', ?)",
    [`${label}-consent`, ownerId, now],
  );
  await run(
    database,
    "INSERT INTO documents (id, tenant_id, title, kind, source_url, sha256, ingest_status, ingest_error, file_name, created_at) VALUES (?, ?, ?, 'specification', NULL, ?, 'succeeded', NULL, ?, ?)",
    [
      `${label}-doc`,
      tenantId,
      `Doc ${label}`,
      `sha-doc-${label}`,
      `${label}.txt`,
      now,
    ],
  );
  await run(
    database,
    "INSERT INTO document_customer_systems (id, document_id, customer_system_id) VALUES (?, ?, ?)",
    [`${label}-doc-system`, `${label}-doc`, `${label}-system`],
  );
  await run(
    database,
    "INSERT INTO document_sections (id, tenant_id, document_id, position, location, body) VALUES (?, ?, ?, 0, '1', ?)",
    [`${label}-section`, tenantId, `${label}-doc`, `Body ${label}`],
  );
  await run(
    database,
    "INSERT INTO document_section_search (section_id, tenant_id, body) VALUES (?, ?, ?)",
    [`${label}-section`, tenantId, `Body ${label}`],
  );
  await run(
    database,
    "INSERT INTO change_requests (id, tenant_id, customer_system_id, assigned_user_id, title, body, received_on, status, created_at) VALUES (?, ?, ?, ?, ?, ?, '2027-01-05', 'received', ?)",
    [
      `${label}-request`,
      tenantId,
      `${label}-system`,
      ownerId,
      `Request ${label}`,
      `Request body ${label}`,
      now,
    ],
  );
  await run(
    database,
    "INSERT INTO change_request_items (id, tenant_id, change_request_id, position, category, content, review_status, effort_days) VALUES (?, ?, ?, 0, 'requirement', ?, 'unreviewed', NULL)",
    [`${label}-item`, tenantId, `${label}-request`, `Item ${label}`],
  );
  await run(
    database,
    "INSERT INTO change_request_item_document_sections (id, change_request_item_id, document_section_id) VALUES (?, ?, ?)",
    [`${label}-item-section`, `${label}-item`, `${label}-section`],
  );
  await run(
    database,
    "INSERT INTO change_request_histories (id, tenant_id, change_request_id, user_id, action, occurred_at) VALUES (?, ?, ?, ?, 'create', ?)",
    [`${label}-history`, tenantId, `${label}-request`, ownerId, now],
  );
  await run(
    database,
    "INSERT INTO subscriptions (tenant_id, plan_code, status, current_period_start_at, current_period_end_at, contract_ended_at, data_deleted_at, notification_ids_at_last_occurred_at, last_notification_occurred_at, version) VALUES (?, 'small', 'active', ?, ?, NULL, NULL, '[]', NULL, 1)",
    [tenantId, "2027-01-01T00:00:00.000Z", "2027-02-01T00:00:00.000Z"],
  );
  await run(
    database,
    "INSERT INTO two_factor_credentials (user_id, sealed_secret, enabled_at, last_used_time_step, failed_attempt_count, locked_until, created_at) VALUES (?, ?, ?, NULL, 0, NULL, ?)",
    [ownerId, secrets[1], now, now],
  );
  await run(
    database,
    "INSERT INTO two_factor_login_challenges (token_hash, user_id, expires_at, consumed_at, created_at) VALUES (?, ?, ?, NULL, ?)",
    [secrets[3], ownerId, now, now],
  );
  await run(
    database,
    "INSERT INTO two_factor_recovery_codes (user_id, code_hash, used_at) VALUES (?, ?, NULL)",
    [ownerId, secrets[2]],
  );
  await run(
    database,
    "INSERT INTO user_invitations (id, tenant_id, user_id, token_hash, invited_by_user_id, expires_at, accepted_at, created_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)",
    [`${label}-invitation`, tenantId, memberId, secrets[4], ownerId, now, now],
  );
  await run(
    database,
    "INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, used_at, created_at) VALUES (?, ?, ?, ?, NULL, ?)",
    [`${label}-reset`, memberId, secrets[5], now, now],
  );
  await run(
    database,
    "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
    [secrets[6], ownerId, now, now],
  );
  await run(
    database,
    "INSERT INTO sso_configurations (tenant_id, issuer, client_id, sealed_client_secret, allowed_email_domains, enabled, updated_at) VALUES (?, ?, ?, ?, 'example.test', 0, ?)",
    [
      tenantId,
      "https://issuer.example.test",
      `client-${label}`,
      secrets[7],
      now,
    ],
  );
  await run(
    database,
    "INSERT INTO user_sso_identities (tenant_id, user_id, issuer, subject, linked_at) VALUES (?, ?, ?, ?, ?)",
    [tenantId, ownerId, "https://issuer.example.test", `subject-${label}`, now],
  );
  await run(
    database,
    "INSERT INTO sso_sign_in_attempts (state_hash, tenant_id, nonce, code_verifier, expires_at, consumed_at, created_at) VALUES (?, ?, ?, ?, ?, NULL, ?)",
    [secrets[8], tenantId, secrets[9], secrets[10], now, now],
  );
  await run(
    database,
    "INSERT INTO audit_logs (id, tenant_id, actor_user_id, operation, object_type, object_id, outcome, occurred_at) VALUES (?, ?, ?, 'role.create', 'Role', ?, 'succeeded', ?)",
    [`${label}-log-1`, tenantId, ownerId, `${label}-role`, now],
  );
  await run(
    database,
    "INSERT INTO audit_logs (id, tenant_id, actor_user_id, operation, object_type, object_id, outcome, occurred_at) VALUES (?, ?, ?, 'user.update', 'User', ?, 'failed', ?)",
    [`${label}-log-2`, tenantId, ownerId, memberId, now],
  );
  await files.put(
    documentFileKey(tenantId, `${label}-doc`),
    textBytes(`FILE-${label}`),
  );
}

export function textBytes(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}
