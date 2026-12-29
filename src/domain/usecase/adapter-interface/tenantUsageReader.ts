export interface TenantUsageReader {
  countUsers(tenantId: string): Promise<number>;
  countAiDraftsSince(tenantId: string, sinceAt: string): Promise<number>;
}
