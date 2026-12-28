import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

describe("web design and deployment policies", () => {
  it("uses CSS variables for every color in web TSX source", async () => {
    const { glob } = await import("node:fs/promises");
    const files: string[] = [];
    for await (const file of glob("src/web/**/*.tsx")) {
      if (!file.includes(".test.") && !file.includes(".stories.")) {
        files.push(file);
      }
    }
    expect(files.length).toBeGreaterThan(0);
    const contents = await Promise.all(
      files.map((file) => readFile(file, "utf8")),
    );
    expect(contents.join("\n")).not.toMatch(/#[0-9a-f]{3,8}\b|\brgba?\(/i);
  });

  it("runs the Cloudflare deployment workflow only by workflow_dispatch", async () => {
    const workflow = await readFile(
      new URL("../../.github/workflows/cloudflare-deploy.yml", import.meta.url),
      "utf8",
    );
    const onBlock = workflow.match(/^on:\n((?:  .+\n)*)/m)?.[1] ?? "";
    expect(onBlock.match(/^  \S.*$/gm) ?? []).toEqual(["  workflow_dispatch:"]);
  });

  it("requires a production deployment target input", async () => {
    const workflow = await readFile(
      new URL("../../.github/workflows/cloudflare-deploy.yml", import.meta.url),
      "utf8",
    );
    const dispatchBlock =
      workflow.match(/^  workflow_dispatch:\n((?:    .*\n)*)/m)?.[1] ?? "";
    const deployTargetBlock =
      dispatchBlock.match(/^    inputs:\n((?:      .*\n)*)/m)?.[1] ?? "";
    const deployTarget =
      deployTargetBlock.match(
        /^      deploy_target:\n((?:        .*\n)*)/m,
      )?.[1] ?? "";

    expect(deployTarget).toMatch(/^        required: true$/m);
    expect(deployTarget).toMatch(/^        type: string$/m);
    expect(deployTarget).not.toMatch(/^        default:/m);
  });

  it("limits the deploy job to the main production signal", async () => {
    const workflow = await readFile(
      new URL("../../.github/workflows/cloudflare-deploy.yml", import.meta.url),
      "utf8",
    );
    const deployJob =
      workflow.match(
        /^  deploy:\n((?:(?:    |      |        |          ).*\n)*)/m,
      )?.[1] ?? "";

    expect(deployJob).toMatch(
      /^    if: github\.ref == 'refs\/heads\/main' && inputs\.deploy_target == 'production' && vars\.PRODUCTION_DEPLOY_ENABLED == 'true'$/m,
    );
  });

  it("uses the deployed origin for the Cloudflare worker", async () => {
    const config = await readFile(
      new URL("../../wrangler.jsonc", import.meta.url),
      "utf8",
    );
    const parsed = JSON.parse(config) as {
      vars?: { APP_ORIGIN?: string };
    };
    expect(parsed.vars?.APP_ORIGIN).toBe(
      "https://mvp-change-request.web-proxy-script.workers.dev",
    );
  });
});
