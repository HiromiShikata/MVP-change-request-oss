import type { PermissionScope } from "../../../entity/permissionScope";
import type { Role } from "../../../entity/role";

export interface RoleRepository {
  list(tenantId: string): Promise<Role[]>;
  findById(tenantId: string, id: string): Promise<Role | null>;
  findByUserId(userId: string): Promise<Role[]>;
  findByName(tenantId: string, name: string): Promise<Role | null>;
  save(tenantId: string, role: Role, createdAt: string): Promise<void>;
  delete(id: string): Promise<void>;
  permissionScopes(): Promise<PermissionScope[]>;
}
