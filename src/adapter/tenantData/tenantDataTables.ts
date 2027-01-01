export type TenantDataExportRule =
  | { kind: "exported"; excludedColumns: readonly string[] }
  | {
      kind: "not_exported";
      reason: "credential_state" | "derived_index" | "internal_control";
    };

export type TenantDataTable = {
  table: string;
  tenantScopeSql: string;
  deletion: "delete" | "retain";
  export: TenantDataExportRule;
};

const USERS_OF_TENANT = "user_id IN (SELECT id FROM users WHERE tenant_id = ?)";
const ROLES_OF_TENANT = "role_id IN (SELECT id FROM roles WHERE tenant_id = ?)";
const TENANT_OWN = "tenant_id = ?";

function exported(
  excludedColumns: readonly string[] = [],
): TenantDataExportRule {
  return { kind: "exported", excludedColumns };
}

function notExported(
  reason: "credential_state" | "derived_index" | "internal_control",
): TenantDataExportRule {
  return { kind: "not_exported", reason };
}

export const TENANT_DATA_TABLES: readonly TenantDataTable[] = [
  {
    table: "change_request_histories",
    tenantScopeSql: TENANT_OWN,
    deletion: "delete",
    export: exported(),
  },
  {
    table: "change_request_item_document_sections",
    tenantScopeSql:
      "change_request_item_id IN (SELECT id FROM change_request_items WHERE tenant_id = ?)",
    deletion: "delete",
    export: exported(),
  },
  {
    table: "change_request_items",
    tenantScopeSql: TENANT_OWN,
    deletion: "delete",
    export: exported(),
  },
  {
    table: "change_requests",
    tenantScopeSql: TENANT_OWN,
    deletion: "delete",
    export: exported(),
  },
  {
    table: "document_section_search",
    tenantScopeSql: TENANT_OWN,
    deletion: "delete",
    export: notExported("derived_index"),
  },
  {
    table: "document_sections",
    tenantScopeSql: TENANT_OWN,
    deletion: "delete",
    export: exported(),
  },
  {
    table: "document_customer_systems",
    tenantScopeSql:
      "document_id IN (SELECT id FROM documents WHERE tenant_id = ?)",
    deletion: "delete",
    export: exported(),
  },
  {
    table: "documents",
    tenantScopeSql: TENANT_OWN,
    deletion: "delete",
    export: exported(),
  },
  {
    table: "customer_systems",
    tenantScopeSql: TENANT_OWN,
    deletion: "delete",
    export: exported(),
  },
  {
    table: "role_customers",
    tenantScopeSql: ROLES_OF_TENANT,
    deletion: "delete",
    export: exported(),
  },
  {
    table: "customers",
    tenantScopeSql: TENANT_OWN,
    deletion: "delete",
    export: exported(),
  },
  {
    table: "role_permission_scopes",
    tenantScopeSql: ROLES_OF_TENANT,
    deletion: "delete",
    export: exported(),
  },
  {
    table: "user_roles",
    tenantScopeSql: USERS_OF_TENANT,
    deletion: "delete",
    export: exported(),
  },
  {
    table: "roles",
    tenantScopeSql: TENANT_OWN,
    deletion: "delete",
    export: exported(),
  },
  {
    table: "user_viewable_organizations",
    tenantScopeSql: USERS_OF_TENANT,
    deletion: "delete",
    export: exported(),
  },
  {
    table: "user_organizations",
    tenantScopeSql: USERS_OF_TENANT,
    deletion: "delete",
    export: exported(),
  },
  {
    table: "organizations",
    tenantScopeSql: TENANT_OWN,
    deletion: "delete",
    export: exported(),
  },
  {
    table: "file_imports",
    tenantScopeSql: TENANT_OWN,
    deletion: "delete",
    export: exported(),
  },
  {
    table: "user_notifications",
    tenantScopeSql: USERS_OF_TENANT,
    deletion: "delete",
    export: exported(),
  },
  {
    table: "user_consents",
    tenantScopeSql: USERS_OF_TENANT,
    deletion: "delete",
    export: exported(),
  },
  {
    table: "password_reset_tokens",
    tenantScopeSql: USERS_OF_TENANT,
    deletion: "delete",
    export: notExported("credential_state"),
  },
  {
    table: "sessions",
    tenantScopeSql: USERS_OF_TENANT,
    deletion: "delete",
    export: notExported("credential_state"),
  },
  {
    table: "user_invitations",
    tenantScopeSql: TENANT_OWN,
    deletion: "delete",
    export: exported(["token_hash"]),
  },
  {
    table: "two_factor_recovery_codes",
    tenantScopeSql: USERS_OF_TENANT,
    deletion: "delete",
    export: notExported("credential_state"),
  },
  {
    table: "two_factor_login_challenges",
    tenantScopeSql: USERS_OF_TENANT,
    deletion: "delete",
    export: notExported("credential_state"),
  },
  {
    table: "two_factor_credentials",
    tenantScopeSql: USERS_OF_TENANT,
    deletion: "delete",
    export: notExported("credential_state"),
  },
  {
    table: "user_sso_identities",
    tenantScopeSql: TENANT_OWN,
    deletion: "delete",
    export: exported(),
  },
  {
    table: "sso_sign_in_attempts",
    tenantScopeSql: TENANT_OWN,
    deletion: "delete",
    export: notExported("credential_state"),
  },
  {
    table: "sso_configurations",
    tenantScopeSql: TENANT_OWN,
    deletion: "delete",
    export: exported(["sealed_client_secret"]),
  },
  {
    table: "audit_logs",
    tenantScopeSql: TENANT_OWN,
    deletion: "delete",
    export: exported(),
  },
  {
    table: "audit_log_deletion_permits",
    tenantScopeSql: TENANT_OWN,
    deletion: "delete",
    export: notExported("internal_control"),
  },
  {
    table: "users",
    tenantScopeSql: TENANT_OWN,
    deletion: "delete",
    export: exported(["password_hash"]),
  },
  {
    table: "subscriptions",
    tenantScopeSql: TENANT_OWN,
    deletion: "retain",
    export: exported(),
  },
  {
    table: "tenants",
    tenantScopeSql: "id = ?",
    deletion: "delete",
    export: exported(),
  },
];

export const TENANT_DATA_GLOBAL_TABLES: readonly string[] = [
  "permission_scopes",
  "sign_up_applications",
  "sign_up_application_consents",
  "operator_error_notifications",
];

export const TENANT_DATA_AUDIT_LOG_PERMIT_TABLE = "audit_log_deletion_permits";

export function quoteTenantDataIdentifier(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`;
}
