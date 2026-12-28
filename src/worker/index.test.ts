import { describe, expect, it } from "vitest";

import { type Env, handleRequest } from "@/worker/index";

function fakeEnv(assetBody: string): Env {
  return {
    ASSETS: {
      fetch: async () => new Response(assetBody, { status: 200 }),
    } as unknown as Fetcher,
    DB: {} as D1Database,
    FILES: {} as R2Bucket,
  };
}

describe("handleRequest", () => {
  it.each([
    {
      path: "/api/health",
      expectedStatus: 200,
      expectedBody: { status: "ok" },
    },
  ])(
    "answers $path with the JSON body $expectedBody",
    async ({ path, expectedStatus, expectedBody }) => {
      const response = await handleRequest(
        new Request(`https://example.test${path}`),
        fakeEnv("asset"),
      );

      expect(response.status).toBe(expectedStatus);
      expect(await response.json()).toEqual(expectedBody);
    },
  );

  it("passes other paths to the static asset binding", async () => {
    const response = await handleRequest(
      new Request("https://example.test/login"),
      fakeEnv("<html>app</html>"),
    );

    expect(await response.text()).toBe("<html>app</html>");
  });
});
