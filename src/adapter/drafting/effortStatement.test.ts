import { describe, expect, it } from "vitest";

import { statesEffort, withoutEffortStatement } from "./effortStatement";

describe("statesEffort", () => {
  it.each([
    ["3人日", true],
    ["２人月", true],
    ["5日", true],
    ["２日間", true],
    ["8時間", true],
    ["3月5日", false],
    ["2024年3月5日", false],
    ["工数は未定", false],
  ])("returns %s for %s", (quote, expected) => {
    expect(statesEffort(quote)).toBe(expected);
  });
});

describe("withoutEffortStatement", () => {
  it.each([
    ["実装（3人日）。確認。", "実装。確認。"],
    ["実装。確認に2日。完了。", "実装。完了。"],
    ["予定日は3月5日。実装に2日。", "予定日は3月5日。"],
    ["（工数は未定）。確認。", "（工数は未定）。確認。"],
    ["3人日。", ""],
    ["テスト追加", "テスト追加"],
    ["確認する。テスト追加", "確認する。テスト追加"],
  ])("removes effort statements from %s", (content, expected) => {
    expect(withoutEffortStatement(content)).toBe(expected);
  });
});
