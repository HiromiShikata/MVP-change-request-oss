import { type Actor, actorRequirePermission } from "../entity/actor";
import { DomainError } from "../entity/domainError";
import type { Organization } from "../entity/organization";
import {
  ONE_LINE_TEXT_MAX_LENGTH,
  requireTextWithinLimit,
} from "../entity/textLimit";
import type { Dependencies } from "./dependencies";
import { userVisibility } from "./userUseCase";

export async function organizationList(
  dependencies: Dependencies,
  actor: Actor,
): Promise<Organization[]> {
  const manager = actorRequirePermission(actor, "user_role_management");
  const visibility = await userVisibility(dependencies, manager);
  const organizations = await dependencies.organizations.list(manager.tenantId);
  return visibility
    ? organizations.filter((item) =>
        visibility.organizationIds.includes(item.id),
      )
    : organizations;
}

async function organizationRequire(
  dependencies: Dependencies,
  actor: Actor,
  id: string,
): Promise<{ tenantId: string; organization: Organization }> {
  const manager = actorRequirePermission(actor, "user_role_management");
  const organization = (await organizationList(dependencies, actor)).find(
    (item) => item.id === id,
  );
  if (!organization) {
    throw new DomainError("not_found", "組織が見つかりません");
  }
  return { tenantId: manager.tenantId, organization };
}

async function organizationValidate(
  dependencies: Dependencies,
  tenantId: string,
  id: string,
  input: { name: string; code: string },
): Promise<Organization> {
  const name = input.name.trim();
  const code = input.code.trim();
  if (!name || !code) {
    throw new DomainError("invalid", "組織コードと組織名を入力してください");
  }
  requireTextWithinLimit("組織名", name, ONE_LINE_TEXT_MAX_LENGTH);
  requireTextWithinLimit("組織コード", code, ONE_LINE_TEXT_MAX_LENGTH);
  const sameCode = await dependencies.organizations.findByCode(tenantId, code);
  if (sameCode && sameCode.id !== id) {
    throw new DomainError("conflict", "同じ組織コードがあります");
  }
  return { id, name, code };
}

export async function organizationCreate(
  dependencies: Dependencies,
  actor: Actor,
  input: { name: string; code: string },
): Promise<Organization> {
  const manager = actorRequirePermission(actor, "user_role_management");
  if (!manager.isOwner) {
    throw new DomainError("forbidden", "組織の追加は Owner のみ実行できます");
  }
  const organization = await organizationValidate(
    dependencies,
    manager.tenantId,
    crypto.randomUUID(),
    input,
  );
  await dependencies.organizations.create(
    manager.tenantId,
    organization,
    dependencies.now().toISOString(),
  );
  return organization;
}

export async function organizationUpdate(
  dependencies: Dependencies,
  actor: Actor,
  id: string,
  input: { name: string; code: string },
): Promise<Organization> {
  const { tenantId } = await organizationRequire(dependencies, actor, id);
  const organization = await organizationValidate(
    dependencies,
    tenantId,
    id,
    input,
  );
  await dependencies.organizations.update(organization);
  return organization;
}

export async function organizationDelete(
  dependencies: Dependencies,
  actor: Actor,
  id: string,
): Promise<void> {
  await organizationRequire(dependencies, actor, id);
  await dependencies.organizations.delete(id);
}
