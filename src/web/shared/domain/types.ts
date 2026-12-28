export type { Actor } from "../../../domain/entity/actor";
export type { Organization } from "../../../domain/entity/organization";
export type {
  PermissionCode,
  PermissionScope,
} from "../../../domain/entity/permissionScope";
export type { Role } from "../../../domain/entity/role";
export type { TenantSummary } from "../../../domain/entity/tenant";
export type { UserStatus, UserSummary } from "../../../domain/entity/user";
export type { UserNotification } from "../../../domain/entity/userNotification";

export type RowError = { line: number; message: string };

export type FormFailure = { message: string; rows: RowError[] };
