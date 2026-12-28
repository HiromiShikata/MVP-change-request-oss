export interface TenantDataDeleter {
  deleteAllTenantData(tenantId: string): Promise<void>;
}
