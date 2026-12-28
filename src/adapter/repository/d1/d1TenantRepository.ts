import { OWNER_ROLE_NAME } from "../../../domain/entity/role";
import type {
  Tenant,
  TenantStatus,
  TenantSummary,
} from "../../../domain/entity/tenant";
import type {
  TenantRepository,
  TenantWithOwner,
} from "../../../domain/usecase/adapter-interface/repository/tenantRepository";

export class D1TenantRepository implements TenantRepository {
  constructor(private readonly database: D1Database) {}

  async findById(id: string): Promise<Tenant | null> {
    const row = await this.database
      .prepare("SELECT * FROM tenants WHERE id = ?")
      .bind(id)
      .first<{
        id: string;
        name: string;
        status: TenantStatus;
        ai_model: string | null;
        monthly_usage_limit: number | null;
        created_at: string;
      }>();
    return row
      ? {
          id: row.id,
          name: row.name,
          status: row.status,
          aiModel: row.ai_model,
          monthlyUsageLimit: row.monthly_usage_limit,
          createdAt: row.created_at,
        }
      : null;
  }

  async list(): Promise<TenantSummary[]> {
    const rows = await this.database
      .prepare(
        "SELECT tenants.id, tenants.name, tenants.status, tenants.created_at AS createdAt, COUNT(users.id) AS userCount FROM tenants LEFT JOIN users ON users.tenant_id = tenants.id GROUP BY tenants.id ORDER BY tenants.created_at, tenants.id",
      )
      .all<TenantSummary>();
    return rows.results;
  }

  async createWithOwner(tenant: TenantWithOwner): Promise<void> {
    await this.database.batch([
      this.database
        .prepare(
          "INSERT INTO tenants (id, name, status, created_at) VALUES (?, ?, 'active', ?)",
        )
        .bind(tenant.tenantId, tenant.tenantName, tenant.createdAt),
      this.database
        .prepare(
          "INSERT INTO roles (id, tenant_id, name, fixed, created_at) VALUES (?, ?, ?, 1, ?)",
        )
        .bind(
          tenant.ownerRoleId,
          tenant.tenantId,
          OWNER_ROLE_NAME,
          tenant.createdAt,
        ),
      this.database
        .prepare(
          "INSERT INTO users (id, tenant_id, email, name, status, is_super_admin, created_at) VALUES (?, ?, ?, ?, 'invited', 0, ?)",
        )
        .bind(
          tenant.ownerUserId,
          tenant.tenantId,
          tenant.ownerEmail,
          tenant.ownerName,
          tenant.createdAt,
        ),
      this.database
        .prepare(
          "INSERT INTO user_roles (id, user_id, role_id, assigned_at) VALUES (?, ?, ?, ?)",
        )
        .bind(
          crypto.randomUUID(),
          tenant.ownerUserId,
          tenant.ownerRoleId,
          tenant.createdAt,
        ),
    ]);
  }

  async updateStatus(id: string, status: TenantStatus): Promise<void> {
    await this.database
      .prepare("UPDATE tenants SET status = ? WHERE id = ?")
      .bind(status, id)
      .run();
  }

  async updateSettings(
    id: string,
    settings: {
      name: string;
      aiModel: string | null;
      monthlyUsageLimit: number | null;
    },
  ): Promise<void> {
    await this.database
      .prepare(
        "UPDATE tenants SET name = ?, ai_model = ?, monthly_usage_limit = ? WHERE id = ?",
      )
      .bind(settings.name, settings.aiModel, settings.monthlyUsageLimit, id)
      .run();
  }
}
