export type UserStatus = "uninvited" | "invited" | "active" | "suspended";

export const USER_STATUSES: readonly UserStatus[] = [
  "uninvited",
  "invited",
  "active",
  "suspended",
];

export type User = {
  id: string;
  tenantId: string | null;
  email: string;
  name: string;
  passwordHash: string | null;
  status: UserStatus;
  isSuperAdmin: boolean;
};

export type UserSummary = {
  id: string;
  name: string;
  email: string;
  status: UserStatus;
  roles: { id: string; name: string }[];
  organizations: { id: string; name: string; isPrimary: boolean }[];
  viewableOrganizations: { id: string; name: string }[];
};

export function userEmailNormalize(email: string): string {
  return email.trim().toLowerCase();
}

export function userEmailIsValid(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export const PASSWORD_MINIMUM_LENGTH = 8;
