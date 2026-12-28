import type {
  PermissionCode,
  PermissionScope,
} from "../../../domain/entity/permissionScope";
import type { Role } from "../../../domain/entity/role";
import type { RoleRepository } from "../../../domain/usecase/adapter-interface/repository/roleRepository";

type RoleRow = { id: string; name: string; fixed: 0 | 1 };

export class D1RoleRepository implements RoleRepository {
  constructor(private readonly database: D1Database) {}

  async list(tenantId: string): Promise<Role[]> {
    const rows = await this.database
      .prepare(
        "SELECT id, name, fixed FROM roles WHERE tenant_id = ? ORDER BY fixed DESC, created_at, id",
      )
      .bind(tenantId)
      .all<RoleRow>();
    return this.hydrate(rows.results);
  }

  async findById(tenantId: string, id: string): Promise<Role | null> {
    const row = await this.database
      .prepare(
        "SELECT id, name, fixed FROM roles WHERE tenant_id = ? AND id = ?",
      )
      .bind(tenantId, id)
      .first<RoleRow>();
    if (!row) {
      return null;
    }
    const [role] = await this.hydrate([row]);
    return role ?? null;
  }

  async findByUserId(userId: string): Promise<Role[]> {
    const rows = await this.database
      .prepare(
        "SELECT roles.id, roles.name, roles.fixed FROM user_roles JOIN roles ON roles.id = user_roles.role_id WHERE user_roles.user_id = ?",
      )
      .bind(userId)
      .all<RoleRow>();
    return this.hydrate(rows.results);
  }

  async findByName(tenantId: string, name: string): Promise<Role | null> {
    const row = await this.database
      .prepare(
        "SELECT id, name, fixed FROM roles WHERE tenant_id = ? AND name = ?",
      )
      .bind(tenantId, name)
      .first<RoleRow>();
    if (!row) {
      return null;
    }
    const [role] = await this.hydrate([row]);
    return role ?? null;
  }

  async save(tenantId: string, role: Role, createdAt: string): Promise<void> {
    await this.database.batch([
      this.database
        .prepare(
          "INSERT INTO roles (id, tenant_id, name, fixed, created_at) VALUES (?, ?, ?, 0, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name",
        )
        .bind(role.id, tenantId, role.name, createdAt),
      this.database
        .prepare("DELETE FROM role_permission_scopes WHERE role_id = ?")
        .bind(role.id),
      this.database
        .prepare("DELETE FROM role_customers WHERE role_id = ?")
        .bind(role.id),
      ...role.permissionCodes.map((code) =>
        this.database
          .prepare(
            "INSERT INTO role_permission_scopes (id, role_id, permission_code) VALUES (?, ?, ?)",
          )
          .bind(crypto.randomUUID(), role.id, code),
      ),
      ...role.customerIds.map((customerId) =>
        this.database
          .prepare(
            "INSERT INTO role_customers (id, role_id, customer_id) VALUES (?, ?, ?)",
          )
          .bind(crypto.randomUUID(), role.id, customerId),
      ),
    ]);
  }

  async delete(id: string): Promise<void> {
    await this.database.batch(
      [
        "DELETE FROM user_roles WHERE role_id = ?",
        "DELETE FROM role_permission_scopes WHERE role_id = ?",
        "DELETE FROM role_customers WHERE role_id = ?",
        "DELETE FROM roles WHERE id = ?",
      ].map((sql) => this.database.prepare(sql).bind(id)),
    );
  }

  async permissionScopes(): Promise<PermissionScope[]> {
    const rows = await this.database
      .prepare("SELECT code, name FROM permission_scopes ORDER BY rowid")
      .all<PermissionScope>();
    return rows.results;
  }

  private async hydrate(rows: RoleRow[]): Promise<Role[]> {
    const ids = JSON.stringify(rows.map((row) => row.id));
    const scopes = await this.database
      .prepare(
        "SELECT role_id, permission_code FROM role_permission_scopes WHERE role_id IN (SELECT value FROM json_each(?))",
      )
      .bind(ids)
      .all<{ role_id: string; permission_code: PermissionCode }>();
    const customers = await this.database
      .prepare(
        "SELECT role_id, customer_id FROM role_customers WHERE role_id IN (SELECT value FROM json_each(?))",
      )
      .bind(ids)
      .all<{ role_id: string; customer_id: string }>();
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      fixed: row.fixed,
      permissionCodes: scopes.results
        .filter((item) => item.role_id === row.id)
        .map((item) => item.permission_code),
      customerIds: customers.results
        .filter((item) => item.role_id === row.id)
        .map((item) => item.customer_id),
    }));
  }
}
