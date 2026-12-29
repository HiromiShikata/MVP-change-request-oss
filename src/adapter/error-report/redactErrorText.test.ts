import { describe, expect, it } from "vitest";

import { redactErrorText } from "@/adapter/error-report/redactErrorText";

describe("redactErrorText", () => {
  it.each([
    {
      name: "keeps a plain message",
      text: "Cannot read properties of undefined",
      secrets: [],
      expected: "Cannot read properties of undefined",
    },
    {
      name: "replaces a configured secret value wherever it appears",
      text: "sign failed with wJalrXUtnFEMI/K7MDENG and retried",
      secrets: ["wJalrXUtnFEMI/K7MDENG"],
      expected: "sign failed with [redacted] and retried",
    },
    {
      name: "ignores an empty configured secret",
      text: "plain",
      secrets: [""],
      expected: "plain",
    },
    {
      name: "replaces an email address",
      text: "user person@example.com was rejected",
      secrets: [],
      expected: "user [email] was rejected",
    },
    {
      name: "drops the query string and fragment of a URL",
      text: "fetch https://idp.example.test/token?code=abc&state=xyz#frag failed",
      secrets: [],
      expected: "fetch https://idp.example.test/token[query] failed",
    },
    {
      name: "redacts the value of a sensitive key",
      text: "password=hunter2 token: abc123 cookie=session_id",
      secrets: [],
      expected: "password=[redacted] token: [redacted] cookie=[redacted]",
    },
    {
      name: "replaces a long opaque token",
      text: "bad header Bearer 0123456789abcdefABCDEF0123",
      secrets: [],
      expected: "bad header Bearer [token]",
    },
    {
      name: "replaces control characters with a space",
      text: "line one\nline two\t end",
      secrets: [],
      expected: "line one line two  end",
    },
    {
      name: "truncates to 300 characters",
      text: "word ".repeat(100),
      secrets: [],
      expected: "word ".repeat(100).slice(0, 300),
    },
  ])("$name", ({ text, secrets, expected }) => {
    expect(redactErrorText(text, secrets)).toBe(expected);
  });
});
