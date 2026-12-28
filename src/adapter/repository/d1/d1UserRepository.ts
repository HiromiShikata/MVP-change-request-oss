import type {
  User,
  UserStatus,
  UserSummary,
} from "../../../domain/entity/user";
import type {
  UserCreate,
  UserListQuery,
  UserRepository,
  UserUpdate,
} from "../../../domain/usecase/adapter-interface/repository/userRepository";

type UserRow = {
  id: string;
  tenant_id: string | null;
  email: string;
  name: string;
  password_hash: string | null;
  status: UserStatus;
  is_super_admin: number;
};

function toUser(row: UserRow): User {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    email: row.email,
    name: row.name,
    passwordHash: row.password_hash,
    status: row.status,
    isSuperAdmin: row.is_super_admin === 1,
  };
}

export class D1UserRepository implements UserRepository {
  constructor(private readonly database: D1Database) {}

  async findById(id: string): Promise<User | null> {
    const row = await this.database
      .prepare("SELECT * FROM users WHERE id = ?")
      .bind(id)
      .first<UserRow>();
    return row ? toUser(row) : null;
  }

  async findByEmail(email: string): Promise<User | null> {
    const row = await this.database
      .prepare("SELECT * FROM users WHERE email = ?")
      .bind(email)
      .first<UserRow>();
    return row ? toUser(row) : null;
  }

  async findSummary(id: string): Promise<UserSummary | null> {
    const row = await this.database
      .prepare("SELECT * FROM users WHERE id = ?")
      .bind(id)
      .first<UserRow>();
    if (!row) {
      return null;
    }
    const [summary] = await this.summaries([row]);
    return summary ?? null;
  }

  async list(
    query: UserListQuery,
  ): Promise<{ items: UserSummary[]; total: number }> {
    const conditions = ["users.tenant_id = ?"];
    const values: string[] = [query.tenantId];
    if (query.visibleTo) {
      const { userId, organizationIds } = query.visibleTo;
      conditions.push(
        `(users.id = ? OR users.id IN (SELECT user_id FROM user_organizations WHERE organization_id IN (SELECT value FROM json_each(?))))`,
      );
      values.push(userId, JSON.stringify(organizationIds));
    }
    const where = conditions.join(" AND ");
    const total = await this.database
      .prepare(`SELECT COUNT(*) AS total FROM users WHERE ${where}`)
      .bind(...values)
      .first<{ total: number }>();
    const rows = await this.database
      .prepare(
        `SELECT * FROM users WHERE ${where} ORDER BY created_at, id LIMIT ? OFFSET ?`,
      )
      .bind(...values, query.limit, query.offset)
      .all<UserRow>();
    return {
      items: await this.summaries(rows.results),
      total: total?.total ?? 0,
    };
  }

  private async summaries(rows: UserRow[]): Promise<UserSummary[]> {
    const ids = JSON.stringify(rows.map((row) => row.id));
    const roles = await this.database
      .prepare(
        "SELECT user_roles.user_id, roles.id, roles.name FROM user_roles JOIN roles ON roles.id = user_roles.role_id WHERE user_roles.user_id IN (SELECT value FROM json_each(?)) ORDER BY roles.fixed DESC, roles.name",
      )
      .bind(ids)
      .all<{ user_id: string; id: string; name: string }>();
    const organizations = await this.database
      .prepare(
        "SELECT user_organizations.user_id, organizations.id, organizations.name, user_organizations.is_primary FROM user_organizations JOIN organizations ON organizations.id = user_organizations.organization_id WHERE user_organizations.user_id IN (SELECT value FROM json_each(?)) ORDER BY user_organizations.is_primary DESC, organizations.code",
      )
      .bind(ids)
      .all<{
        user_id: string;
        id: string;
        name: string;
        is_primary: number;
      }>();
    const viewable = await this.database
      .prepare(
        "SELECT user_viewable_organizations.user_id, organizations.id, organizations.name FROM user_viewable_organizations JOIN organizations ON organizations.id = user_viewable_organizations.organization_id WHERE user_viewable_organizations.user_id IN (SELECT value FROM json_each(?)) ORDER BY organizations.code",
      )
      .bind(ids)
      .all<{ user_id: string; id: string; name: string }>();
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      email: row.email,
      status: row.status,
      roles: roles.results
        .filter((item) => item.user_id === row.id)
        .map((item) => ({ id: item.id, name: item.name })),
      organizations: organizations.results
        .filter((item) => item.user_id === row.id)
        .map((item) => ({
          id: item.id,
          name: item.name,
          isPrimary: item.is_primary === 1,
        })),
      viewableOrganizations: viewable.results
        .filter((item) => item.user_id === row.id)
        .map((item) => ({ id: item.id, name: item.name })),
    }));
  }

  private roleInserts(
    userId: string,
    roleIds: string[],
    now: string,
  ): D1PreparedStatement[] {
    return [...new Set(roleIds)].map((roleId) =>
      this.database
        .prepare(
          "INSERT INTO user_roles (id, user_id, role_id, assigned_at) VALUES (?, ?, ?, ?)",
        )
        .bind(crypto.randomUUID(), userId, roleId, now),
    );
  }

  private organizationInserts(
    userId: string,
    organizationIds: string[],
  ): D1PreparedStatement[] {
    return [...new Set(organizationIds)].map((organizationId, index) =>
      this.database
        .prepare(
          "INSERT INTO user_organizations (id, user_id, organization_id, is_primary) VALUES (?, ?, ?, ?)",
        )
        .bind(crypto.randomUUID(), userId, organizationId, index ? 0 : 1),
    );
  }

  async create(user: UserCreate): Promise<void> {
    await this.database.batch([
      this.database
        .prepare(
          "INSERT INTO users (id, tenant_id, email, name, password_hash, status, is_super_admin, created_at) VALUES (?, ?, ?, ?, NULL, ?, 0, ?)",
        )
        .bind(
          user.id,
          user.tenantId,
          user.email,
          user.name,
          user.status,
          user.createdAt,
        ),
      ...this.roleInserts(user.id, user.roleIds, user.createdAt),
      ...this.organizationInserts(user.id, user.organizationIds),
    ]);
  }

  async update(userId: string, update: UserUpdate): Promise<void> {
    const now = new Date().toISOString();
    await this.database.batch([
      this.database
        .prepare("UPDATE users SET name = ?, status = ? WHERE id = ?")
        .bind(update.name, update.status, userId),
      this.database
        .prepare("DELETE FROM user_roles WHERE user_id = ?")
        .bind(userId),
      this.database
        .prepare("DELETE FROM user_organizations WHERE user_id = ?")
        .bind(userId),
      this.database
        .prepare("DELETE FROM user_viewable_organizations WHERE user_id = ?")
        .bind(userId),
      ...this.roleInserts(userId, update.roleIds, now),
      ...this.organizationInserts(userId, update.organizationIds),
      ...[...new Set(update.viewableOrganizationIds)].map((organizationId) =>
        this.database
          .prepare(
            "INSERT INTO user_viewable_organizations (id, user_id, organization_id) VALUES (?, ?, ?)",
          )
          .bind(crypto.randomUUID(), userId, organizationId),
      ),
    ]);
  }

  async updateName(userId: string, name: string): Promise<void> {
    await this.database
      .prepare("UPDATE users SET name = ? WHERE id = ?")
      .bind(name, userId)
      .run();
  }

  async updatePasswordHash(
    userId: string,
    passwordHash: string,
  ): Promise<void> {
    await this.database
      .prepare("UPDATE users SET password_hash = ? WHERE id = ?")
      .bind(passwordHash, userId)
      .run();
  }

  async updateStatus(userId: string, status: UserStatus): Promise<void> {
    await this.database
      .prepare("UPDATE users SET status = ? WHERE id = ?")
      .bind(status, userId)
      .run();
  }

  async viewableOrganizationIds(userId: string): Promise<string[]> {
    const rows = await this.database
      .prepare(
        "SELECT organization_id FROM user_viewable_organizations WHERE user_id = ?",
      )
      .bind(userId)
      .all<{ organization_id: string }>();
    return rows.results.map((row) => row.organization_id);
  }

  async organizationIds(userId: string): Promise<string[]> {
    const rows = await this.database
      .prepare(
        "SELECT organization_id FROM user_organizations WHERE user_id = ? ORDER BY is_primary DESC",
      )
      .bind(userId)
      .all<{ organization_id: string }>();
    return rows.results.map((row) => row.organization_id);
  }

  async countActiveOwners(tenantId: string): Promise<number> {
    const row = await this.database
      .prepare(
        "SELECT COUNT(DISTINCT users.id) AS total FROM users JOIN user_roles ON user_roles.user_id = users.id JOIN roles ON roles.id = user_roles.role_id WHERE users.tenant_id = ? AND users.status = 'active' AND roles.fixed = 1 AND roles.name = 'Owner'",
      )
      .bind(tenantId)
      .first<{ total: number }>();
    return row?.total ?? 0;
  }
}
