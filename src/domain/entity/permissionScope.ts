export const PERMISSION_CODES = [
  "change_request_intake",
  "draft_review",
  "estimate_management",
  "document_management",
  "customer_management",
  "user_role_management",
  "tenant_settings",
] as const;

export type PermissionCode = (typeof PERMISSION_CODES)[number];

export type PermissionScope = { code: PermissionCode; name: string };

export function isPermissionCode(value: string): value is PermissionCode {
  return (PERMISSION_CODES as readonly string[]).includes(value);
}
