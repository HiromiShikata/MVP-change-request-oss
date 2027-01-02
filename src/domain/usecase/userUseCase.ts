import {
  type Actor,
  actorRequirePermission,
  type TenantActor,
} from "../entity/actor";
import { DomainError } from "../entity/domainError";
import { OWNER_ROLE_NAME, type Role } from "../entity/role";
import {
  ONE_LINE_TEXT_MAX_LENGTH,
  requireTextWithinLimit,
} from "../entity/textLimit";
import {
  type User,
  type UserStatus,
  type UserSummary,
  userEmailIsValid,
  userEmailNormalize,
} from "../entity/user";
import type { CustomerPermissionScope } from "./adapter-interface/repository/customerSystemRepository";
import type { UserUpdate } from "./adapter-interface/repository/userRepository";
import type { Dependencies } from "./dependencies";
import {
  userInvitationRequireMailer,
  userInvitationSend,
} from "./userInvitationUseCase";

export async function userVisibility(
  dependencies: Dependencies,
  actor: TenantActor,
): Promise<{ userId: string; organizationIds: string[] } | null> {
  if (actor.isOwner) {
    return null;
  }
  return {
    userId: actor.id,
    organizationIds: await dependencies.users.viewableOrganizationIds(actor.id),
  };
}

async function userRequireVisible(
  dependencies: Dependencies,
  actor: TenantActor,
  userId: string,
): Promise<User> {
  const user = await dependencies.users.findById(userId);
  if (user?.tenantId !== actor.tenantId) {
    throw new DomainError("not_found", "ユーザーが見つかりません");
  }
  const visibility = await userVisibility(dependencies, actor);
  if (visibility && visibility.userId !== userId) {
    const organizationIds = await dependencies.users.organizationIds(userId);
    if (
      !organizationIds.some((id) => visibility.organizationIds.includes(id))
    ) {
      throw new DomainError("not_found", "ユーザーが見つかりません");
    }
  }
  return user;
}

async function userRolesResolve(
  dependencies: Dependencies,
  tenantId: string,
  roleIds: string[],
): Promise<Role[]> {
  const roles = await dependencies.roles.list(tenantId);
  return roleIds.map((roleId) => {
    const role = roles.find((candidate) => candidate.id === roleId);
    if (!role) {
      throw new DomainError("not_found", "ロールが見つかりません");
    }
    return role;
  });
}

async function userOrganizationsValidate(
  dependencies: Dependencies,
  tenantId: string,
  organizationIds: string[],
): Promise<void> {
  const known = await dependencies.organizations.list(tenantId);
  if (organizationIds.some((id) => !known.some((item) => item.id === id))) {
    throw new DomainError("not_found", "組織が見つかりません");
  }
}

const USER_GRANT_CUSTOMER_SCOPES: CustomerPermissionScope[] = [
  "customer_management",
  "document_management",
  "change_request_intake",
  "user_role_management",
];

async function userRequireGrantableCustomers(
  dependencies: Dependencies,
  actor: TenantActor,
  added: Role[],
): Promise<void> {
  if (actor.isOwner) {
    return;
  }
  for (const role of added) {
    if (role.customerIds.length === 0) {
      const unrestricted = await dependencies.customerSystems.unrestricted(
        actor.tenantId,
        actor.id,
        USER_GRANT_CUSTOMER_SCOPES,
      );
      if (!unrestricted) {
        throw new DomainError(
          "forbidden",
          "自分が範囲外の顧客を持つロールは割り当てできません",
        );
      }
      continue;
    }
    for (const customerId of role.customerIds) {
      const allowed = await dependencies.customerSystems.customerAllowed(
        actor.tenantId,
        actor.id,
        customerId,
        USER_GRANT_CUSTOMER_SCOPES,
      );
      if (!allowed) {
        throw new DomainError(
          "forbidden",
          "自分が範囲外の顧客を持つロールは割り当てできません",
        );
      }
    }
  }
}

function userRequireGrantable(actor: TenantActor, added: Role[]): void {
  if (actor.isOwner) {
    return;
  }
  const exceeds = added.some(
    (role) =>
      role.name === OWNER_ROLE_NAME ||
      role.permissionCodes.some((code) => !actor.permissions.includes(code)),
  );
  if (exceeds) {
    throw new DomainError(
      "forbidden",
      "自分が持たない権限のロールは割り当てできません",
    );
  }
}

async function userRequireOrganizationsWithinView(
  dependencies: Dependencies,
  actor: TenantActor,
  added: string[],
): Promise<void> {
  if (actor.isOwner) {
    return;
  }
  const viewable = await dependencies.users.viewableOrganizationIds(actor.id);
  if (added.some((id) => !viewable.includes(id))) {
    throw new DomainError("forbidden", "閲覧できない組織は指定できません");
  }
}

export async function userList(
  dependencies: Dependencies,
  actor: Actor,
  limit: number,
  offset: number,
): Promise<{ items: UserSummary[]; total: number }> {
  const manager = actorRequirePermission(actor, "user_role_management");
  return dependencies.users.list({
    tenantId: manager.tenantId,
    visibleTo: await userVisibility(dependencies, manager),
    limit,
    offset,
  });
}

export async function userGet(
  dependencies: Dependencies,
  actor: Actor,
  userId: string,
): Promise<UserSummary> {
  const manager = actorRequirePermission(actor, "user_role_management");
  await userRequireVisible(dependencies, manager, userId);
  const summary = await dependencies.users.findSummary(userId);
  if (!summary) {
    throw new DomainError("not_found", "ユーザーが見つかりません");
  }
  return summary;
}

export async function userInvite(
  dependencies: Dependencies,
  actor: Actor,
  input: {
    email: string;
    name: string;
    roleIds: string[];
    organizationIds: string[];
  },
): Promise<UserSummary> {
  const manager = actorRequirePermission(actor, "user_role_management");
  userInvitationRequireMailer(dependencies);
  const email = userEmailNormalize(input.email);
  const name = input.name.trim();
  requireTextWithinLimit("メールアドレス", email, ONE_LINE_TEXT_MAX_LENGTH);
  if (!userEmailIsValid(email) || !name) {
    throw new DomainError("invalid", "氏名とメールアドレスを入力してください");
  }
  requireTextWithinLimit("氏名", name, ONE_LINE_TEXT_MAX_LENGTH);
  const roles = await userRolesResolve(
    dependencies,
    manager.tenantId,
    input.roleIds,
  );
  await userOrganizationsValidate(
    dependencies,
    manager.tenantId,
    input.organizationIds,
  );
  userRequireGrantable(manager, roles);
  await userRequireGrantableCustomers(dependencies, manager, roles);
  await userRequireOrganizationsWithinView(
    dependencies,
    manager,
    input.organizationIds,
  );
  const existing = await dependencies.users.findByEmail(email);
  if (
    existing &&
    (existing.tenantId !== manager.tenantId ||
      existing.status === "active" ||
      existing.status === "suspended")
  ) {
    throw new DomainError("conflict", "このメールアドレスは登録されています");
  }
  const userId = existing?.id ?? crypto.randomUUID();
  if (existing) {
    await userRequireVisible(dependencies, manager, userId);
    const summary = await dependencies.users.findSummary(userId);
    if (
      !manager.isOwner &&
      summary?.roles.some((role) => role.name === OWNER_ROLE_NAME)
    ) {
      throw new DomainError("forbidden", "Owner は Owner のみ変更できます");
    }
    await dependencies.users.update(userId, {
      name,
      status: "invited",
      roleIds: [
        ...new Set([
          ...(summary?.roles.map((role) => role.id) ?? []),
          ...input.roleIds,
        ]),
      ],
      organizationIds: input.organizationIds,
      viewableOrganizationIds:
        summary?.viewableOrganizations.map((item) => item.id) ?? [],
    });
  } else {
    await dependencies.users.create({
      id: userId,
      tenantId: manager.tenantId,
      email,
      name,
      status: "invited",
      roleIds: input.roleIds,
      organizationIds: input.organizationIds,
      createdAt: dependencies.now().toISOString(),
    });
  }
  await userInvitationSend(
    dependencies,
    { tenantId: manager.tenantId, userId, email },
    manager.id,
  );
  const summary = await dependencies.users.findSummary(userId);
  if (!summary) {
    throw new DomainError("not_found", "ユーザーが見つかりません");
  }
  return summary;
}

export async function userInvitationResend(
  dependencies: Dependencies,
  actor: Actor,
  userId: string,
): Promise<void> {
  const manager = actorRequirePermission(actor, "user_role_management");
  const user = await userRequireVisible(dependencies, manager, userId);
  if (user.status !== "uninvited" && user.status !== "invited") {
    throw new DomainError("conflict", "招待できるのは未登録のユーザーです");
  }
  await userInvitationSend(
    dependencies,
    { tenantId: manager.tenantId, userId, email: user.email },
    manager.id,
  );
  await dependencies.users.updateStatus(userId, "invited");
}

function userMergeHidden(
  requested: string[],
  current: string[],
  visible: string[] | null,
): string[] {
  const hidden = visible
    ? current.filter((id) => !visible.includes(id))
    : ([] as string[]);
  return [...new Set([...requested, ...hidden])];
}

export async function userUpdate(
  dependencies: Dependencies,
  actor: Actor,
  userId: string,
  input: UserUpdate,
): Promise<UserSummary> {
  const manager = actorRequirePermission(actor, "user_role_management");
  const user = await userRequireVisible(dependencies, manager, userId);
  const name = input.name.trim();
  if (!name) {
    throw new DomainError("invalid", "氏名を入力してください");
  }
  requireTextWithinLimit("氏名", name, ONE_LINE_TEXT_MAX_LENGTH);
  const status: UserStatus = input.status;
  if (status === "active" && !user.passwordHash) {
    throw new DomainError("invalid", "パスワードが未設定のユーザーです");
  }
  const roles = await userRolesResolve(
    dependencies,
    manager.tenantId,
    input.roleIds,
  );
  await userOrganizationsValidate(dependencies, manager.tenantId, [
    ...input.organizationIds,
    ...input.viewableOrganizationIds,
  ]);
  const currentRoles = await dependencies.roles.findByUserId(userId);
  const added = roles.filter(
    (role) => !currentRoles.some((current) => current.id === role.id),
  );
  userRequireGrantable(manager, added);
  await userRequireGrantableCustomers(dependencies, manager, added);
  const wasOwner = currentRoles.some((role) => role.name === OWNER_ROLE_NAME);
  const staysOwner = roles.some((role) => role.name === OWNER_ROLE_NAME);
  if (!manager.isOwner && wasOwner) {
    throw new DomainError("forbidden", "Owner は Owner のみ変更できます");
  }
  if (
    wasOwner &&
    user.status === "active" &&
    (!staysOwner || status !== "active") &&
    (await dependencies.users.countActiveOwners(manager.tenantId)) <= 1
  ) {
    throw new DomainError("conflict", "最後の Owner は停止も解除もできません");
  }
  const currentOrganizationIds =
    await dependencies.users.organizationIds(userId);
  const currentViewableIds =
    await dependencies.users.viewableOrganizationIds(userId);
  await userRequireOrganizationsWithinView(dependencies, manager, [
    ...input.organizationIds.filter(
      (id) => !currentOrganizationIds.includes(id),
    ),
    ...input.viewableOrganizationIds.filter(
      (id) => !currentViewableIds.includes(id),
    ),
  ]);
  const visible = manager.isOwner
    ? null
    : await dependencies.users.viewableOrganizationIds(manager.id);
  await dependencies.users.update(userId, {
    name,
    status,
    roleIds: input.roleIds,
    organizationIds: userMergeHidden(
      input.organizationIds,
      currentOrganizationIds,
      visible,
    ),
    viewableOrganizationIds: userMergeHidden(
      input.viewableOrganizationIds,
      currentViewableIds,
      visible,
    ),
  });
  if (status === "suspended") {
    await dependencies.sessions.deleteByUserId(userId);
  }
  const summary = await dependencies.users.findSummary(userId);
  if (!summary) {
    throw new DomainError("not_found", "ユーザーが見つかりません");
  }
  return summary;
}
