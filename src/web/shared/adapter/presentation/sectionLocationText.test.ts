import { describe, expect, it } from "vitest";
import { sectionLocationText } from "./sectionLocationText";

describe("sectionLocationText", () => {
  it("returns plain, non-empty location segments", () => {
    const cases = [
      {
        input:
          "[2.308.0](https://github.com/o/r/compare/v2.307.1...v2.308.0) (2026-12-27) / / Features",
        expected: "2.308.0 (2026-12-27) / Features",
      },
      {
        input: "CHANGELOG.md / 改修履歴",
        expected: "CHANGELOG.md / 改修履歴",
      },
      {
        input:
          "a / [1.127.0](https://github.com/o/r/compare/v1.126.3...v1.127.0) (2026-07-23) / [1.126.1](https://github.com/o/r/compare/v1.126.0...v1.126.1) (2026-07-20) / Bug Fixes",
        expected: "a / 1.127.0 (2026-07-23) / 1.126.1 (2026-07-20) / Bug Fixes",
      },
      { input: "", expected: "" },
    ];

    for (const { input, expected } of cases) {
      const output = sectionLocationText(input);
      expect(output).toBe(expected);
      expect(output).not.toContain("](");
      expect(output).not.toContain("https://");
    }
  });
});
