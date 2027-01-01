import { documentFileKeyPrefix } from "../../domain/entity/documentFileKey";
import type {
  TenantDataExporter,
  TenantDataExportFile,
} from "../../domain/usecase/adapter-interface/tenantDataExporter";
import {
  TENANT_DATA_ROW_CURSOR_COLUMN,
  tenantDataRowWithoutColumns,
} from "./tenantDataRows";
import {
  quoteTenantDataIdentifier,
  TENANT_DATA_TABLES,
  type TenantDataTable,
} from "./tenantDataTables";
import {
  readableStreamChunks,
  type ZipStoreEntry,
  zipStoreStream,
} from "./zipArchive";

const EXPORT_FILE_NAME = "tenant-data.zip";
const EXPORT_PAGE_ROW_COUNT = 500;

const encoder = new TextEncoder();

export class D1R2TenantDataExporter implements TenantDataExporter {
  constructor(
    private readonly database: D1Database,
    private readonly files: R2Bucket,
  ) {}

  async exportAllTenantData(tenantId: string): Promise<TenantDataExportFile> {
    return {
      fileName: EXPORT_FILE_NAME,
      mediaType: "application/zip",
      body: zipStoreStream(this.entries(tenantId)),
    };
  }

  private async *entries(tenantId: string): AsyncGenerator<ZipStoreEntry> {
    for (const table of TENANT_DATA_TABLES) {
      if (table.export.kind !== "exported") continue;
      yield {
        name: `tables/${table.table}.jsonl`,
        chunks: this.tableJsonLines(
          tenantId,
          table,
          table.export.excludedColumns,
        ),
      };
    }
    const prefix = documentFileKeyPrefix(tenantId);
    let cursor: string | undefined;
    do {
      const listed = await this.files.list({ prefix, cursor });
      for (const object of listed.objects) {
        yield {
          name: `files/${object.key.slice(prefix.length)}`,
          chunks: this.fileChunks(object.key),
        };
      }
      cursor = listed.truncated ? listed.cursor : undefined;
    } while (cursor !== undefined);
  }

  private async *tableJsonLines(
    tenantId: string,
    table: TenantDataTable,
    excludedColumns: readonly string[],
  ): AsyncGenerator<Uint8Array> {
    const selectSql = `SELECT rowid AS ${TENANT_DATA_ROW_CURSOR_COLUMN}, * FROM ${quoteTenantDataIdentifier(table.table)} WHERE (${table.tenantScopeSql}) AND rowid > ? ORDER BY rowid LIMIT ?`;
    let cursor = 0;
    for (;;) {
      const result = await this.database
        .prepare(selectSql)
        .bind(tenantId, cursor, EXPORT_PAGE_ROW_COUNT)
        .all<Record<string, unknown>>();
      const rows = result.results;
      if (rows.length === 0) return;
      const lines = rows
        .map(
          (row) =>
            `${JSON.stringify(tenantDataRowWithoutColumns(row, excludedColumns))}\n`,
        )
        .join("");
      yield encoder.encode(lines);
      const lastRow = rows[rows.length - 1];
      if (lastRow === undefined) return;
      cursor = Number(lastRow[TENANT_DATA_ROW_CURSOR_COLUMN]);
      if (rows.length < EXPORT_PAGE_ROW_COUNT) return;
    }
  }

  private async *fileChunks(key: string): AsyncGenerator<Uint8Array> {
    const object = await this.files.get(key);
    if (object === null) {
      throw new Error(`tenant file was removed during export: ${key}`);
    }
    yield* readableStreamChunks(object.body);
  }
}
