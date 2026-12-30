import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { unstable_readConfig } from "wrangler";

const repositoryRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const configPaths = ["wrangler.jsonc", "wrangler.local.jsonc"].map((file) =>
  resolve(repositoryRoot, file),
);

describe("Wrangler asset configuration", () => {
  it.each(configPaths)("configures API requests for %s", (configPath) => {
    const config = unstable_readConfig({ config: configPath });

    expect(config.assets?.run_worker_first).toContain("/api/*");
    expect(config.assets?.not_found_handling).toBe("single-page-application");
  });
});
