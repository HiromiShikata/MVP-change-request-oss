import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

type WranglerConfig = {
  ratelimits?: {
    name: string;
    namespace_id: string;
    simple: { limit: number; period: number };
  }[];
  vars?: Record<string, string>;
};

async function configOf(file: string): Promise<WranglerConfig> {
  return JSON.parse(
    await readFile(new URL(`../../${file}`, import.meta.url), "utf8"),
  ) as WranglerConfig;
}

describe("credential attempt limit configuration", () => {
  it("production wrangler config declares both bindings with the agreed limits", async () => {
    const config = await configOf("wrangler.jsonc");
    expect(config.ratelimits).toEqual([
      {
        name: "CREDENTIAL_PAIR_RATE_LIMITER",
        namespace_id: "9100001",
        simple: { limit: 10, period: 60 },
      },
      {
        name: "CREDENTIAL_IP_RATE_LIMITER",
        namespace_id: "9100002",
        simple: { limit: 60, period: 60 },
      },
    ]);
  });

  it("production wrangler config does not disable the limits", async () => {
    const config = await configOf("wrangler.jsonc");
    expect(config.vars?.CREDENTIAL_ATTEMPT_LIMIT).toBeUndefined();
  });

  it("only the local development config disables the limits", async () => {
    const config = await configOf("wrangler.local.jsonc");
    expect(config.vars?.CREDENTIAL_ATTEMPT_LIMIT).toBe("disabled");
  });
});
