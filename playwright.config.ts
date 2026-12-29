import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "src",
  testMatch: "**/*.spec.ts",
  use: { baseURL: "http://127.0.0.1:6006" },
  webServer: {
    command: "node scripts/serve-storybook-static.mjs",
    url: "http://127.0.0.1:6006/index.json",
    reuseExistingServer: false,
  },
});
