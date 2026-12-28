export type CustomerSummary = { id: string; name: string };

export interface CustomerRepository {
  list(tenantId: string): Promise<CustomerSummary[]>;
}
