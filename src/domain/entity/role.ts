import type { PermissionCode } from "./permissionScope";

export const OWNER_ROLE_NAME = "Owner";

export type Role = {
  id: string;
  name: string;
  fixed: 0 | 1;
  permissionCodes: PermissionCode[];
  customerIds: string[];
};
