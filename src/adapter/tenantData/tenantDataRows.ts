export const TENANT_DATA_ROW_CURSOR_COLUMN = "rowid_cursor";

export function tenantDataRowWithoutColumns(
  row: Record<string, unknown>,
  excludedColumns: readonly string[],
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [column, value] of Object.entries(row)) {
    if (column === TENANT_DATA_ROW_CURSOR_COLUMN) continue;
    if (excludedColumns.includes(column)) continue;
    result[column] = value;
  }
  return result;
}
