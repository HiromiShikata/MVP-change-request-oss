import type { SsoConfiguration } from "../../../domain/entity/ssoConfiguration";
import type { SsoConfigurationRepository } from "../../../domain/usecase/adapter-interface/repository/ssoConfigurationRepository";

type SsoConfigurationRow = {
  tenant_id: string;
  issuer: string;
  client_id: string;
  sealed_client_secret: string;
  allowed_email_domains: string;
  enabled: number;
  updated_at: string;
};

export function toSsoConfiguration(row: SsoConfigurationRow): SsoConfiguration {
  return {
    tenantId: row.tenant_id,
    issuer: row.issuer,
    clientId: row.client_id,
    sealedClientSecret: { ciphertext: row.sealed_client_secret },
    allowedEmailDomains: JSON.parse(row.allowed_email_domains) as string[],
    enabled: row.enabled === 1,
    updatedAt: row.updated_at,
  };
}

export function toSsoConfigurationRow(
  configuration: SsoConfiguration,
): SsoConfigurationRow {
  return {
    tenant_id: configuration.tenantId,
    issuer: configuration.issuer,
    client_id: configuration.clientId,
    sealed_client_secret: configuration.sealedClientSecret.ciphertext,
    allowed_email_domains: JSON.stringify(configuration.allowedEmailDomains),
    enabled: configuration.enabled ? 1 : 0,
    updated_at: configuration.updatedAt,
  };
}

export class D1SsoConfigurationRepository
  implements SsoConfigurationRepository
{
  constructor(private readonly database: D1Database) {}

  async findByTenantId(tenantId: string): Promise<SsoConfiguration | null> {
    const row = await this.database
      .prepare("SELECT * FROM sso_configurations WHERE tenant_id = ?")
      .bind(tenantId)
      .first<SsoConfigurationRow>();
    return row ? toSsoConfiguration(row) : null;
  }

  async save(configuration: SsoConfiguration): Promise<void> {
    const row = toSsoConfigurationRow(configuration);
    await this.database
      .prepare(
        "INSERT INTO sso_configurations (tenant_id, issuer, client_id, sealed_client_secret, allowed_email_domains, enabled, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(tenant_id) DO UPDATE SET issuer = excluded.issuer, client_id = excluded.client_id, sealed_client_secret = excluded.sealed_client_secret, allowed_email_domains = excluded.allowed_email_domains, enabled = excluded.enabled, updated_at = excluded.updated_at",
      )
      .bind(
        row.tenant_id,
        row.issuer,
        row.client_id,
        row.sealed_client_secret,
        row.allowed_email_domains,
        row.enabled,
        row.updated_at,
      )
      .run();
  }
}
