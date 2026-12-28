import type { Organization } from "../../../domain/entity/organization";
import type { OrganizationRepository } from "../../../domain/usecase/adapter-interface/repository/organizationRepository";

export class D1OrganizationRepository implements OrganizationRepository {
  constructor(private readonly database: D1Database) {}

  async list(tenantId: string): Promise<Organization[]> {
    const rows = await this.database
      .prepare(
        "SELECT id, name, code FROM organizations WHERE tenant_id = ? ORDER BY code",
      )
      .bind(tenantId)
      .all<Organization>();
    return rows.results;
  }

  findById(tenantId: string, id: string): Promise<Organization | null> {
    return this.database
      .prepare(
        "SELECT id, name, code FROM organizations WHERE tenant_id = ? AND id = ?",
      )
      .bind(tenantId, id)
      .first<Organization>();
  }

  findByCode(tenantId: string, code: string): Promise<Organization | null> {
    return this.database
      .prepare(
        "SELECT id, name, code FROM organizations WHERE tenant_id = ? AND code = ?",
      )
      .bind(tenantId, code)
      .first<Organization>();
  }

  async create(
    tenantId: string,
    organization: Organization,
    createdAt: string,
  ): Promise<void> {
    await this.database
      .prepare(
        "INSERT INTO organizations (id, tenant_id, name, code, created_at) VALUES (?, ?, ?, ?, ?)",
      )
      .bind(
        organization.id,
        tenantId,
        organization.name,
        organization.code,
        createdAt,
      )
      .run();
  }

  async update(organization: Organization): Promise<void> {
    await this.database
      .prepare("UPDATE organizations SET name = ?, code = ? WHERE id = ?")
      .bind(organization.name, organization.code, organization.id)
      .run();
  }

  async delete(id: string): Promise<void> {
    await this.database.batch(
      [
        "DELETE FROM user_organizations WHERE organization_id = ?",
        "DELETE FROM user_viewable_organizations WHERE organization_id = ?",
        "DELETE FROM organizations WHERE id = ?",
      ].map((sql) => this.database.prepare(sql).bind(id)),
    );
  }
}
