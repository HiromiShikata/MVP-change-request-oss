import {
  type Actor,
  actorRequirePermission,
  actorRequireSuperAdmin,
} from "../entity/actor";
import { DomainError } from "../entity/domainError";
import type { Tenant, TenantStatus, TenantSummary } from "../entity/tenant";
import {
  ONE_LINE_TEXT_MAX_LENGTH,
  requireTextWithinLimit,
} from "../entity/textLimit";
import { userEmailIsValid, userEmailNormalize } from "../entity/user";
import type { Dependencies } from "./dependencies";
import {
  userInvitationRequireMailer,
  userInvitationSend,
} from "./userInvitationUseCase";

export type TenantSettings = {
  name: string;
  aiModel: string | null;
  monthlyUsageLimit: number | null;
};

export async function tenantList(
  dependencies: Dependencies,
  actor: Actor,
): Promise<TenantSummary[]> {
  actorRequireSuperAdmin(actor);
  return dependencies.tenants.list();
}

export async function tenantCreate(
  dependencies: Dependencies,
  actor: Actor,
  input: { name: string; ownerName: string; ownerEmail: string },
): Promise<{ id: string; name: string }> {
  actorRequireSuperAdmin(actor);
  userInvitationRequireMailer(dependencies);
  const name = input.name.trim();
  const ownerName = input.ownerName.trim();
  const ownerEmail = userEmailNormalize(input.ownerEmail);
  requireTextWithinLimit(
    "メールアドレス",
    ownerEmail,
    ONE_LINE_TEXT_MAX_LENGTH,
  );
  if (!name || !ownerName || !userEmailIsValid(ownerEmail)) {
    throw new DomainError("invalid", "入力内容を確認してください");
  }
  requireTextWithinLimit("テナント名", name, ONE_LINE_TEXT_MAX_LENGTH);
  requireTextWithinLimit("担当者名", ownerName, ONE_LINE_TEXT_MAX_LENGTH);
  if (await dependencies.users.findByEmail(ownerEmail)) {
    throw new DomainError("conflict", "このメールアドレスは登録されています");
  }
  const tenant = {
    tenantId: crypto.randomUUID(),
    tenantName: name,
    ownerRoleId: crypto.randomUUID(),
    ownerUserId: crypto.randomUUID(),
    ownerName,
    ownerEmail,
    createdAt: dependencies.now().toISOString(),
  };
  await dependencies.tenants.createWithOwner(tenant);
  await userInvitationSend(
    dependencies,
    {
      tenantId: tenant.tenantId,
      userId: tenant.ownerUserId,
      email: ownerEmail,
    },
    actor.id,
  );
  return { id: tenant.tenantId, name };
}

export async function tenantStatusUpdate(
  dependencies: Dependencies,
  actor: Actor,
  id: string,
  status: TenantStatus,
): Promise<Tenant> {
  actorRequireSuperAdmin(actor);
  const tenant = await dependencies.tenants.findById(id);
  if (!tenant) {
    throw new DomainError("not_found", "テナントが見つかりません");
  }
  await dependencies.tenants.updateStatus(id, status);
  return { ...tenant, status };
}

async function tenantSettingsOf(
  dependencies: Dependencies,
  tenantId: string,
): Promise<TenantSettings> {
  const tenant = await dependencies.tenants.findById(tenantId);
  if (!tenant) {
    throw new DomainError("not_found", "テナントが見つかりません");
  }
  return {
    name: tenant.name,
    aiModel: tenant.aiModel,
    monthlyUsageLimit: tenant.monthlyUsageLimit,
  };
}

export type TenantSettingsView = TenantSettings & { aiModelInUse: boolean };

export async function tenantSettingsGet(
  dependencies: Dependencies,
  actor: Actor,
): Promise<TenantSettingsView> {
  const manager = actorRequirePermission(actor, "tenant_settings");
  return {
    ...(await tenantSettingsOf(dependencies, manager.tenantId)),
    aiModelInUse: dependencies.draftingModel.honorsRequestModel === true,
  };
}

export async function tenantSettingsUpdate(
  dependencies: Dependencies,
  actor: Actor,
  input: TenantSettings,
): Promise<TenantSettings> {
  const manager = actorRequirePermission(actor, "tenant_settings");
  const name = input.name.trim();
  const aiModel = input.aiModel?.trim() || null;
  const limit = input.monthlyUsageLimit;
  if (!name || (limit !== null && (!Number.isInteger(limit) || limit < 0))) {
    throw new DomainError("invalid", "入力内容を確認してください");
  }
  requireTextWithinLimit("テナント名", name, ONE_LINE_TEXT_MAX_LENGTH);
  requireTextWithinLimit("AI モデル", aiModel, ONE_LINE_TEXT_MAX_LENGTH);
  await dependencies.tenants.updateSettings(manager.tenantId, {
    name,
    aiModel,
    monthlyUsageLimit: limit,
  });
  return tenantSettingsOf(dependencies, manager.tenantId);
}
