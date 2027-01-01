import { describe, expect, it } from "vitest";

import { DomainError } from "./domainError";
import { requireTextWithinLimit } from "./textLimit";

const cases = [
  { value: "a".repeat(200), maxLength: 200, accepted: true },
  { value: "a".repeat(201), maxLength: 200, accepted: false },
  { value: "あ".repeat(200), maxLength: 200, accepted: true },
  { value: "あ".repeat(201), maxLength: 200, accepted: false },
  { value: "😀".repeat(200), maxLength: 200, accepted: true },
  { value: "😀".repeat(201), maxLength: 200, accepted: false },
  { value: "a".repeat(50000), maxLength: 50000, accepted: true },
  { value: "a".repeat(50001), maxLength: 50000, accepted: false },
  { value: "", maxLength: 200, accepted: true },
  { value: null, maxLength: 200, accepted: true },
];

describe("requireTextWithinLimit", () => {
  it("accepts text up to the limit in characters and rejects longer text as invalid input", () => {
    for (const { value, maxLength, accepted } of cases) {
      const attempt = () => requireTextWithinLimit("題名", value, maxLength);
      if (accepted) {
        expect(attempt()).toBe(value);
      } else {
        let thrown: unknown;
        try {
          attempt();
        } catch (error) {
          thrown = error;
        }
        expect(thrown).toBeInstanceOf(DomainError);
        expect((thrown as DomainError).kind).toBe("invalid");
        expect((thrown as DomainError).message).toBe(
          `題名は${maxLength}文字以内で入力してください`,
        );
      }
    }
  });
});
