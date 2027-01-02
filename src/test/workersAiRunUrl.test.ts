import { describe, expect, it } from "vitest";

import { workersAiRunUrl } from "./workersAiRunUrl";

describe("workersAiRunUrl", () => {
  it("keeps the Workers AI model path unencoded", () => {
    expect(workersAiRunUrl("account-123", "@cf/openai/gpt-oss-120b")).toBe(
      "https://api.cloudflare.com/client/v4/accounts/account-123/ai/run/@cf/openai/gpt-oss-120b",
    );
  });
});
