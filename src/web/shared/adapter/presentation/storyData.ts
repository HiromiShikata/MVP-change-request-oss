import type {
  Actor,
  Organization,
  PermissionScope,
  Role,
  UserNotification,
  UserSummary,
} from "../../domain/types";

export const storyPermissionScopes: PermissionScope[] = [
  { code: "change_request_intake", name: "改修依頼の受付" },
  { code: "draft_review", name: "整理結果の確認と確定" },
  { code: "estimate_management", name: "見積の管理" },
  { code: "document_management", name: "資料の管理" },
  { code: "customer_management", name: "顧客と導入システムの管理" },
  { code: "user_role_management", name: "ユーザーとロールの管理" },
  { code: "tenant_settings", name: "テナント設定の管理" },
];

export const storyRoles: Role[] = [
  {
    id: "owner",
    name: "Owner",
    fixed: 1,
    permissionCodes: [],
    customerIds: [],
  },
];

export const storyOrganization: Organization = {
  id: "dev",
  name: "部門 A",
  code: "DEV",
};

export const storyOrganizations: Organization[] = [storyOrganization];

export const storyMember: UserSummary = {
  id: "staff-user",
  name: "Staff A",
  email: "staff@example.com",
  status: "active",
  roles: [],
  organizations: [{ id: "dev", name: "部門 A", isPrimary: true }],
  viewableOrganizations: [],
};

export const storyUsers: UserSummary[] = [
  {
    id: "owner-user",
    name: "Owner A",
    email: "admin@example.com",
    status: "active",
    roles: [{ id: "owner", name: "Owner" }],
    organizations: [],
    viewableOrganizations: [],
  },
  storyMember,
];

export const storyOwner: Actor = {
  id: "owner-user",
  name: "Owner A",
  email: "admin@example.com",
  tenantId: "example",
  tenantName: "Example Co., Ltd.",
  isSuperAdmin: false,
  isOwner: true,
  permissions: [],
};

export const storyNotifications: UserNotification[] = [
  {
    id: "accepted",
    message: "Staff A さんが招待を受け付けました",
    readAt: null,
    createdAt: "2026-12-26T01:00:00.000Z",
  },
];
