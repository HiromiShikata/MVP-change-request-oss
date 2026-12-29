import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  applySqlSource,
  createTestHarness,
  sharedTestHarness,
  type TestHarness,
} from "@/test/harness";

const triggerMigration = `
CREATE TABLE harness_trigger_probe (id TEXT PRIMARY KEY, note TEXT);
CREATE TABLE harness_trigger_log (probe_id TEXT, marker TEXT);
CREATE TRIGGER harness_trigger_probe_insert AFTER INSERT ON harness_trigger_probe
BEGIN
  INSERT INTO harness_trigger_log (probe_id, marker) VALUES (NEW.id, 'first; marker');
  INSERT INTO harness_trigger_log (probe_id, marker)
    VALUES (NEW.id, CASE WHEN NEW.note = 'x' THEN 'case; end' ELSE 'other' END);
END;
`;

describe("shared test harness reset", { timeout: 60000 }, () => {
  let harness: TestHarness;

  beforeAll(async () => {
    harness = await sharedTestHarness();
  }, 60000);

  beforeEach(async () => {
    await harness.reset();
  });

  afterAll(async () => {
    await harness.env.DB.batch([
      harness.env.DB.prepare("DROP TABLE IF EXISTS harness_trigger_log"),
      harness.env.DB.prepare("DROP TABLE IF EXISTS harness_trigger_probe"),
    ]);
  });

  it("leaves an object, a queued draft and a replaced binding behind", async () => {
    await harness.env.FILES.put("leftover/object.txt", "left over");
    await harness.env.DRAFT_QUEUE.send({ leftover: true });
    harness.env.DRAFT_QUEUE = { send: async () => undefined } as Queue;

    expect(await harness.env.FILES.get("leftover/object.txt")).not.toBeNull();
    expect(harness.draftMessages).toEqual([{ leftover: true }]);
  });

  it("starts from the same clean state after the previous test left data behind", async () => {
    expect((await harness.env.FILES.list()).objects).toEqual([]);
    expect(harness.draftMessages).toEqual([]);

    await harness.env.DRAFT_QUEUE.send({ restored: true });

    expect(harness.draftMessages).toEqual([{ restored: true }]);
  });

  it("applies a trigger whose body holds semicolons in one batch, and the trigger runs", async () => {
    await applySqlSource(harness.env.DB, triggerMigration);
    await harness.env.DB.prepare(
      "INSERT INTO harness_trigger_probe (id, note) VALUES (?, ?)",
    )
      .bind("probe-1", "x")
      .run();

    const logged = await harness.env.DB.prepare(
      "SELECT marker FROM harness_trigger_log WHERE probe_id = ? ORDER BY rowid",
    )
      .bind("probe-1")
      .all<{ marker: string }>();

    expect(logged.results.map((row) => row.marker)).toEqual([
      "first; marker",
      "case; end",
    ]);
  });

  it("clears the rows left by the trigger test before the next test", async () => {
    const remaining = await harness.env.DB.prepare(
      "SELECT (SELECT COUNT(*) FROM harness_trigger_probe) AS probes, (SELECT COUNT(*) FROM harness_trigger_log) AS logs",
    ).first<{ probes: number; logs: number }>();

    expect(remaining).toEqual({ probes: 0, logs: 0 });
  });
});

describe("createTestHarness handle used in beforeAll and afterAll", {
  timeout: 60000,
}, () => {
  let handle: TestHarness;

  beforeAll(async () => {
    handle = await createTestHarness();
  }, 60000);

  afterAll(async () => {
    await handle.close();
  });

  it("is a handle onto the shared server, starting from a clean state", async () => {
    const shared = await sharedTestHarness();

    expect(handle.env.DB).toBe(shared.env.DB);
    expect((await handle.env.FILES.list()).objects).toEqual([]);
    expect(handle.draftMessages).toEqual([]);
  });
});
