import type {
  CustomerRepository,
  CustomerSummary,
} from "../../../domain/usecase/adapter-interface/repository/customerRepository";

export class D1CustomerRepository implements CustomerRepository {
  constructor(private readonly database: D1Database) {}

  async list(tenantId: string): Promise<CustomerSummary[]> {
    const rows = await this.database
      .prepare(
        "SELECT id, name FROM customers WHERE tenant_id = ? ORDER BY name",
      )
      .bind(tenantId)
      .all<CustomerSummary>();
    return rows.results;
  }
}
