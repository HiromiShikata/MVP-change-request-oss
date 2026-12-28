import { type Actor, actorPermissions } from "../../../domain/entity/actor";
import type { PermissionCode } from "../../../domain/entity/permissionScope";
import { OWNER_ROLE_NAME } from "../../../domain/entity/role";
import type { SessionRepository } from "../../../domain/usecase/adapter-interface/repository/sessionRepository";

type ActorRow = {
  id: string;
  name: string;
  email: string;
  tenant_id: string | null;
  tenant_name: string | null;
  is_super_admin: number;
};

const ACTIVE_USER_SELECT =
  "SELECT users.id, users.name, users.email, users.tenant_id, tenants.name AS tenant_name, users.is_super_admin FROM users LEFT JOIN tenants ON tenants.id = users.tenant_id";
const ACTIVE_USER_CONDITION =
  "users.status = 'active' AND (users.tenant_id IS NULL OR tenants.status = 'active')";

export class D1SessionRepository implements SessionRepository {
  constructor(private readonly database: D1Database) {}

  async create(
    tokenHash: string,
    userId: string,
    expiresAt: string,
    createdAt: string,
  ): Promise<void> {
    await this.database
      .prepare(
        "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
      )
      .bind(tokenHash, userId, expiresAt, createdAt)
      .run();
  }

  async findActor(tokenHash: string, now: string): Promise<Actor | null> {
    const row = await this.database
      .prepare(
        `${ACTIVE_USER_SELECT} JOIN sessions ON sessions.user_id = users.id WHERE sessions.token_hash = ? AND sessions.expires_at > ? AND ${ACTIVE_USER_CONDITION}`,
      )
      .bind(tokenHash, now)
      .first<ActorRow>();
    return row ? this.toActor(row) : null;
  }

  async findActorByUserId(userId: string): Promise<Actor | null> {
    const row = await this.database
      .prepare(
        `${ACTIVE_USER_SELECT} WHERE users.id = ? AND ${ACTIVE_USER_CONDITION}`,
      )
      .bind(userId)
      .first<ActorRow>();
    return row ? this.toActor(row) : null;
  }

  async delete(tokenHash: string): Promise<void> {
    await this.database
      .prepare("DELETE FROM sessions WHERE token_hash = ?")
      .bind(tokenHash)
      .run();
  }

  async deleteByUserId(userId: string): Promise<void> {
    await this.database
      .prepare("DELETE FROM sessions WHERE user_id = ?")
      .bind(userId)
      .run();
  }

  private async toActor(row: ActorRow): Promise<Actor> {
    const grants = await this.database
      .prepare(
        "SELECT roles.name, roles.fixed, role_permission_scopes.permission_code FROM user_roles JOIN roles ON roles.id = user_roles.role_id LEFT JOIN role_permission_scopes ON role_permission_scopes.role_id = roles.id WHERE user_roles.user_id = ?",
      )
      .bind(row.id)
      .all<{
        name: string;
        fixed: number;
        permission_code: PermissionCode | null;
      }>();
    const isOwner = grants.results.some(
      (grant) => grant.fixed === 1 && grant.name === OWNER_ROLE_NAME,
    );
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      tenantId: row.tenant_id,
      tenantName: row.tenant_name,
      isSuperAdmin: row.is_super_admin === 1,
      isOwner,
      permissions: actorPermissions(
        isOwner,
        grants.results.flatMap((grant) =>
          grant.permission_code ? [grant.permission_code] : [],
        ),
      ),
    };
  }
}
