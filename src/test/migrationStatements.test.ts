import { describe, expect, it } from "vitest";

import { splitSqlStatements } from "./migrationStatements";

describe("splitSqlStatements", () => {
  it("splits migration SQL at each statement end and keeps semicolons inside strings, identifiers and trigger or CASE bodies whole", () => {
    const cases: { sql: string; expected: string[] }[] = [
      { sql: "", expected: [] },
      {
        sql: "CREATE TABLE a (x TEXT); INSERT INTO a VALUES (1);",
        expected: ["CREATE TABLE a (x TEXT)", "INSERT INTO a VALUES (1)"],
      },
      {
        sql: "INSERT INTO a VALUES ('a;b'); INSERT INTO a VALUES ('it''s; ok');",
        expected: [
          "INSERT INTO a VALUES ('a;b')",
          "INSERT INTO a VALUES ('it''s; ok')",
        ],
      },
      {
        sql: 'CREATE TABLE "x;y" (z TEXT); SELECT 1;',
        expected: ['CREATE TABLE "x;y" (z TEXT)', "SELECT 1"],
      },
      {
        sql: "CREATE TRIGGER t AFTER INSERT ON a BEGIN UPDATE b SET c = 1; INSERT INTO d VALUES (1); END; SELECT 1;",
        expected: [
          "CREATE TRIGGER t AFTER INSERT ON a BEGIN UPDATE b SET c = 1; INSERT INTO d VALUES (1); END",
          "SELECT 1",
        ],
      },
      {
        sql: "-- first; comment\nSELECT 1; /* block; comment */ SELECT 2; -- trailing; comment",
        expected: ["SELECT 1", "SELECT 2"],
      },
      {
        sql: "INSERT INTO a VALUES ('a--b;c'); INSERT INTO a VALUES ('/* not; a comment */');",
        expected: [
          "INSERT INTO a VALUES ('a--b;c')",
          "INSERT INTO a VALUES ('/* not; a comment */')",
        ],
      },
      {
        sql: "UPDATE a SET b = CASE WHEN c THEN 1 ELSE 2 END; SELECT 1;",
        expected: [
          "UPDATE a SET b = CASE WHEN c THEN 1 ELSE 2 END",
          "SELECT 1",
        ],
      },
    ];
    for (const { sql, expected } of cases) {
      expect(splitSqlStatements(sql)).toEqual(expected);
    }
  });
});
