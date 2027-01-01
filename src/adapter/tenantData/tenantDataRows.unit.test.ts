import { describe, expect, it } from "vitest";

import { tenantDataRowWithoutColumns } from "./tenantDataRows";

describe("tenantDataRowWithoutColumns", () => {
  it.each([
    {
      name: "keeps every column when none is excluded",
      row: { rowid_cursor: 3, id: "a", password_hash: "hash" },
      excludedColumns: [],
      expected: { id: "a", password_hash: "hash" },
    },
    {
      name: "removes the excluded column and the cursor",
      row: { rowid_cursor: 3, id: "a", password_hash: "hash" },
      excludedColumns: ["password_hash"],
      expected: { id: "a" },
    },
    {
      name: "ignores an excluded name that the row does not have",
      row: { rowid_cursor: 1, id: "b", tenant_id: "t" },
      excludedColumns: ["token_hash"],
      expected: { id: "b", tenant_id: "t" },
    },
    {
      name: "keeps null values",
      row: { rowid_cursor: 1, id: "c", read_at: null },
      excludedColumns: [],
      expected: { id: "c", read_at: null },
    },
  ])("$name", ({ row, excludedColumns, expected }) => {
    expect(tenantDataRowWithoutColumns(row, excludedColumns)).toEqual(expected);
  });
});
