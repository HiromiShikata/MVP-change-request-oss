import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  D1OperatorErrorNotificationRepository,
  OPERATOR_ERROR_NOTIFICATION_WINDOW_MILLISECONDS,
} from "@/adapter/repository/d1/d1OperatorErrorNotificationRepository";
import { createTestHarness, type TestHarness } from "@/test/harness";

const firstOccurrence = "2026-12-29T01:00:00.000Z";

describe("D1 operator error notification repository", {
  timeout: 60000,
}, () => {
  let harness: TestHarness;
  let repository: D1OperatorErrorNotificationRepository;

  beforeAll(async () => {
    harness = await createTestHarness();
    repository = new D1OperatorErrorNotificationRepository(harness.env.DB);
  }, 60000);

  beforeEach(async () => {
    await harness.reset();
  }, 60000);

  afterAll(async () => {
    await harness.close();
  });

  it("opens a window on the first occurrence and keeps it closed for the rest of the window", async () => {
    const first = await repository.reserve(
      "GET /api/roles RangeError",
      firstOccurrence,
    );
    const second = await repository.reserve(
      "GET /api/roles RangeError",
      "2026-12-29T12:00:00.000Z",
    );
    const third = await repository.reserve(
      "GET /api/roles RangeError",
      "2026-12-29T23:59:59.000Z",
    );

    expect([first, second, third]).toEqual([
      {
        opensWindow: true,
        previousWindowOccurrences: 0,
        windowStartedAt: firstOccurrence,
      },
      {
        opensWindow: false,
        previousWindowOccurrences: 0,
        windowStartedAt: firstOccurrence,
      },
      {
        opensWindow: false,
        previousWindowOccurrences: 0,
        windowStartedAt: firstOccurrence,
      },
    ]);
  });

  it("opens a new window after 24 hours and reports the occurrences of the previous window", async () => {
    await repository.reserve("GET /api/roles RangeError", firstOccurrence);
    await repository.reserve(
      "GET /api/roles RangeError",
      "2026-12-29T02:00:00.000Z",
    );
    const afterWindow = new Date(
      new Date(firstOccurrence).getTime() +
        OPERATOR_ERROR_NOTIFICATION_WINDOW_MILLISECONDS,
    ).toISOString();

    const reopened = await repository.reserve(
      "GET /api/roles RangeError",
      afterWindow,
    );
    const stillClosed = await repository.reserve(
      "GET /api/roles RangeError",
      "2026-12-30T02:00:00.000Z",
    );

    expect(reopened).toEqual({
      opensWindow: true,
      previousWindowOccurrences: 2,
      windowStartedAt: afterWindow,
    });
    expect(stillClosed).toEqual({
      opensWindow: false,
      previousWindowOccurrences: 2,
      windowStartedAt: afterWindow,
    });
  });

  it("reopens the window for the next occurrence once the window is released", async () => {
    const opened = await repository.reserve(
      "GET /api/roles RangeError",
      firstOccurrence,
    );

    await repository.release(
      "GET /api/roles RangeError",
      opened.windowStartedAt,
    );
    const next = await repository.reserve(
      "GET /api/roles RangeError",
      "2026-12-29T02:00:00.000Z",
    );

    expect(next.opensWindow).toBe(true);
  });

  it("does not release a window that has since been replaced", async () => {
    const opened = await repository.reserve(
      "GET /api/roles RangeError",
      firstOccurrence,
    );
    const afterWindow = new Date(
      new Date(firstOccurrence).getTime() +
        OPERATOR_ERROR_NOTIFICATION_WINDOW_MILLISECONDS,
    ).toISOString();
    await repository.reserve("GET /api/roles RangeError", afterWindow);

    await repository.release(
      "GET /api/roles RangeError",
      opened.windowStartedAt,
    );
    const stillClosed = await repository.reserve(
      "GET /api/roles RangeError",
      "2026-12-30T02:00:00.000Z",
    );

    expect(stillClosed.opensWindow).toBe(false);
  });

  it("counts each fingerprint separately", async () => {
    await repository.reserve("GET /api/roles RangeError", firstOccurrence);

    const other = await repository.reserve(
      "POST /api/users TypeError",
      firstOccurrence,
    );

    expect(other).toEqual({
      opensWindow: true,
      previousWindowOccurrences: 0,
      windowStartedAt: firstOccurrence,
    });
  });
});
