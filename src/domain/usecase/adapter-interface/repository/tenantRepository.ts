import type {
  Tenant,
  TenantStatus,
  TenantSummary,
} from "../../../entity/tenant";

export type TenantWithOwner = {
  tenantId: string;
  tenantName: string;
  ownerRoleId: string;
  ownerUserId: string;
  ownerName: string;
  ownerEmail: string;
  createdAt: string;
};

export interface TenantRepository {
  findById(id: string): Promise<Tenant | null>;
  list(): Promise<TenantSummary[]>;
  createWithOwner(tenant: TenantWithOwner): Promise<void>;
  updateStatus(id: string, status: TenantStatus): Promise<void>;
  updateSettings(
    id: string,
    settings: {
      name: string;
      aiModel: string | null;
      monthlyUsageLimit: number | null;
    },
  ): Promise<void>;
}
