import { DomainError } from "./domainError";
import { PERMISSION_CODES, type PermissionCode } from "./permissionScope";

export type Actor = {
  id: string;
  name: string;
  email: string;
  tenantId: string | null;
  tenantName: string | null;
  isSuperAdmin: boolean;
  isOwner: boolean;
  permissions: PermissionCode[];
};

export type TenantActor = Actor & { tenantId: string };

export function actorPermissions(
  isOwner: boolean,
  granted: PermissionCode[],
): PermissionCode[] {
  return isOwner ? [...PERMISSION_CODES] : [...new Set(granted)];
}

export function actorRequireSuperAdmin(actor: Actor): void {
  if (!actor.isSuperAdmin) {
    throw new DomainError("forbidden", "この操作の権限がありません");
  }
}

export function actorRequireTenant(actor: Actor): TenantActor {
  if (actor.isSuperAdmin || actor.tenantId === null) {
    throw new DomainError("forbidden", "この操作の権限がありません");
  }
  return { ...actor, tenantId: actor.tenantId };
}

export function actorRequirePermission(
  actor: Actor,
  code: PermissionCode,
): TenantActor {
  const tenantActor = actorRequireTenant(actor);
  if (!tenantActor.isOwner && !tenantActor.permissions.includes(code)) {
    throw new DomainError("forbidden", "この操作の権限がありません");
  }
  return tenantActor;
}

export function actorRequireOwner(actor: Actor): TenantActor {
  const tenantActor = actorRequireTenant(actor);
  if (!tenantActor.isOwner) {
    throw new DomainError("forbidden", "この操作は Owner のみ実行できます");
  }
  return tenantActor;
}
