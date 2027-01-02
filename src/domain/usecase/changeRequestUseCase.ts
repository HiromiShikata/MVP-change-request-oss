import { createHash } from "node:crypto";
import {
  type Actor,
  actorRequirePermission,
  actorRequireTenant,
} from "../entity/actor";
import { DomainError } from "../entity/domainError";
import {
  LONG_TEXT_MAX_LENGTH,
  ONE_LINE_TEXT_MAX_LENGTH,
  requireTextWithinLimit,
} from "../entity/textLimit";
import type {
  DocumentKind,
  DraftingItemProposal,
  DraftingSearchResult,
} from "./adapter-interface/draftingModel";
import type {
  ChangeRequestRepository,
  DraftQuotaReservation,
} from "./adapter-interface/repository/changeRequestRepository";
import type { Dependencies } from "./dependencies";

export function changeRequestRepository(
  dependencies: Dependencies,
): ChangeRequestRepository {
  return (
    dependencies as Dependencies & { changeRequests: ChangeRequestRepository }
  ).changeRequests;
}
function limited(
  _dependencies: Dependencies,
  actor: Actor,
  scope:
    | "customer_management"
    | "document_management"
    | "change_request_intake",
) {
  return actorRequirePermission(actor, scope);
}
export async function customerList(dependencies: Dependencies, actor: Actor) {
  const tenant = actorRequirePermission(actor, "customer_management");
  return changeRequestRepository(dependencies).customerList(
    tenant.tenantId,
    actor.isOwner || actor.permissions.includes("user_role_management"),
  );
}
export async function customerCreate(
  dependencies: Dependencies,
  actor: Actor,
  input: { name: string; status?: "active" | "inactive" },
) {
  const tenant = actorRequirePermission(actor, "customer_management");
  if (!actor.isOwner && actor.permissions.includes("customer_management"))
    throw new DomainError("forbidden", "この操作の権限がありません");
  try {
    return await changeRequestRepository(dependencies).customerCreate(
      tenant.tenantId,
      input.name,
      input.status ?? "active",
    );
  } catch {
    throw new DomainError("conflict", "同じ顧客名があります");
  }
}
export async function customerGet(
  dependencies: Dependencies,
  actor: Actor,
  id: string,
) {
  const tenant = actorRequirePermission(actor, "customer_management");
  const result = await changeRequestRepository(dependencies).customerGet(
    tenant.tenantId,
    id,
  );
  if (!result) throw new DomainError("not_found", "顧客が見つかりません");
  return result;
}
export async function customerUpdate(
  dependencies: Dependencies,
  actor: Actor,
  id: string,
  input: { name: string; status: "active" | "inactive" },
) {
  const tenant = actorRequirePermission(actor, "customer_management");
  if (
    !(await changeRequestRepository(dependencies).customerAllowed(
      tenant.tenantId,
      actor.id,
      id,
    ))
  )
    throw new DomainError("not_found", "顧客が見つかりません");
  return changeRequestRepository(dependencies).customerUpdate(
    tenant.tenantId,
    id,
    input.name,
    input.status,
  );
}
export async function systemCreate(
  dependencies: Dependencies,
  actor: Actor,
  customerId: string,
  input: { name: string; product: string | null; version: string | null },
) {
  const tenant = actorRequirePermission(actor, "customer_management");
  if (
    !(await changeRequestRepository(dependencies).customerAllowed(
      tenant.tenantId,
      actor.id,
      customerId,
    ))
  )
    throw new DomainError("not_found", "顧客が見つかりません");
  return changeRequestRepository(dependencies).systemCreate(
    tenant.tenantId,
    customerId,
    input.name,
    input.product,
    input.version,
  );
}
export async function systemUpdate(
  dependencies: Dependencies,
  actor: Actor,
  id: string,
  input: { name: string; product: string | null; version: string | null },
) {
  const tenant = actorRequirePermission(actor, "customer_management");
  const system = (
    await changeRequestRepository(dependencies).systems(tenant.tenantId)
  ).find((candidate) => candidate.id === id);
  if (!system) throw new DomainError("not_found", "システムが見つかりません");
  if (
    !(await changeRequestRepository(dependencies).customerAllowed(
      tenant.tenantId,
      actor.id,
      system.customerId,
    ))
  )
    throw new DomainError("not_found", "システムが見つかりません");
  const result = await changeRequestRepository(dependencies).systemUpdate(
    tenant.tenantId,
    id,
    input.name,
    input.product,
    input.version,
  );
  if (!result) throw new DomainError("not_found", "システムが見つかりません");
  return result;
}
export async function systemList(dependencies: Dependencies, actor: Actor) {
  const tenant = limited(dependencies, actor, "customer_management");
  return changeRequestRepository(dependencies).systems(tenant.tenantId);
}
function textSections(text: string) {
  const chunks = text.split(/(?=^#{1,6}\s)/m).filter(Boolean);
  const output: { location: string; body: string }[] = [];
  for (const chunk of chunks.length ? chunks : [text]) {
    const lines = chunk.split("\n");
    const heading = lines[0]?.replace(/^#+\s*/, "") || "本文";
    const body = chunk.slice(lines[0]?.length ?? 0).trim();
    for (let i = 0; i < body.length; i += 2000)
      output.push({ location: heading, body: body.slice(i, i + 2000) });
  }
  return output;
}
export async function documentCreate(
  dependencies: Dependencies,
  actor: Actor,
  input: {
    bytes: Uint8Array;
    fileName: string;
    title: string;
    kind: DocumentKind;
    sourceUrl: string | null;
    customerSystemIds: string[];
  },
) {
  const tenant = actorRequirePermission(actor, "document_management");
  if (input.sourceUrl && !/^https?:\/\//.test(input.sourceUrl))
    throw new DomainError("invalid", "出典 URL が不正です");
  for (const id of input.customerSystemIds)
    if (
      !(await changeRequestRepository(dependencies).customerAllowed(
        tenant.tenantId,
        actor.id,
        id,
      ))
    )
      throw new DomainError("forbidden", "顧客の範囲外です");
  if (input.bytes.byteLength > 10 * 1024 * 1024)
    throw new DomainError("invalid", "ファイルが大きすぎます");
  const sha256 = createHash("sha256").update(input.bytes).digest("hex");
  const existing = await changeRequestRepository(dependencies).documentByHash(
    tenant.tenantId,
    sha256,
  );
  if (existing) return existing;
  let status: "succeeded" | "failed" = "succeeded";
  let error: string | null = null;
  let sections: { location: string; body: string }[] = [];
  try {
    if (input.bytes.byteLength === 0) throw new Error("empty");
    const ext = input.fileName.toLowerCase();
    if (!/\.(md|markdown|txt|csv|html?|pdf)$/.test(ext))
      throw new Error("unsupported");
    if (ext.endsWith(".pdf")) throw new Error("pdf conversion unavailable");
    const text = new TextDecoder()
      .decode(input.bytes)
      .replace(/<[^>]+>/g, " ")
      .trim();
    if (!text) throw new Error("empty");
    sections = textSections(text);
  } catch {
    status = "failed";
    error = "ファイルを読み込めません";
  }
  const id = crypto.randomUUID();
  const result = await changeRequestRepository(dependencies).documentCreate({
    id,
    tenantId: tenant.tenantId,
    title: input.title,
    kind: input.kind,
    sourceUrl: input.sourceUrl,
    sha256,
    ingestStatus: status,
    ingestError: error,
    fileName: input.fileName,
    sections: sections.map((s) => ({ ...s, id: crypto.randomUUID() })),
    customerSystemIds: input.customerSystemIds,
    createdAt: dependencies.now().toISOString(),
  });
  return result;
}
export async function documentList(dependencies: Dependencies, actor: Actor) {
  const tenant = limited(dependencies, actor, "document_management");
  return {
    items: await changeRequestRepository(dependencies).documentList(
      tenant.tenantId,
      actor.id,
    ),
  };
}
export async function documentGet(
  dependencies: Dependencies,
  actor: Actor,
  id: string,
) {
  const tenant = limited(dependencies, actor, "document_management");
  const result = await changeRequestRepository(dependencies).documentGet(
    tenant.tenantId,
    actor.id,
    id,
  );
  if (!result) throw new DomainError("not_found", "資料が見つかりません");
  return result;
}
type ChangeRequestInput = {
  title: string;
  body: string;
  receivedOn: string;
  customerSystemId: string | null;
  assignedUserId: string | null;
};
const repository = (dependencies: Dependencies) => dependencies.changeRequests;
function tenantFor(
  actor: Actor,
  scopes: Parameters<typeof actorRequirePermission>[1][],
) {
  if (actor.isOwner) return actorRequireTenant(actor);
  const tenant = actorRequireTenant(actor);
  if (!scopes.some((scope) => actor.permissions.includes(scope)))
    throw new DomainError("forbidden", "この操作の権限がありません");
  return tenant;
}
async function requireAssignableUser(
  dependencies: Dependencies,
  tenantId: string,
  userId: string,
): Promise<void> {
  const user = await dependencies.users.findById(userId);
  if (
    !user ||
    user.tenantId !== tenantId ||
    user.status !== "active" ||
    !(await repository(dependencies).userCanBeAssignee(tenantId, userId))
  )
    throw new DomainError("invalid", "担当者が不正です");
}
function monthStart(now: Date): string {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
  ).toISOString();
}
async function draftQuotaReservation(
  dependencies: Dependencies,
  tenantId: string,
  actorId: string,
): Promise<DraftQuotaReservation> {
  const tenant = await dependencies.tenants.findById(tenantId);
  const now = dependencies.now();
  return {
    tenantId,
    actorId,
    monthStart: monthStart(now),
    limit: tenant?.monthlyUsageLimit || null,
    occurredAt: now.toISOString(),
    draftRequestedHistoryId: crypto.randomUUID(),
  };
}
function draftQuotaExhausted(): DomainError {
  return new DomainError("conflict", "月間の下書き作成上限に達しています");
}
export async function changeRequestList(
  dependencies: Dependencies,
  actor: Actor,
) {
  const tenant = tenantFor(actor, [
    "change_request_intake",
    "draft_review",
    "estimate_management",
  ]);
  const all = await repository(dependencies).changeRequestList(
    tenant.tenantId,
    actor.id,
  );
  const items = actor.isOwner
    ? all
    : (
        await Promise.all(
          all.map(async (item) =>
            (await repository(dependencies).changeRequestVisible(
              tenant.tenantId,
              actor.id,
              item.id,
            ))
              ? item
              : null,
          ),
        )
      ).filter((item): item is (typeof all)[number] => item !== null);
  return { items };
}
function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}
export async function changeRequestCreate(
  dependencies: Dependencies,
  actor: Actor,
  input: ChangeRequestInput,
) {
  const tenant = tenantFor(actor, ["change_request_intake"]);
  if (
    !isCalendarDate(input.receivedOn) ||
    !input.title.trim() ||
    !input.body.trim()
  )
    throw new DomainError("invalid", "入力内容を確認してください");
  requireTextWithinLimit("題名", input.title, ONE_LINE_TEXT_MAX_LENGTH);
  requireTextWithinLimit("本文", input.body, LONG_TEXT_MAX_LENGTH);
  if (!input.customerSystemId && !actor.isOwner)
    throw new DomainError("forbidden", "顧客を指定してください");
  if (input.customerSystemId) {
    const system = (
      await repository(dependencies).systems(tenant.tenantId)
    ).find((candidate) => candidate.id === input.customerSystemId);
    if (
      !system ||
      (!actor.isOwner &&
        !(await repository(dependencies).customerAllowed(
          tenant.tenantId,
          actor.id,
          system.customerId,
        )))
    )
      throw new DomainError("forbidden", "顧客の範囲外です");
  }
  if (input.assignedUserId)
    await requireAssignableUser(
      dependencies,
      tenant.tenantId,
      input.assignedUserId,
    );
  const value = {
    id: crypto.randomUUID(),
    tenantId: tenant.tenantId,
    customerSystemId: input.customerSystemId,
    assignedUserId: input.assignedUserId,
    title: input.title,
    body: input.body,
    receivedOn: input.receivedOn,
    status: "drafting",
    createdAt: dependencies.now().toISOString(),
  } as const;
  const reservation = await draftQuotaReservation(
    dependencies,
    tenant.tenantId,
    actor.id,
  );
  const admitted = await repository(
    dependencies,
  ).changeRequestCreateWithDraftQuota(value, crypto.randomUUID(), reservation);
  if (!admitted) throw draftQuotaExhausted();
  try {
    await dependencies.draftQueue.send({
      tenantId: tenant.tenantId,
      changeRequestId: value.id,
    });
  } catch {
    await repository(dependencies).changeRequestReleaseDraftQuota(
      tenant.tenantId,
      value.id,
      reservation.draftRequestedHistoryId,
    );
  }
  return value;
}
export async function changeRequestGet(
  dependencies: Dependencies,
  actor: Actor,
  id: string,
) {
  const tenant = tenantFor(actor, [
    "change_request_intake",
    "draft_review",
    "estimate_management",
  ]);
  if (
    !actor.isOwner &&
    !(await repository(dependencies).changeRequestVisible(
      tenant.tenantId,
      actor.id,
      id,
    ))
  )
    throw new DomainError("not_found", "改修依頼が見つかりません");
  const result = await repository(dependencies).changeRequestGet(
    tenant.tenantId,
    actor.id,
    id,
  );
  if (!result) throw new DomainError("not_found", "改修依頼が見つかりません");
  result.effortVisible =
    actor.isOwner || actor.permissions.includes("estimate_management");
  if (!result.effortVisible)
    result.items.forEach((item) => {
      item.effortDays = null;
    });
  return result;
}
export async function changeRequestDraftRequest(
  dependencies: Dependencies,
  actor: Actor,
  id: string,
) {
  const tenant = tenantFor(actor, ["change_request_intake", "draft_review"]);
  if (
    !actor.isOwner &&
    !(await repository(dependencies).changeRequestVisible(
      tenant.tenantId,
      actor.id,
      id,
    ))
  )
    throw new DomainError("not_found", "改修依頼が見つかりません");
  const request = await repository(dependencies).changeRequestGet(
    tenant.tenantId,
    actor.id,
    id,
  );
  if (!request) throw new DomainError("not_found", "改修依頼が見つかりません");
  if (request.status === "drafting") return;
  if (request.status !== "draft_failed")
    throw new DomainError("conflict", "下書きを再実行できません");
  const reservation = await draftQuotaReservation(
    dependencies,
    tenant.tenantId,
    actor.id,
  );
  const admitted = await repository(
    dependencies,
  ).changeRequestRestartDraftWithinQuota(tenant.tenantId, id, reservation);
  if (!admitted) throw draftQuotaExhausted();
  try {
    await dependencies.draftQueue.send({
      tenantId: tenant.tenantId,
      changeRequestId: id,
    });
  } catch {
    await repository(dependencies).changeRequestReleaseDraftQuota(
      tenant.tenantId,
      id,
      reservation.draftRequestedHistoryId,
    );
  }
}
export async function changeRequestAssignees(
  dependencies: Dependencies,
  actor: Actor,
) {
  const tenant = tenantFor(actor, ["change_request_intake"]);
  return {
    items: await repository(dependencies).activeAssignees(tenant.tenantId),
  };
}
export async function changeRequestAssign(
  dependencies: Dependencies,
  actor: Actor,
  id: string,
  assignedUserId: string | null,
) {
  const tenant = tenantFor(actor, ["change_request_intake"]);
  const request = await repository(dependencies).changeRequestGet(
    tenant.tenantId,
    actor.id,
    id,
  );
  if (
    !request ||
    (!actor.isOwner &&
      !(await repository(dependencies).changeRequestVisible(
        tenant.tenantId,
        actor.id,
        id,
      )))
  )
    throw new DomainError("not_found", "改修依頼が見つかりません");
  if (assignedUserId)
    await requireAssignableUser(dependencies, tenant.tenantId, assignedUserId);
  if (request.assignedUserId === assignedUserId) return request;
  await repository(dependencies).changeRequestUpdateAssignee(
    tenant.tenantId,
    id,
    assignedUserId,
  );
  await repository(dependencies).changeRequestAddHistory(
    tenant.tenantId,
    id,
    actor.id,
    "assigned",
  );
  if (assignedUserId)
    await dependencies.userNotifications.create(
      crypto.randomUUID(),
      assignedUserId,
      "改修依頼が担当に割り当てられました",
      dependencies.now().toISOString(),
    );
  return repository(dependencies).changeRequestGet(
    tenant.tenantId,
    actor.id,
    id,
  );
}
export async function changeRequestEditItem(
  dependencies: Dependencies,
  actor: Actor,
  id: string,
  itemId: string,
  content: string,
) {
  const tenant = tenantFor(actor, ["draft_review"]);
  if (!content.trim())
    throw new DomainError("invalid", "内容を入力してください");
  requireTextWithinLimit("項目の本文", content, LONG_TEXT_MAX_LENGTH);
  const item = await repository(dependencies).changeRequestUpdateItemContent(
    tenant.tenantId,
    id,
    itemId,
    content,
  );
  if (!item) throw new DomainError("not_found", "項目が見つかりません");
  await repository(dependencies).changeRequestAddHistory(
    tenant.tenantId,
    id,
    actor.id,
    "item_edited",
  );
  await repository(dependencies).changeRequestUpdateStatus(
    tenant.tenantId,
    id,
    "reviewing",
  );
  return item;
}
const manualItemCategories = [
  "requirement",
  "affected_scope",
  "test_viewpoint",
] as const;
export async function changeRequestAddItem(
  dependencies: Dependencies,
  actor: Actor,
  id: string,
  input: { category: string; content: string },
) {
  const tenant = tenantFor(actor, ["draft_review"]);
  if (
    !actor.isOwner &&
    !(await repository(dependencies).changeRequestVisible(
      tenant.tenantId,
      actor.id,
      id,
    ))
  )
    throw new DomainError("not_found", "改修依頼が見つかりません");
  const request = await repository(dependencies).changeRequestGet(
    tenant.tenantId,
    actor.id,
    id,
  );
  if (!request) throw new DomainError("not_found", "改修依頼が見つかりません");
  if (request.status === "drafting")
    throw new DomainError("conflict", "下書きの作成中は項目を追加できません");
  const category = manualItemCategories.find(
    (candidate) => candidate === input.category,
  );
  if (!category) throw new DomainError("invalid", "項目の種類が不正です");
  if (!input.content.trim())
    throw new DomainError("invalid", "内容を入力してください");
  requireTextWithinLimit("項目の本文", input.content, LONG_TEXT_MAX_LENGTH);
  const item = await repository(dependencies).changeRequestAddItem(
    tenant.tenantId,
    id,
    { category, content: input.content },
  );
  if (!item) throw new DomainError("not_found", "改修依頼が見つかりません");
  await repository(dependencies).changeRequestAddHistory(
    tenant.tenantId,
    id,
    actor.id,
    "item_added",
  );
  if (request.status !== "draft_failed")
    await repository(dependencies).changeRequestUpdateStatus(
      tenant.tenantId,
      id,
      "reviewing",
    );
  return item;
}
export async function changeRequestEffort(
  dependencies: Dependencies,
  actor: Actor,
  id: string,
  itemId: string,
  effortDays: number | null,
) {
  const tenant = tenantFor(actor, ["estimate_management"]);
  if (effortDays !== null && (!Number.isFinite(effortDays) || effortDays < 0))
    throw new DomainError("invalid", "工数が不正です");
  const item = await repository(dependencies).changeRequestUpdateItemEffort(
    tenant.tenantId,
    id,
    itemId,
    effortDays,
  );
  if (!item) throw new DomainError("not_found", "項目が見つかりません");
  await repository(dependencies).changeRequestAddHistory(
    tenant.tenantId,
    id,
    actor.id,
    "item_effort_entered",
  );
  return item;
}
export async function changeRequestReview(
  dependencies: Dependencies,
  actor: Actor,
  id: string,
  itemId: string,
) {
  const tenant = tenantFor(actor, ["draft_review"]);
  const item = await repository(dependencies).changeRequestConfirmItem(
    tenant.tenantId,
    id,
    itemId,
  );
  if (!item) throw new DomainError("not_found", "項目が見つかりません");
  await repository(dependencies).changeRequestAddHistory(
    tenant.tenantId,
    id,
    actor.id,
    "item_confirmed",
  );
  if (
    await repository(dependencies).changeRequestAllItemsConfirmed(
      tenant.tenantId,
      id,
    )
  )
    await repository(dependencies).changeRequestUpdateStatus(
      tenant.tenantId,
      id,
      "confirmed",
    );
  else
    await repository(dependencies).changeRequestUpdateStatus(
      tenant.tenantId,
      id,
      "reviewing",
    );
  return item;
}
export async function changeRequestOutput(
  dependencies: Dependencies,
  actor: Actor,
  id: string,
): Promise<string> {
  const detail = await changeRequestGet(dependencies, actor, id);
  if (
    detail.status !== "confirmed" ||
    !detail.items.every((item) => item.reviewStatus === "confirmed")
  )
    throw new DomainError("conflict", "未確定の項目があります");
  const categories: Record<string, string> = {
    requirement: "要件",
    affected_scope: "影響する画面・帳票・データ",
    test_viewpoint: "テスト観点",
    estimate: "見積",
  };
  const lines = [
    `# ${detail.title}`,
    "",
    detail.body,
    "",
    ...detail.items.map(
      (item) =>
        `## ${categories[item.category]}\n${item.content}\n${item.sections.length ? item.sections.map((section) => `- ${section.documentTitle}（${section.location}）${section.sourceUrl ? ` ${section.sourceUrl}` : ""}`).join("\n") : "根拠資料なし"}${item.category === "estimate" ? `\n工数: ${detail.effortVisible ? (item.effortDays === null ? "未入力" : `${item.effortDays}日`) : ""}` : ""}`,
    ),
  ];
  await repository(dependencies).changeRequestAddHistory(
    actor.tenantId as string,
    id,
    actor.id,
    "exported",
  );
  return lines.join("\n");
}
export async function changeRequestDraftRun(
  dependencies: Dependencies,
  input: { tenantId: string; changeRequestId: string },
): Promise<void> {
  const repository = dependencies.changeRequests;
  const request = await repository.changeRequestGet(
    input.tenantId,
    "",
    input.changeRequestId,
  );
  if (request?.status !== "drafting") return;
  try {
    const tenant = await dependencies.tenants.findById(input.tenantId);
    const allResults: DraftingSearchResult[] = [];
    const session = dependencies.draftingModel.startSession(
      {
        model: tenant?.aiModel ?? "claude-sonnet-5-6",
        title: request.title,
        body: request.body,
        systemLabel: request.systemName,
      },
      async (query) => {
        const sections = await repository.sectionSearch(
          {
            tenantId: input.tenantId,
            customerSystemId: request.customerSystemId,
          },
          query,
        );
        allResults.push({
          callId: `citation-${allResults.length}`,
          sections,
        });
        return sections;
      },
    );
    let results: DraftingSearchResult[] = [];
    let submitted: DraftingItemProposal[] | null = null;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      allResults.push(...results);
      const step = await session.nextStep(results);
      if (step.kind === "submit") {
        submitted = step.items;
        break;
      }
      results = [];
      for (const search of step.searches.slice(0, 8))
        results.push({
          callId: search.callId,
          sections: await repository.sectionSearch(
            {
              tenantId: input.tenantId,
              customerSystemId: request.customerSystemId,
            },
            search.query,
          ),
        });
    }
    if (!submitted?.length) throw new Error("empty draft");
    const returned = new Set(
      allResults.flatMap((result) =>
        result.sections.map((section) => section.id),
      ),
    );
    const sections = allResults.flatMap((result) => result.sections);
    for (const item of submitted)
      requireTextWithinLimit("項目の本文", item.content, LONG_TEXT_MAX_LENGTH);
    await repository.changeRequestReplaceItems(
      input.tenantId,
      input.changeRequestId,
      submitted.map((item) => ({
        ...item,
        sectionIds: item.sectionIds.filter(
          (id) =>
            returned.has(id) &&
            typeof item.quotes?.[id] === "string" &&
            item.quotes[id].trim().length > 0,
        ),
        quotes: Object.fromEntries(
          item.sectionIds
            .filter(
              (id) =>
                returned.has(id) &&
                typeof item.quotes?.[id] === "string" &&
                item.quotes[id].trim().length > 0,
            )
            .map((id) => [id, item.quotes[id] ?? ""]),
        ),
        effortDays:
          item.category === "estimate" &&
          item.sectionIds.some((id) =>
            sections.some(
              (section) =>
                section.id === id && section.documentKind === "change_record",
            ),
          )
            ? item.effortDays
            : null,
      })),
    );
    await repository.changeRequestUpdateStatus(
      input.tenantId,
      input.changeRequestId,
      "reviewing",
    );
    await repository.changeRequestAddHistory(
      input.tenantId,
      input.changeRequestId,
      null,
      "draft_succeeded",
    );
  } catch (error) {
    await repository.changeRequestUpdateStatus(
      input.tenantId,
      input.changeRequestId,
      "draft_failed",
    );
    await repository.changeRequestAddHistory(
      input.tenantId,
      input.changeRequestId,
      null,
      "draft_failed",
    );
    try {
      if (dependencies.operatorEmail)
        await dependencies.mailer.sendDraftFailure(dependencies.operatorEmail, {
          changeRequestId: input.changeRequestId,
          url: `${dependencies.origin}/change-requests/${input.changeRequestId}`,
        });
    } catch (mailError) {
      console.error(mailError);
    }
    console.error(input.changeRequestId, error);
  }
}
