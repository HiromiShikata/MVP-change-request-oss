export type TenantStatus = "active" | "suspended";

export type Tenant = {
  id: string;
  name: string;
  status: TenantStatus;
  aiModel: string | null;
  monthlyUsageLimit: number | null;
  createdAt: string;
};

export type TenantSummary = {
  id: string;
  name: string;
  status: TenantStatus;
  userCount: number;
  createdAt: string;
};
