import { afterEach, describe, expect, it, vi } from "vitest";

import {
  type OperatorErrorMailSender,
  type OperatorErrorNotificationReservation,
  type OperatorErrorNotificationStore,
  OperatorErrorReporter,
} from "@/adapter/error-report/operatorErrorReporter";

type SentMail = { to: string; subject: string; text: string };

const windowStartedAt = "2026-12-29T01:02:03.456Z";

function fakeSender(failure: Error | null = null): {
  sender: OperatorErrorMailSender;
  sent: SentMail[];
} {
  const sent: SentMail[] = [];
  return {
    sent,
    sender: {
      send: async (to, subject, text) => {
        if (failure) throw failure;
        sent.push({ to, subject, text });
      },
    },
  };
}

function fakeStore(
  reservations: OperatorErrorNotificationReservation[],
  failure: Error | null = null,
): OperatorErrorNotificationStore & {
  fingerprints: string[];
  released: { fingerprint: string; windowStartedAt: string }[];
} {
  const fingerprints: string[] = [];
  const released: { fingerprint: string; windowStartedAt: string }[] = [];
  return {
    fingerprints,
    released,
    reserve: async (fingerprint) => {
      if (failure) throw failure;
      fingerprints.push(fingerprint);
      const next = reservations.shift();
      if (!next) throw new Error("no scripted reservation left");
      return next;
    },
    release: async (fingerprint, releasedWindowStartedAt) => {
      released.push({
        fingerprint,
        windowStartedAt: releasedWindowStartedAt,
      });
    },
  };
}

function reporterWith(
  store: OperatorErrorNotificationStore,
  sender: OperatorErrorMailSender,
  secrets: readonly string[] = [],
): OperatorErrorReporter {
  return new OperatorErrorReporter({
    operatorEmail: "operator@example.test",
    store,
    sender,
    secrets,
    newReportId: () => "report-1",
  });
}

const occurredAt = new Date("2026-12-29T01:02:03.456Z");

describe("OperatorErrorReporter", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("sends one mail to the operator when the window opens, with the place, error name, message and report id", async () => {
    const { sender, sent } = fakeSender();
    const reporter = reporterWith(
      fakeStore([
        { opensWindow: true, previousWindowOccurrences: 0, windowStartedAt },
      ]),
      sender,
    );

    const reportId = await reporter.report({
      place: "POST /api/users/:id",
      error: new TypeError("Cannot read properties of undefined"),
      occurredAt,
    });

    expect(reportId).toBe("report-1");
    expect(sent).toEqual([
      {
        to: "operator@example.test",
        subject: "[改修依頼管理] 処理されなかったエラー: POST /api/users/:id",
        text: [
          "報告 ID: report-1",
          "発生時刻（UTC）: 2026-12-29T01:02:03.456Z",
          "場所: POST /api/users/:id",
          "エラーの種類: TypeError",
          "エラーの内容: Cannot read properties of undefined",
        ].join("\n"),
      },
    ]);
  });

  it("does not send again while the window is open, and still returns the report id", async () => {
    const { sender, sent } = fakeSender();
    const reporter = reporterWith(
      fakeStore([
        { opensWindow: false, previousWindowOccurrences: 0, windowStartedAt },
      ]),
      sender,
    );

    const reportId = await reporter.report({
      place: "GET /api/roles",
      error: new Error("boom"),
      occurredAt,
    });

    expect(reportId).toBe("report-1");
    expect(sent).toEqual([]);
  });

  it("states how many occurrences the previous window had when a new window opens", async () => {
    const { sender, sent } = fakeSender();
    const reporter = reporterWith(
      fakeStore([
        { opensWindow: true, previousWindowOccurrences: 7, windowStartedAt },
      ]),
      sender,
    );

    await reporter.report({
      place: "GET /api/roles",
      error: new Error("boom"),
      occurredAt,
    });

    expect(sent[0]?.text.split("\n").at(-1)).toBe(
      "直前の 24 時間に同じエラーが 7 回ありました。同じエラーの通知は 24 時間に 1 通までです。",
    );
  });

  it.each([
    {
      name: "a configured secret value in the message",
      place: "GET /api/auth/session",
      error: new Error("signing failed with key-secret-value-123"),
      secrets: ["key-secret-value-123"],
      forbidden: "key-secret-value-123",
    },
    {
      name: "an email address and a query string in the message",
      place: "GET /api/invitations/:id",
      error: new Error(
        "lookup person@example.test failed at https://idp.example.test/cb?code=abc123",
      ),
      secrets: [],
      forbidden: ["person@example.test", "code=abc123"],
    },
    {
      name: "a cookie value in the message",
      place: "GET /api/profile",
      error: new Error("bad cookie session=supersecretsessionvalue"),
      secrets: [],
      forbidden: "supersecretsessionvalue",
    },
  ])(
    "keeps $name out of the mail",
    async ({ place, error, secrets, forbidden }) => {
      const { sender, sent } = fakeSender();
      const reporter = reporterWith(
        fakeStore([
          { opensWindow: true, previousWindowOccurrences: 0, windowStartedAt },
        ]),
        sender,
        secrets,
      );

      await reporter.report({ place, error, occurredAt });

      const mail = `${sent[0]?.subject}\n${sent[0]?.text}`;
      for (const value of Array.isArray(forbidden) ? forbidden : [forbidden]) {
        expect(mail).not.toContain(value);
      }
    },
  );

  it("uses the fingerprint of the place and error name, not of the message", async () => {
    const store = fakeStore([
      { opensWindow: false, previousWindowOccurrences: 0, windowStartedAt },
      { opensWindow: false, previousWindowOccurrences: 0, windowStartedAt },
    ]);
    const reporter = reporterWith(store, fakeSender().sender);

    await reporter.report({
      place: "GET /api/roles",
      error: new RangeError("id 1 is missing"),
      occurredAt,
    });
    await reporter.report({
      place: "GET /api/roles",
      error: new RangeError("id 2 is missing"),
      occurredAt,
    });

    expect(store.fingerprints).toEqual([
      "GET /api/roles RangeError",
      "GET /api/roles RangeError",
    ]);
  });

  it("logs and does not throw when the mailer fails", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const mailFailure = new Error("SES request failed: 500");
    const reporter = reporterWith(
      fakeStore([
        { opensWindow: true, previousWindowOccurrences: 0, windowStartedAt },
      ]),
      fakeSender(mailFailure).sender,
    );

    const reportId = await reporter.report({
      place: "GET /api/roles",
      error: new Error("boom"),
      occurredAt,
    });

    expect(reportId).toBe("report-1");
    expect(logged).toHaveBeenCalledWith(
      "operator error report was not delivered",
      "report-1",
      mailFailure,
    );
  });

  it("releases the window when the mail cannot be sent, so the next occurrence is mailed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const store = fakeStore([
      { opensWindow: true, previousWindowOccurrences: 0, windowStartedAt },
      {
        opensWindow: true,
        previousWindowOccurrences: 1,
        windowStartedAt: "2026-12-29T01:05:00.000Z",
      },
    ]);
    await reporterWith(
      store,
      fakeSender(new Error("SES request failed: 500")).sender,
    ).report({
      place: "GET /api/roles",
      error: new Error("boom"),
      occurredAt,
    });
    const retried = fakeSender();

    await reporterWith(store, retried.sender).report({
      place: "GET /api/roles",
      error: new Error("boom"),
      occurredAt: new Date("2026-12-29T01:05:00.000Z"),
    });

    expect(store.released).toEqual([
      { fingerprint: "GET /api/roles Error", windowStartedAt },
    ]);
    expect(retried.sent).toHaveLength(1);
  });

  it("keeps the window when the mail is sent", async () => {
    const store = fakeStore([
      { opensWindow: true, previousWindowOccurrences: 0, windowStartedAt },
    ]);

    await reporterWith(store, fakeSender().sender).report({
      place: "GET /api/roles",
      error: new Error("boom"),
      occurredAt,
    });

    expect(store.released).toEqual([]);
  });

  it("logs and does not throw when the store fails", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const storeFailure = new Error("D1 unavailable");
    const { sender, sent } = fakeSender();
    const reporter = reporterWith(fakeStore([], storeFailure), sender);

    const reportId = await reporter.report({
      place: "GET /api/roles",
      error: "plain string thrown",
      occurredAt,
    });

    expect(reportId).toBe("report-1");
    expect(sent).toEqual([]);
    expect(logged).toHaveBeenCalledWith(
      "operator error report was not delivered",
      "report-1",
      storeFailure,
    );
  });
});
