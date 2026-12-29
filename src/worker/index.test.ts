import { afterEach, describe, expect, it, vi } from "vitest";

import { DomainError } from "@/domain/entity/domainError";
import { changeRequestDraftRun } from "@/domain/usecase/changeRequestUseCase";
import worker, { type Env, handleRequest } from "@/worker/index";

vi.mock("@/domain/usecase/changeRequestUseCase", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/domain/usecase/changeRequestUseCase")
  >()),
  changeRequestDraftRun: vi.fn(),
}));

function fakeEnv(assetBody: string): Env {
  return {
    ASSETS: {
      fetch: async () => new Response(assetBody, { status: 200 }),
    } as unknown as Fetcher,
    DB: {} as D1Database,
    FILES: {} as R2Bucket,
  };
}

function unavailableDatabaseEnv(overrides: Partial<Env> = {}): Env {
  return {
    ...fakeEnv("asset"),
    DB: {
      prepare: () => {
        throw new Error("D1 unavailable");
      },
    } as unknown as D1Database,
    ...overrides,
  };
}

function operatorErrorDatabase(): D1Database {
  return {
    prepare: (sql: string) => {
      if (!sql.includes("operator_error_notifications")) {
        throw new Error("unexpected query");
      }
      return {
        bind: () => ({
          first: async () => ({
            occurrences: 1,
            previous_window_occurrences: 0,
          }),
        }),
      };
    },
  } as unknown as D1Database;
}

function operatorMailEnv(): Env {
  return {
    ...fakeEnv("asset"),
    DB: operatorErrorDatabase(),
    OPERATOR_EMAIL: "operator@example.test",
    AWS_SES_REGION: "ap-northeast-1",
    AWS_ACCESS_KEY_ID: "test-access-key-id",
    AWS_SECRET_ACCESS_KEY: "test-secret-access-key",
    MAIL_FROM: "sender@example.test",
  };
}

const draftMessageBatch = {
  messages: [
    {
      body: { tenantId: "tenant-a", changeRequestId: "request-a" },
    },
  ],
} as unknown as MessageBatch<unknown>;

describe("handleRequest", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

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

  it("answers an unhandled error with the same 500 body and no report header when OPERATOR_EMAIL is unset", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await handleRequest(
      new Request("https://example.test/api/users", {
        headers: { cookie: "session=abc" },
      }),
      unavailableDatabaseEnv(),
    );

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "処理に失敗しました" });
    expect(response.headers.get("x-error-report-id")).toBeNull();
    expect(logged).toHaveBeenCalled();
  });

  it("returns the report id header and the unchanged 500 body when the operator mail cannot be sent", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await handleRequest(
      new Request("https://example.test/api/users", {
        headers: { cookie: "session=abc" },
      }),
      unavailableDatabaseEnv({ OPERATOR_EMAIL: "operator@example.test" }),
    );

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "処理に失敗しました" });
    expect(response.headers.get("x-error-report-id")).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    expect(logged).toHaveBeenCalledWith(
      "operator error report was not delivered",
      expect.any(String),
      new Error("D1 unavailable"),
    );
  });

  it("does not report an expected domain error", async () => {
    const response = await handleRequest(
      new Request("https://example.test/api/users"),
      unavailableDatabaseEnv({ OPERATOR_EMAIL: "operator@example.test" }),
    );

    expect(response.status).toBe(401);
    expect(response.headers.get("x-error-report-id")).toBeNull();
  });
});

describe("queue consumer", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.mocked(changeRequestDraftRun).mockReset();
  });

  it("rethrows a draft failure and sends no mail when OPERATOR_EMAIL is unset", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    vi.mocked(changeRequestDraftRun).mockRejectedValueOnce(
      new Error("D1 unavailable"),
    );

    await expect(
      worker.queue(draftMessageBatch, unavailableDatabaseEnv()),
    ).rejects.toThrow("D1 unavailable");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports a draft failure to the operator and rethrows the original error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = vi.fn(async () => new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    vi.mocked(changeRequestDraftRun).mockRejectedValueOnce(
      new Error("D1 unavailable"),
    );

    await expect(
      worker.queue(draftMessageBatch, operatorMailEnv()),
    ).rejects.toThrow("D1 unavailable");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [sent] = fetchMock.mock.calls[0] as unknown as [Request];
    expect(sent.url).toBe(
      "https://email.ap-northeast-1.amazonaws.com/v2/email/outbound-emails",
    );
    const payload = JSON.parse(await sent.text()) as {
      Destination: { ToAddresses: string[] };
      Content: {
        Simple: { Subject: { Data: string }; Body: { Text: { Data: string } } };
      };
    };
    expect(payload.Destination.ToAddresses).toEqual(["operator@example.test"]);
    expect(payload.Content.Simple.Subject.Data).toBe(
      "[改修依頼管理] 処理されなかったエラー: queue mvp-change-request-drafts",
    );
    expect(payload.Content.Simple.Body.Text.Data).toContain(
      "エラーの内容: D1 unavailable",
    );
  });

  it("does not report a domain error from the queue", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    vi.mocked(changeRequestDraftRun).mockRejectedValueOnce(
      new DomainError("not_found", "見つかりません"),
    );

    await expect(
      worker.queue(draftMessageBatch, operatorMailEnv()),
    ).rejects.toThrow("見つかりません");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
