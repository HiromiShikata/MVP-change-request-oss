import { documentFileKeyPrefix } from "../../domain/entity/documentFileKey";
import type { TenantDataDeleter } from "../../domain/usecase/adapter-interface/tenantDataDeleter";
import {
  quoteTenantDataIdentifier,
  TENANT_DATA_AUDIT_LOG_PERMIT_TABLE,
  TENANT_DATA_TABLES,
} from "./tenantDataTables";

const R2_DELETE_BATCH_KEY_COUNT = 1000;

export class D1R2TenantDataDeleter implements TenantDataDeleter {
  constructor(
    private readonly database: D1Database,
    private readonly files: R2Bucket,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async deleteAllTenantData(tenantId: string): Promise<void> {
    await this.database.batch([
      this.database
        .prepare(
          `INSERT OR IGNORE INTO ${quoteTenantDataIdentifier(TENANT_DATA_AUDIT_LOG_PERMIT_TABLE)} (tenant_id, granted_at) VALUES (?, ?)`,
        )
        .bind(tenantId, this.now().toISOString()),
      ...TENANT_DATA_TABLES.filter((table) => table.deletion === "delete").map(
        (table) =>
          this.database
            .prepare(
              `DELETE FROM ${quoteTenantDataIdentifier(table.table)} WHERE ${table.tenantScopeSql}`,
            )
            .bind(tenantId),
      ),
    ]);
    await this.deleteTenantFiles(tenantId);
  }

  private async deleteTenantFiles(tenantId: string): Promise<void> {
    const prefix = documentFileKeyPrefix(tenantId);
    for (;;) {
      const listed = await this.files.list({
        prefix,
        limit: R2_DELETE_BATCH_KEY_COUNT,
      });
      if (listed.objects.length === 0) return;
      await this.files.delete(listed.objects.map((object) => object.key));
    }
  }
}
