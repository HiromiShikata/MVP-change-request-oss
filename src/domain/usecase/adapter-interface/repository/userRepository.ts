import type { User, UserStatus, UserSummary } from "../../../entity/user";

export type UserUpdate = {
  name: string;
  status: UserStatus;
  roleIds: string[];
  organizationIds: string[];
  viewableOrganizationIds: string[];
};

export type UserCreate = {
  id: string;
  tenantId: string;
  email: string;
  name: string;
  status: UserStatus;
  roleIds: string[];
  organizationIds: string[];
  createdAt: string;
};

export type UserListQuery = {
  tenantId: string;
  visibleTo: { userId: string; organizationIds: string[] } | null;
  limit: number;
  offset: number;
};

export interface UserRepository {
  findById(id: string): Promise<User | null>;
  findByEmail(email: string): Promise<User | null>;
  findSummary(id: string): Promise<UserSummary | null>;
  list(query: UserListQuery): Promise<{ items: UserSummary[]; total: number }>;
  create(user: UserCreate): Promise<void>;
  update(userId: string, update: UserUpdate): Promise<void>;
  updateName(userId: string, name: string): Promise<void>;
  updatePasswordHash(userId: string, passwordHash: string): Promise<void>;
  updateStatus(userId: string, status: UserStatus): Promise<void>;
  viewableOrganizationIds(userId: string): Promise<string[]>;
  organizationIds(userId: string): Promise<string[]>;
  countActiveOwners(tenantId: string): Promise<number>;
}
