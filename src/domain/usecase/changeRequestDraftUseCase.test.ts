import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { hashPassword } from "@/domain/password";
import type {
  DraftingModel,
  DraftingSearchResult,
  DraftingStep,
} from "@/domain/usecase/adapter-interface/draftingModel";
import type { Mailer } from "@/domain/usecase/adapter-interface/mailer";
import { changeRequestDraftRun } from "@/domain/usecase/changeRequestUseCase";
import {
  createTestHarness,
  insertRole,
  insertTenant,
  insertUser,
  type TestHarness,
} from "@/test/harness";
import { dependenciesOf } from "@/worker";

class ScriptedDraftingModel implements DraftingModel {
  public readonly requests: {
    model: string;
    title: string;
    body: string;
    systemLabel: string | null;
  }[] = [];
  public readonly results: DraftingSearchResult[][] = [];
  public constructor(private readonly steps: DraftingStep[]) {}
  public startSession(request: {
    model: string;
    title: string;
    body: string;
    systemLabel: string | null;
  }) {
    this.requests.push(request);
    let index = 0;
    return {
      nextStep: async (results: DraftingSearchResult[]) => {
        this.results.push(results);
        const step = this.steps[index++];
        if (!step) throw new Error("script exhausted");
        return step;
      },
    };
  }
}

class RecordingMailer implements Mailer {
  public readonly failures: {
    to: string;
    changeRequestId: string;
    url: string;
  }[] = [];
  public constructor(private readonly fail = false) {}
  public isAvailable(): boolean {
    return true;
  }
  public async sendUserInvitation(): Promise<void> {}
  public async sendPasswordReset(): Promise<void> {}
  public async sendDraftFailure(
    to: string,
    input: { changeRequestId: string; url: string },
  ): Promise<void> {
    this.failures.push({ to, ...input });
    if (this.fail) throw new Error("mail unavailable");
  }
}

const password = "Password-123";
let harness: TestHarness;
let passwordHash: string;

async function seedRequest(
  id: string,
  customerSystemId: string,
  status = "drafting",
  tenantId = "tenant-a",
) {
  await harness.env.DB.prepare(
    "INSERT INTO change_requests VALUES(?,?,?,?,?,?,?,?,?)",
  )
    .bind(
      id,
      tenantId,
      customerSystemId,
      null,
      "依頼",
      "本文",
      "2026-12-26",
      status,
      "2026-12-26T00:00:00.000Z",
    )
    .run();
}

async function seedDocument(input: {
  id: string;
  tenantId?: string;
  kind?: "specification" | "change_record";
  systemId?: string | null;
  body: string;
}) {
  const tenantId = input.tenantId ?? "tenant-a";
  await harness.env.DB.prepare(
    "INSERT INTO documents(id,tenant_id,title,kind,source_url,sha256,ingest_status,ingest_error,file_name,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
  )
    .bind(
      input.id,
      tenantId,
      input.id,
      input.kind ?? "specification",
      null,
      input.id,
      "succeeded",
      null,
      `${input.id}.md`,
      "2026-12-26T00:00:00.000Z",
    )
    .run();
  await harness.env.DB.prepare(
    "INSERT INTO document_sections VALUES(?,?,?,?,?,?)",
  )
    .bind(`${input.id}-section`, tenantId, input.id, 0, "見出し", input.body)
    .run();
  await harness.env.DB.prepare(
    "INSERT INTO document_section_search VALUES(?,?,?)",
  )
    .bind(`${input.id}-section`, tenantId, input.body)
    .run();
  if (input.systemId)
    await harness.env.DB.prepare(
      "INSERT INTO document_customer_systems VALUES(?,?,?)",
    )
      .bind(`${input.id}-link`, input.id, input.systemId)
      .run();
}

function dependencies(
  model: DraftingModel,
  mailer: Mailer = new RecordingMailer(),
) {
  const base = dependenciesOf(harness.env, "http://localhost");
  return {
    ...base,
    draftingModel: model,
    draftQueue: harness.env.DRAFT_QUEUE,
    mailer,
    operatorEmail: "operator@example.test",
    now: () => new Date("2026-12-26T00:00:00.000Z"),
  };
}

describe("change request draft use case", { timeout: 60000 }, () => {
  beforeAll(async () => {
    harness = await createTestHarness();
    passwordHash = await hashPassword(password);
  }, 60000);
  beforeEach(async () => {
    await harness.reset();
    await insertTenant(harness.env.DB, "tenant-a", "Tenant A");
    await insertTenant(harness.env.DB, "tenant-b", "Tenant B");
    await insertUser(harness.env.DB, {
      id: "owner-a",
      tenantId: "tenant-a",
      email: "owner@example.com",
      name: "Owner A",
      passwordHash,
    });
    await insertRole(harness.env.DB, {
      id: "owner-role-a",
      tenantId: "tenant-a",
      name: "Owner",
      fixed: 1,
    });
    await harness.env.DB.batch([
      harness.env.DB.prepare("INSERT INTO customers VALUES(?,?,?,?,?)").bind(
        "customer-a",
        "tenant-a",
        "顧客 A",
        "active",
        "2026-12-26",
      ),
      harness.env.DB.prepare("INSERT INTO customers VALUES(?,?,?,?,?)").bind(
        "customer-b",
        "tenant-b",
        "顧客 B",
        "active",
        "2026-12-26",
      ),
      harness.env.DB.prepare(
        "INSERT INTO customer_systems VALUES(?,?,?,?,?,?)",
      ).bind("system-a", "customer-a", "システム A", null, null, "tenant-a"),
      harness.env.DB.prepare(
        "INSERT INTO customer_systems VALUES(?,?,?,?,?,?)",
      ).bind(
        "system-other",
        "customer-a",
        "別システム",
        null,
        null,
        "tenant-a",
      ),
      harness.env.DB.prepare(
        "INSERT INTO customer_systems VALUES(?,?,?,?,?,?)",
      ).bind("system-b", "customer-b", "システム B", null, null, "tenant-b"),
    ]);
  }, 60000);
  afterAll(async () => {
    await harness.close();
  });

  it("scopes tenant, customer system, and succeeded status, handles short and long search, and caps each result at eight", async () => {
    await seedRequest("request-a", "system-a");
    await seedDocument({
      id: "allowed-short",
      systemId: "system-a",
      body: "ab",
    });
    await seedDocument({
      id: "allowed-long",
      kind: "change_record",
      systemId: "system-a",
      body: "needle",
    });
    for (let index = 0; index < 9; index++)
      await seedDocument({
        id: `allowed-${index}`,
        systemId: "system-a",
        body: "needle",
      });
    await seedDocument({
      id: "other-system",
      systemId: "system-other",
      body: "ab needle",
    });
    await seedDocument({ id: "unlinked", systemId: null, body: "ab needle" });
    await seedDocument({
      id: "other-tenant",
      tenantId: "tenant-b",
      systemId: "system-b",
      body: "ab needle",
    });
    await seedDocument({
      id: "failed",
      systemId: "system-a",
      body: "ab needle",
    });
    await harness.env.DB.prepare(
      "UPDATE documents SET ingest_status='failed' WHERE id=?",
    )
      .bind("failed")
      .run();
    const model = new ScriptedDraftingModel([
      { kind: "search", searches: [{ callId: "short", query: "ab" }] },
      { kind: "search", searches: [{ callId: "long", query: "needle" }] },
      {
        kind: "submit",
        items: [
          {
            category: "estimate",
            content: "二日",
            sectionIds: ["allowed-long-section", "not-returned"],
            effortDays: 2,
          },
        ],
      },
    ]);
    await changeRequestDraftRun(dependencies(model), {
      tenantId: "tenant-a",
      changeRequestId: "request-a",
    });
    expect(model.requests[0]?.systemLabel).toBe("システム A");
    expect(
      model.results[1]?.[0]?.sections.map((section) => section.id),
    ).toEqual(["allowed-short-section"]);
    const longSections = model.results[2]?.[0]?.sections ?? [];
    expect(longSections).toHaveLength(8);
    expect(
      longSections.every((section) => section.id.startsWith("allowed-")),
    ).toBe(true);
    const item = await harness.env.DB.prepare(
      "SELECT effort_days AS effortDays FROM change_request_items WHERE change_request_id=?",
    )
      .bind("request-a")
      .first<{ effortDays: number | null }>();
    expect(item?.effortDays).toBe(2);
    const links = await harness.env.DB.prepare(
      "SELECT document_section_id AS sectionId FROM change_request_item_document_sections WHERE change_request_item_id IN (SELECT id FROM change_request_items WHERE change_request_id=?)",
    )
      .bind("request-a")
      .all<{ sectionId: string }>();
    expect(links.results).toEqual([{ sectionId: "allowed-long-section" }]);
  });

  it("keeps cited sections and estimate effort from every search", async () => {
    await seedRequest("request-a", "system-a");
    await seedDocument({
      id: "first-record",
      kind: "change_record",
      systemId: "system-a",
      body: "first query",
    });
    await seedDocument({
      id: "second-spec",
      kind: "specification",
      systemId: "system-a",
      body: "second query",
    });
    const model = new ScriptedDraftingModel([
      { kind: "search", searches: [{ callId: "first", query: "first" }] },
      { kind: "search", searches: [{ callId: "second", query: "second" }] },
      {
        kind: "submit",
        items: [
          {
            category: "estimate",
            content: "二日",
            sectionIds: [
              "first-record-section",
              "second-spec-section",
              "not-returned",
            ],
            effortDays: 2,
          },
        ],
      },
    ]);

    await changeRequestDraftRun(dependencies(model), {
      tenantId: "tenant-a",
      changeRequestId: "request-a",
    });

    const item = await harness.env.DB.prepare(
      "SELECT effort_days AS effortDays FROM change_request_items WHERE change_request_id=?",
    )
      .bind("request-a")
      .first<{ effortDays: number | null }>();
    const links = await harness.env.DB.prepare(
      "SELECT document_section_id AS sectionId FROM change_request_item_document_sections WHERE change_request_item_id IN (SELECT id FROM change_request_items WHERE change_request_id=?) ORDER BY document_section_id",
    )
      .bind("request-a")
      .all<{ sectionId: string }>();

    expect(links.results).toEqual([
      { sectionId: "first-record-section" },
      { sectionId: "second-spec-section" },
    ]);
    expect(item?.effortDays).toBe(2);
  });

  it.each([
    ["empty submit", [{ kind: "submit", items: [] }]],
    ["model error", []],
    [
      "no submit",
      Array.from({ length: 8 }, () => ({ kind: "search", searches: [] })),
    ],
  ] as const)(
    "marks %s as failed and mails the operator",
    async (_name, steps) => {
      await seedRequest("request-a", "system-a");
      const model = new ScriptedDraftingModel(
        steps as unknown as DraftingStep[],
      );
      const mailer = new RecordingMailer();
      await expect(
        changeRequestDraftRun(dependencies(model, mailer), {
          tenantId: "tenant-a",
          changeRequestId: "request-a",
        }),
      ).resolves.toBeUndefined();
      const status = await harness.env.DB.prepare(
        "SELECT status FROM change_requests WHERE id=?",
      )
        .bind("request-a")
        .first<{ status: string }>();
      expect(status?.status).toBe("draft_failed");
      expect(mailer.failures).toEqual([
        {
          to: "operator@example.test",
          changeRequestId: "request-a",
          url: "http://localhost/change-requests/request-a",
        },
      ]);
    },
  );

  it("keeps a drafted item whose content is exactly 50,000 characters", async () => {
    await seedRequest("request-a", "system-a");
    const model = new ScriptedDraftingModel([
      {
        kind: "submit",
        items: [
          {
            category: "estimate",
            content: "あ".repeat(50000),
            sectionIds: [],
            effortDays: null,
          },
        ],
      },
    ]);
    await changeRequestDraftRun(dependencies(model), {
      tenantId: "tenant-a",
      changeRequestId: "request-a",
    });
    const status = await harness.env.DB.prepare(
      "SELECT status FROM change_requests WHERE id=?",
    )
      .bind("request-a")
      .first<{ status: string }>();
    expect(status?.status).toBe("reviewing");
  });

  it("rejects a drafted item over 50,000 characters and stores no items", async () => {
    await seedRequest("request-a", "system-a");
    const model = new ScriptedDraftingModel([
      {
        kind: "submit",
        items: [
          {
            category: "estimate",
            content: "あ".repeat(50001),
            sectionIds: [],
            effortDays: null,
          },
        ],
      },
    ]);
    await changeRequestDraftRun(dependencies(model), {
      tenantId: "tenant-a",
      changeRequestId: "request-a",
    });
    const status = await harness.env.DB.prepare(
      "SELECT status FROM change_requests WHERE id=?",
    )
      .bind("request-a")
      .first<{ status: string }>();
    expect(status?.status).toBe("draft_failed");
    const items = await harness.env.DB.prepare(
      "SELECT COUNT(*) AS count FROM change_request_items WHERE change_request_id=?",
    )
      .bind("request-a")
      .first<{ count: number }>();
    expect(items?.count).toBe(0);
  });

  it("does nothing for a non-drafting request", async () => {
    await seedRequest("request-a", "system-a", "reviewing");
    const model = new ScriptedDraftingModel([{ kind: "submit", items: [] }]);
    await changeRequestDraftRun(dependencies(model), {
      tenantId: "tenant-a",
      changeRequestId: "request-a",
    });
    expect(model.requests).toHaveLength(0);
    const items = await harness.env.DB.prepare(
      "SELECT COUNT(*) AS count FROM change_request_items WHERE change_request_id=?",
    )
      .bind("request-a")
      .first<{ count: number }>();
    expect(items?.count).toBe(0);
  });

  it("keeps the failed outcome when the failure mailer throws", async () => {
    await seedRequest("request-a", "system-a");
    const mailer = new RecordingMailer(true);
    await changeRequestDraftRun(
      dependencies(new ScriptedDraftingModel([]), mailer),
      { tenantId: "tenant-a", changeRequestId: "request-a" },
    );
    const status = await harness.env.DB.prepare(
      "SELECT status FROM change_requests WHERE id=?",
    )
      .bind("request-a")
      .first<{ status: string }>();
    expect(status?.status).toBe("draft_failed");
    expect(mailer.failures).toHaveLength(1);
  });
});
