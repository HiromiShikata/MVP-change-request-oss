import {
  type Actor,
  actorRequirePermission,
  actorRequireTenant,
} from "../entity/actor";
import { DomainError } from "../entity/domainError";
import {
  ONE_LINE_TEXT_MAX_LENGTH,
  requireTextWithinLimit,
} from "../entity/textLimit";
import type { CustomerPermissionScope } from "./adapter-interface/repository/customerSystemRepository";
import type { Dependencies } from "./dependencies";

const repository = (dependencies: Dependencies) => dependencies.customerSystems;
const allowedScopes = (actor: Actor, scopes: CustomerPermissionScope[]) =>
  actor.isOwner ? scopes : scopes;
function requireFilledName(name: string, label: string): string {
  if (name.trim() === "")
    throw new DomainError("invalid", "入力内容を確認してください");
  return requireTextWithinLimit(label, name, ONE_LINE_TEXT_MAX_LENGTH);
}
export async function customerList(dependencies: Dependencies, actor: Actor) {
  const tenant =
    actor.isOwner ||
    actor.permissions.includes("customer_management") ||
    actor.permissions.includes("user_role_management")
      ? actorRequireTenant(actor)
      : actorRequirePermission(actor, "customer_management");
  const scopes: CustomerPermissionScope[] =
    actor.isOwner || actor.permissions.includes("user_role_management")
      ? ["user_role_management"]
      : ["customer_management"];
  return repository(dependencies).listCustomers(
    tenant.tenantId,
    actor.id,
    allowedScopes(actor, scopes),
  );
}
export async function customerCreate(
  dependencies: Dependencies,
  actor: Actor,
  input: { name: string; status?: "active" | "inactive" },
) {
  const tenant = actorRequirePermission(actor, "customer_management");
  const name = requireFilledName(input.name, "顧客名");
  try {
    return await repository(dependencies).createCustomer(
      tenant.tenantId,
      name,
      input.status ?? "active",
    );
  } catch (error) {
    if (String(error).includes("UNIQUE"))
      throw new DomainError("conflict", "同じ顧客名があります");
    throw error;
  }
}
export async function customerGet(
  dependencies: Dependencies,
  actor: Actor,
  id: string,
) {
  const tenant = actorRequirePermission(actor, "customer_management");
  const result = await repository(dependencies).getCustomer(
    tenant.tenantId,
    actor.id,
    ["customer_management"],
    id,
  );
  if (!result) throw new DomainError("not_found", "顧客が見つかりません");
  return result;
}
export async function customerUpdate(
  dependencies: Dependencies,
  actor: Actor,
  id: string,
  input: { name: string; status: "active" | "inactive" },
) {
  const tenant = actorRequirePermission(actor, "customer_management");
  if (
    !(await repository(dependencies).customerAllowed(
      tenant.tenantId,
      actor.id,
      id,
      ["customer_management"],
    ))
  )
    throw new DomainError("not_found", "顧客が見つかりません");
  try {
    const result = await repository(dependencies).updateCustomer(
      tenant.tenantId,
      id,
      requireFilledName(input.name, "顧客名"),
      input.status,
    );
    if (!result) throw new DomainError("not_found", "顧客が見つかりません");
    return result;
  } catch (error) {
    if (error instanceof DomainError) throw error;
    if (String(error).includes("UNIQUE"))
      throw new DomainError("conflict", "同じ顧客名があります");
    throw error;
  }
}
export async function systemCreate(
  dependencies: Dependencies,
  actor: Actor,
  customerId: string,
  input: { name: string; product: string | null; version: string | null },
) {
  const tenant = actorRequirePermission(actor, "customer_management");
  if (
    !(await repository(dependencies).customerAllowed(
      tenant.tenantId,
      actor.id,
      customerId,
      ["customer_management"],
    ))
  )
    throw new DomainError("not_found", "顧客が見つかりません");
  return repository(dependencies).createSystem(
    tenant.tenantId,
    customerId,
    requireFilledName(input.name, "システム名"),
    requireTextWithinLimit("製品名", input.product, ONE_LINE_TEXT_MAX_LENGTH),
    requireTextWithinLimit("版", input.version, ONE_LINE_TEXT_MAX_LENGTH),
  );
}
export async function systemUpdate(
  dependencies: Dependencies,
  actor: Actor,
  systemId: string,
  input: { name: string; product: string | null; version: string | null },
) {
  const tenant = actorRequirePermission(actor, "customer_management");
  const customerAllowed = await repository(dependencies).customerAllowed(
    tenant.tenantId,
    actor.id,
    systemId,
    ["customer_management"],
  );
  if (!customerAllowed)
    throw new DomainError("not_found", "システムが見つかりません");
  const result = await repository(dependencies).updateSystem(
    tenant.tenantId,
    systemId,
    requireFilledName(input.name, "システム名"),
    requireTextWithinLimit("製品名", input.product, ONE_LINE_TEXT_MAX_LENGTH),
    requireTextWithinLimit("版", input.version, ONE_LINE_TEXT_MAX_LENGTH),
  );
  if (!result) throw new DomainError("not_found", "システムが見つかりません");
  return result;
}
export async function systemList(dependencies: Dependencies, actor: Actor) {
  const tenant = actorRequireTenant(actor);
  const scopes: CustomerPermissionScope[] = [
    "customer_management",
    "document_management",
    "change_request_intake",
  ].filter(
    (scope) =>
      actor.isOwner ||
      actor.permissions.includes(scope as CustomerPermissionScope),
  ) as CustomerPermissionScope[];
  if (!actor.isOwner && scopes.length === 0)
    throw new DomainError("forbidden", "この操作の権限がありません");
  return repository(dependencies).listSystems(
    tenant.tenantId,
    actor.id,
    scopes,
  );
}
