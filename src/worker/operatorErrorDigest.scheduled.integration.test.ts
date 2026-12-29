import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  type OperatorErrorMailSender,
  OperatorErrorReporter,
} from "@/adapter/error-report/operatorErrorReporter";
import { D1OperatorErrorNotificationRepository } from "@/adapter/repository/d1/d1OperatorErrorNotificationRepository";
import { createTestHarness, type TestHarness } from "@/test/harness";
import worker, { type Env } from "@/worker/index";

type SentMail = {
  to: string;
  subject: string;
  text: string;
};

const scheduledController = {
  cron: "0 0 * * *",
  scheduledTime: Date.parse("2026-12-30T00:00:00.000Z"),
  noRetry: () => undefined,
} as unknown as ScheduledController;

function baseEnvironment(harness: TestHarness): Env {
  return {
    ...harness.env,
    OPERATOR_EMAIL: "operator@example.test",
    AWS_SES_REGION: "ap-northeast-1",
    AWS_ACCESS_KEY_ID: "test-access-key-id",
    AWS_SECRET_ACCESS_KEY: "test-secret-access-key",
    MAIL_FROM: "sender@example.test",
  };
}

function mailFromRequest(request: Request): Promise<SentMail> {
  return request.json().then((payload) => {
    const body = payload as {
      Destination: { ToAddresses: string[] };
      Content: {
        Simple: {
          Subject: { Data: string };
          Body: { Text: { Data: string } };
        };
      };
    };
    return {
      to: body.Destination.ToAddresses[0] ?? "",
      subject: body.Content.Simple.Subject.Data,
      text: body.Content.Simple.Body.Text.Data,
    };
  });
}

async function seedSuppressedOccurrences(
  harness: TestHarness,
  place: string,
  error: Error,
  occurredAt: readonly string[],
): Promise<void> {
  const sender: OperatorErrorMailSender = { send: async () => undefined };
  const reporter = new OperatorErrorReporter({
    operatorEmail: "operator@example.test",
    store: new D1OperatorErrorNotificationRepository(harness.env.DB),
    sender,
    secrets: ["database-secret-value"],
    newReportId: () => "seed-report",
  });
  for (const timestamp of occurredAt) {
    await reporter.report({ place, error, occurredAt: new Date(timestamp) });
  }
}

describe("scheduled operator error digest", () => {
  let harness: TestHarness;

  beforeAll(async () => {
    harness = await createTestHarness();
  }, 60000);

  beforeEach(async () => {
    await harness.reset();
  }, 60000);

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await harness.close();
  });

  it("sends one digest per pair with each unreported count and UTC boundaries", async () => {
    await seedSuppressedOccurrences(
      harness,
      "GET /api/roles",
      new RangeError("role lookup failed"),
      [
        "2026-12-29T01:00:00.000Z",
        "2026-12-29T02:00:00.000Z",
        "2026-12-29T23:00:00.000Z",
      ],
    );
    await seedSuppressedOccurrences(
      harness,
      "POST /api/users",
      new TypeError("user creation failed"),
      ["2026-12-29T04:00:00.000Z", "2026-12-29T05:00:00.000Z"],
    );
    const fetchMock = vi.fn(
      async (_request: Request) => new Response(null, { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await worker.scheduled(scheduledController, baseEnvironment(harness), {
      waitUntil: () => undefined,
      passThroughOnException: () => undefined,
    } as unknown as ExecutionContext);

    const mails = await Promise.all(
      fetchMock.mock.calls.map(([request]) =>
        mailFromRequest(request as Request),
      ),
    );
    expect(mails).toHaveLength(2);
    expect(mails).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          to: "operator@example.test",
          text: expect.stringContaining("GET /api/roles"),
        }),
        expect.objectContaining({
          to: "operator@example.test",
          text: expect.stringContaining("POST /api/users"),
        }),
      ]),
    );
    const rolesMail = mails.find((mail) =>
      mail.text.includes("GET /api/roles"),
    );
    const usersMail = mails.find((mail) =>
      mail.text.includes("POST /api/users"),
    );
    expect(rolesMail?.text).toContain("未報告の発生回数: 2");
    expect(rolesMail?.text).toContain(
      "最初の発生時刻（UTC）: 2026-12-29T02:00:00.000Z",
    );
    expect(rolesMail?.text).toContain(
      "最後の発生時刻（UTC）: 2026-12-29T23:00:00.000Z",
    );
    expect(usersMail?.text).toContain("未報告の発生回数: 1");
    expect(usersMail?.text).toContain(
      "最初の発生時刻（UTC）: 2026-12-29T05:00:00.000Z",
    );
    expect(usersMail?.text).toContain(
      "最後の発生時刻（UTC）: 2026-12-29T05:00:00.000Z",
    );
  });

  it("sends nothing on the next run after all digest occurrences are reported", async () => {
    await seedSuppressedOccurrences(
      harness,
      "GET /api/roles",
      new Error("boom"),
      ["2026-12-29T01:00:00.000Z", "2026-12-29T02:00:00.000Z"],
    );
    const fetchMock = vi.fn(async () => new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const environment = baseEnvironment(harness);

    await worker.scheduled(
      scheduledController,
      environment,
      {} as ExecutionContext,
    );
    fetchMock.mockClear();
    await worker.scheduled(
      scheduledController,
      environment,
      {} as ExecutionContext,
    );

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps the count unreported when a digest mail fails and retries it later", async () => {
    await seedSuppressedOccurrences(
      harness,
      "GET /api/roles",
      new Error("boom"),
      ["2026-12-29T01:00:00.000Z", "2026-12-29T02:00:00.000Z"],
    );
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = vi.fn(async () => {
      throw new Error("SES request failed: 500");
    });
    vi.stubGlobal("fetch", fetchMock);
    const environment = baseEnvironment(harness);

    await expect(
      worker.scheduled(
        scheduledController,
        environment,
        {} as ExecutionContext,
      ),
    ).resolves.toBeUndefined();
    expect(logged).toHaveBeenCalled();

    fetchMock.mockImplementation(
      async () => new Response(null, { status: 200 }),
    );
    await worker.scheduled(
      scheduledController,
      environment,
      {} as ExecutionContext,
    );
    const [request] = fetchMock.mock.calls;
    const mail = await mailFromRequest(request?.[0] as Request);
    expect(mail.text).toContain("未報告の発生回数: 1");
  });

  it.each([
    {
      name: "an email address and a query string in the place",
      place: "GET /api/users/person@example.test?token=database-secret-value",
      error: new Error("plain failure"),
      forbidden: [
        "person@example.test",
        "token=database-secret-value",
        "database-secret-value",
      ],
    },
    {
      name: "a configured secret in the error name",
      place: "GET /api/profile",
      error: Object.assign(new Error("plain failure"), {
        name: "database-secret-value",
      }),
      forbidden: ["database-secret-value"],
    },
  ])(
    "redacts personal data and secrets from $name",
    async ({ place, error, forbidden }) => {
      await seedSuppressedOccurrences(harness, place, error, [
        "2026-12-29T01:00:00.000Z",
        "2026-12-29T02:00:00.000Z",
      ]);
      const fetchMock = vi.fn(async () => new Response(null, { status: 200 }));
      vi.stubGlobal("fetch", fetchMock);

      await worker.scheduled(
        scheduledController,
        baseEnvironment(harness),
        {} as ExecutionContext,
      );

      const [request] = fetchMock.mock.calls;
      const mail = await mailFromRequest(request?.[0] as Request);
      for (const value of forbidden) {
        expect(`${mail.subject}\n${mail.text}`).not.toContain(value);
      }
    },
  );

  it("does not query or send when OPERATOR_EMAIL is unset", async () => {
    const prepare = vi.fn(() => {
      throw new Error("the database must not be queried");
    });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const environment = {
      ...baseEnvironment(harness),
      DB: { prepare } as unknown as D1Database,
      OPERATOR_EMAIL: undefined,
    };

    await expect(
      worker.scheduled(
        scheduledController,
        environment,
        {} as ExecutionContext,
      ),
    ).resolves.toBeUndefined();
    expect(prepare).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not throw when digest database access fails", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const environment = {
      ...baseEnvironment(harness),
      DB: {
        prepare: () => {
          throw new Error("D1 unavailable");
        },
      } as unknown as D1Database,
    };

    await expect(
      worker.scheduled(
        scheduledController,
        environment,
        {} as ExecutionContext,
      ),
    ).resolves.toBeUndefined();
    expect(logged).toHaveBeenCalled();
  });
});
