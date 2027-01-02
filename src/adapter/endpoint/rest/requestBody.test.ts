import { describe, expect, it } from "vitest";

import { DomainError } from "../../../domain/entity/domainError";
import { requestBodyBoolean } from "./requestBody";

describe("requestBodyBoolean", () => {
  it.each([
    { value: true, expected: true },
    { value: false, expected: false },
  ])("returns the boolean $value", ({ value, expected }) => {
    expect(requestBodyBoolean({ stopped: value }, "stopped")).toBe(expected);
  });

  it.each([
    { label: "a string", value: "true" },
    { label: "a number", value: 1 },
    { label: "null", value: null },
    { label: "an object", value: {} },
    { label: "a missing key", value: undefined },
  ])("rejects $label as invalid input", ({ value }) => {
    const error = (() => {
      try {
        requestBodyBoolean({ stopped: value }, "stopped");
        return undefined;
      } catch (thrown: unknown) {
        return thrown;
      }
    })();

    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).kind).toBe("invalid");
  });
});
