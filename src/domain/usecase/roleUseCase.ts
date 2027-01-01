import {
  type Actor,
  actorRequireOwner,
  actorRequirePermission,
} from "../entity/actor";
import { DomainError } from "../entity/domainError";
import {
  isPermissionCode,
  type PermissionScope,
} from "../entity/permissionScope";
import { OWNER_ROLE_NAME, type Role } from "../entity/role";
import {
  ONE_LINE_TEXT_MAX_LENGTH,
  requireTextWithinLimit,
} from "../entity/textLimit";
import type { CustomerSummary } from "./adapter-interface/repository/customerRepository";
import type { Dependencies } from "./dependencies";

export type RoleInput = {
  name: string;
  permissionCodes: string[];
  customerIds: string[];
};

export async function roleList(
  dependencies: Dependencies,
  actor: Actor,
): Promise<Role[]> {
  const manager = actorRequirePermission(actor, "user_role_management");
  return dependencies.roles.list(manager.tenantId);
}

export async function permissionScopeList(
  dependencies: Dependencies,
  actor: Actor,
): Promise<PermissionScope[]> {
  actorRequirePermission(actor, "user_role_management");
  return dependencies.roles.permissionScopes();
}

export async function customerList(
  dependencies: Dependencies,
  actor: Actor,
): Promise<CustomerSummary[]> {
  const manager = actorRequirePermission(actor, "user_role_management");
  return dependencies.customers.list(manager.tenantId);
}

async function roleBuild(
  dependencies: Dependencies,
  tenantId: string,
  id: string,
  input: RoleInput,
): Promise<Role> {
  const name = input.name.trim();
  if (!name) {
    throw new DomainError("invalid", "ロール名を入力してください");
  }
  requireTextWithinLimit("ロール名", name, ONE_LINE_TEXT_MAX_LENGTH);
  const sameName = await dependencies.roles.findByName(tenantId, name);
  if (
    (sameName && sameName.id !== id) ||
    name.toLowerCase() === OWNER_ROLE_NAME.toLowerCase()
  ) {
    throw new DomainError("conflict", "同じ名前のロールがあります");
  }
  const permissionCodes = [...new Set(input.permissionCodes)].map((code) => {
    if (!isPermissionCode(code)) {
      throw new DomainError("invalid", "不明な権限範囲です");
    }
    return code;
  });
  const customers = await dependencies.customers.list(tenantId);
  const customerIds = [...new Set(input.customerIds)];
  if (customerIds.some((value) => !customers.some((c) => c.id === value))) {
    throw new DomainError("not_found", "顧客が見つかりません");
  }
  return { id, name, fixed: 0, permissionCodes, customerIds };
}

async function roleRequireEditable(
  dependencies: Dependencies,
  actor: Actor,
  id: string,
): Promise<string> {
  const manager = actorRequirePermission(actor, "user_role_management");
  const role = await dependencies.roles.findById(manager.tenantId, id);
  if (!role) {
    throw new DomainError("not_found", "ロールが見つかりません");
  }
  if (role.fixed === 1) {
    throw new DomainError("conflict", "固定ロールは変更も削除もできません");
  }
  return actorRequireOwner(actor).tenantId;
}

export async function roleCreate(
  dependencies: Dependencies,
  actor: Actor,
  input: RoleInput,
): Promise<Role> {
  const owner = actorRequireOwner(actor);
  const role = await roleBuild(
    dependencies,
    owner.tenantId,
    crypto.randomUUID(),
    input,
  );
  await dependencies.roles.save(
    owner.tenantId,
    role,
    dependencies.now().toISOString(),
  );
  return role;
}

export async function roleUpdate(
  dependencies: Dependencies,
  actor: Actor,
  id: string,
  input: RoleInput,
): Promise<Role> {
  const tenantId = await roleRequireEditable(dependencies, actor, id);
  const role = await roleBuild(dependencies, tenantId, id, input);
  await dependencies.roles.save(
    tenantId,
    role,
    dependencies.now().toISOString(),
  );
  return role;
}

export async function roleDelete(
  dependencies: Dependencies,
  actor: Actor,
  id: string,
): Promise<void> {
  await roleRequireEditable(dependencies, actor, id);
  await dependencies.roles.delete(id);
}
