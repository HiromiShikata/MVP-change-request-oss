import { useEffect } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { codePointLimitInputProps } from "@/web/shared/adapter/presentation/codePointLimitInputProps";
import { AppLink } from "../shared/adapter/presentation/AppLink";
import { DataState } from "../shared/adapter/presentation/DataState";
import { FormStatus } from "../shared/adapter/presentation/FormStatus";
import {
  formSubmitHandler,
  formText,
} from "../shared/adapter/presentation/formValues";
import { navigate } from "../shared/adapter/presentation/navigation";
import { PageHeading } from "../shared/adapter/presentation/PageHeading";
import { PermissionDenied } from "../shared/adapter/presentation/PermissionDenied";
import { apiRequest } from "../shared/adapter/repository/apiClient";
import { useMutation } from "../shared/adapter/repository/useMutation";
import { useResource } from "../shared/adapter/repository/useResource";
import { actorCanAccess, routeMatch } from "../shared/domain/route";
import type { Actor } from "../shared/domain/types";
import {
  ChangeRequestView,
  type ManualItemCategory,
} from "./adapter/presentation/ChangeRequestView";
import { todayInJapanDate } from "./domain/todayInJapanDate";

type System = { id: string; customerName: string; name: string };
type Summary = {
  id: string;
  title: string;
  status: string;
  receivedOn: string;
  customerName: string | null;
  systemName: string | null;
  assignedUserName: string | null;
};
type Detail = Summary & {
  body: string;
  effortVisible: boolean;
  items: Parameters<typeof ChangeRequestView>[0]["request"]["items"];
  histories: Parameters<typeof ChangeRequestView>[0]["request"]["histories"];
  assignedUserId: string | null;
};

function CreateForm({
  systems,
  isOwner,
  onSaved,
}: {
  systems: System[];
  isOwner: boolean;
  onSaved: (id: string) => void;
}) {
  const mutation = useMutation(
    async (data: {
      title: string;
      body: string;
      receivedOn: string;
      customerSystemId: string | null;
      assignedUserId: string | null;
    }) => {
      const created = await apiRequest<{ id: string }>(
        "POST",
        "/api/change-requests",
        data,
      );
      onSaved(created.id);
      return "保存しました";
    },
  );
  return (
    <form
      className="grid max-w-2xl gap-4"
      onSubmit={formSubmitHandler(
        (data) =>
          void mutation.submit({
            title: formText(data, "title"),
            body: formText(data, "body"),
            receivedOn: formText(data, "receivedOn"),
            customerSystemId: formText(data, "customerSystemId") || null,
            assignedUserId: formText(data, "assignedUserId") || null,
          }),
      )}
    >
      <div className="grid gap-1.5">
        <Label htmlFor="request-title">タイトル</Label>
        <Input
          id="request-title"
          name="title"
          {...codePointLimitInputProps(200)}
          required
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="request-body">本文</Label>
        <Textarea
          id="request-body"
          name="body"
          {...codePointLimitInputProps(50000)}
          required
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="request-date">受付日</Label>
        <Input
          id="request-date"
          name="receivedOn"
          type="date"
          defaultValue={todayInJapanDate(new Date())}
          required
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="request-system">システム</Label>
        <Select id="request-system" name="customerSystemId" required={!isOwner}>
          {isOwner ? <option value="">指定なし</option> : null}
          {!isOwner ? <option value="">選択してください</option> : null}
          {systems.map((system) => (
            <option key={system.id} value={system.id}>
              {system.customerName} / {system.name}
            </option>
          ))}
        </Select>
      </div>
      <button
        type="submit"
        className="h-9 rounded-md bg-primary px-4 text-sm text-primary-foreground"
        disabled={mutation.pending}
      >
        作成
      </button>
      <FormStatus failure={mutation.failure} message={mutation.message} />
    </form>
  );
}

export function App({ actor }: { actor: Actor }) {
  const path = window.location.pathname;
  const id = routeMatch("/change-requests/*", path)?.[0] ?? null;
  const isNew = path === "/change-requests/new";
  const list = useResource<{ items: Summary[] }>("/api/change-requests");
  const detail = useResource<Detail>(
    id && !isNew ? `/api/change-requests/${id}` : null,
  );
  const systems = useResource<{ items: System[] }>("/api/customer-systems");
  const assignees = useResource<{ items: { id: string; name: string }[] }>(
    "/api/change-request-assignees",
  );
  const reload = async () => {
    await list.reload();
    await detail.reload();
  };
  useEffect(() => {
    if (detail.data?.status !== "drafting") return;
    const timer = window.setInterval(() => void detail.reload(), 1500);
    return () => window.clearInterval(timer);
  }, [detail]);
  const rerun = useMutation(async () => {
    await apiRequest("POST", `/api/change-requests/${id}/draft`);
    await reload();
    return "再実行しました";
  });
  const assign = useMutation(async (assignedUserId: string | null) => {
    await apiRequest("PUT", `/api/change-requests/${id}/assignee`, {
      assignedUserId,
    });
    await reload();
    return "担当者を保存しました";
  });
  const addItem = async (category: ManualItemCategory, content: string) => {
    await apiRequest("POST", `/api/change-requests/${id}/items`, {
      category,
      content,
    });
    await reload();
  };
  const editItem = async (itemId: string, content: string) => {
    await apiRequest("PUT", `/api/change-requests/${id}/items/${itemId}`, {
      content,
    });
    await reload();
  };
  const confirmItem = async (itemId: string) => {
    await apiRequest(
      "PUT",
      `/api/change-requests/${id}/items/${itemId}/review`,
      { reviewStatus: "confirmed" },
    );
    await reload();
  };
  const saveItemEffort = async (itemId: string, effortDays: number | null) => {
    await apiRequest(
      "PUT",
      `/api/change-requests/${id}/items/${itemId}/effort`,
      { effortDays },
    );
    await reload();
  };
  if (
    actor.isSuperAdmin ||
    (isNew && !actorCanAccess(actor, "change_request_intake"))
  )
    return <PermissionDenied />;
  return (
    <>
      <PageHeading
        title={isNew ? "改修依頼の作成" : id ? "改修依頼の詳細" : "改修依頼"}
      >
        {!id && !isNew && actorCanAccess(actor, "change_request_intake") ? (
          <AppLink
            href="/change-requests/new"
            className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground"
          >
            改修依頼を作成
          </AppLink>
        ) : null}
      </PageHeading>
      <DataState
        loading={!list.data}
        error={list.error}
        empty={
          !id && !isNew && Boolean(list.data && list.data.items.length === 0)
        }
        emptyText="改修依頼はありません"
      />
      {isNew ? (
        <CreateForm
          systems={systems.data?.items ?? []}
          isOwner={actor.isOwner}
          onSaved={(createdId) => navigate(`/change-requests/${createdId}`)}
        />
      ) : id ? (
        detail.data ? (
          <>
            <ChangeRequestView
              request={detail.data}
              onRerun={() => void rerun.submit(null)}
              onOutput={() =>
                window.open(`/api/change-requests/${id}/output`, "_blank")
              }
              assignees={assignees.data?.items ?? []}
              onAssign={(value) => void assign.submit(value)}
              onItemAdd={
                actorCanAccess(actor, "draft_review") ? addItem : undefined
              }
              onItemEdit={editItem}
              onItemConfirm={confirmItem}
              onItemEffort={saveItemEffort}
            />
            <FormStatus
              failure={rerun.failure ?? assign.failure}
              message={rerun.message ?? assign.message}
            />
          </>
        ) : (
          <DataState
            loading={!detail.data}
            error={detail.error}
            empty={false}
            emptyText=""
          />
        )
      ) : (
        <ul className="grid gap-3">
          {list.data?.items.map((item) => (
            <li key={item.id} className="rounded-md border border-border p-4">
              <AppLink
                href={`/change-requests/${item.id}`}
                className="font-medium underline"
              >
                {item.title}
              </AppLink>
              <span className="ml-3 whitespace-nowrap rounded-full border border-border px-2 py-1 text-xs">
                {{
                  received: "受付",
                  drafting: "下書き作成中",
                  draft_failed: "作成失敗",
                  reviewing: "整理中",
                  confirmed: "確定",
                }[item.status] ?? item.status}
              </span>
              <p className="mt-2 text-sm text-muted-foreground">
                {item.receivedOn} / {item.customerName ?? "顧客なし"} /{" "}
                {item.systemName ?? "システムなし"}
              </p>
              {item.status === "draft_failed" ? (
                <button
                  type="button"
                  className="mt-2 rounded-md border border-border px-3 py-1 text-sm"
                  onClick={() => {
                    window.history.pushState(
                      null,
                      "",
                      `/change-requests/${item.id}`,
                    );
                    void rerun.submit(null);
                  }}
                >
                  再実行
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
