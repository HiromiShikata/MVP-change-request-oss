import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { codePointLimitInputProps } from "@/web/shared/adapter/presentation/codePointLimitInputProps";
import { AppLink } from "../shared/adapter/presentation/AppLink";
import { CheckboxGroup } from "../shared/adapter/presentation/CheckboxGroup";
import { DataState } from "../shared/adapter/presentation/DataState";
import { FileField } from "../shared/adapter/presentation/FileField";
import { FormStatus } from "../shared/adapter/presentation/FormStatus";
import { formSubmitHandler } from "../shared/adapter/presentation/formValues";
import { MarkdownText } from "../shared/adapter/presentation/MarkdownText";
import { PageHeading } from "../shared/adapter/presentation/PageHeading";
import { PermissionDenied } from "../shared/adapter/presentation/PermissionDenied";
import { sectionLocationText } from "../shared/adapter/presentation/sectionLocationText";
import { apiRequest } from "../shared/adapter/repository/apiClient";
import { useMutation } from "../shared/adapter/repository/useMutation";
import { useResource } from "../shared/adapter/repository/useResource";
import { actorCanAccess, routeMatch } from "../shared/domain/route";
import type { Actor } from "../shared/domain/types";

type System = {
  id: string;
  customerName: string;
  name: string;
  product: string | null;
  version: string | null;
};
type Document = {
  id: string;
  title: string;
  kind: "specification" | "change_record" | "public_notice";
  sourceUrl: string | null;
  ingestStatus: "succeeded" | "failed";
  ingestError: string | null;
  fileName: string;
  createdAt: string;
  sectionCount: number;
  customerSystemIds: string[];
  stoppedAt: string | null;
  sections?: { id: string; location: string; body: string }[];
};
type SystemsResponse = { items: System[] };
type DocumentsResponse = { items: Document[] };
const kindLabels = {
  specification: "仕様書",
  change_record: "改修履歴",
  public_notice: "公開情報",
} as const;

function DocumentForm({
  systems,
  document,
  onSaved,
}: {
  systems: System[];
  document?: Document;
  onSaved: () => void;
}) {
  const mutation = useMutation(async (data: FormData) => {
    await apiRequest("POST", "/api/documents", data);
    onSaved();
    return "保存しました";
  });
  return (
    <form
      className="grid max-w-2xl gap-4"
      onSubmit={formSubmitHandler((data) => void mutation.submit(data))}
    >
      <FileField
        id="document-file"
        name="file"
        label="ファイル"
        accept=".md,.markdown,.txt,.csv,.html,.htm,.pdf"
        required={!document}
      />
      <div className="grid gap-1.5">
        <Label htmlFor="document-title">タイトル</Label>
        <Input
          id="document-title"
          name="title"
          defaultValue={document?.title}
          {...codePointLimitInputProps(200)}
          required
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="document-kind">種類</Label>
        <Select
          id="document-kind"
          name="kind"
          defaultValue={document?.kind ?? "specification"}
        >
          <option value="specification">仕様書</option>
          <option value="change_record">改修履歴</option>
          <option value="public_notice">公開情報</option>
        </Select>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="document-source">出典 URL</Label>
        <Input
          id="document-source"
          name="sourceUrl"
          type="url"
          {...codePointLimitInputProps(200)}
          defaultValue={document?.sourceUrl ?? ""}
        />
      </div>
      <CheckboxGroup
        legend="対象システム"
        name="customerSystemIds"
        options={systems.map((system) => ({
          value: system.id,
          label: `${system.customerName} / ${system.name}`,
        }))}
        selected={document?.customerSystemIds ?? []}
        empty="システムはありません"
      />
      <button
        type="button"
        className="h-9 rounded-md bg-primary px-4 text-sm text-primary-foreground"
        disabled={mutation.pending}
        onClick={(event) => {
          const form = event.currentTarget.form;
          if (form) void mutation.submit(new FormData(form));
        }}
      >
        保存
      </button>
      <FormStatus failure={mutation.failure} message={mutation.message} />
    </form>
  );
}

export function DocumentDetail({
  document,
  systems,
  reload,
  canManage,
}: {
  document: Document;
  systems: System[];
  reload: () => Promise<void>;
  canManage: boolean;
}) {
  const mutation = useMutation(async (ids: string[]) => {
    await apiRequest("PUT", `/api/documents/${document.id}/customer-systems`, {
      customerSystemIds: ids,
    });
    await reload();
    return "関連付けを保存しました";
  });
  const stopMutation = useMutation(async (stopped: boolean) => {
    await apiRequest("PUT", `/api/documents/${document.id}/stopped`, {
      stopped,
    });
    await reload();
    return stopped ? "使用を停止しました" : "使用を再開しました";
  });
  const [selected, setSelected] = useState(document.customerSystemIds);
  const sections = document.sections ?? [];
  const citedSectionIsShown = sections.some(
    (section) => `section-${section.id}` === window.location.hash.slice(1),
  );
  const [showAll, setShowAll] = useState(false);
  const bodyIsExpanded = showAll || citedSectionIsShown;
  return (
    <section className="grid min-w-0 gap-5">
      <div className="grid min-w-0 gap-2">
        <h2 className="break-words text-lg font-semibold">{document.title}</h2>
        <p className="break-all text-sm text-muted-foreground">
          {document.fileName} / {kindLabels[document.kind]}
        </p>
        {document.sourceUrl ? (
          <a className="break-all underline" href={document.sourceUrl}>
            出典
          </a>
        ) : null}
        {document.stoppedAt ? (
          <p className="text-sm font-medium">停止中</p>
        ) : null}
        {canManage ? (
          <div className="grid min-w-0 gap-2">
            <button
              type="button"
              className="w-fit rounded-md border border-border px-3 py-2 text-sm"
              disabled={stopMutation.pending}
              onClick={() =>
                void stopMutation.submit(document.stoppedAt === null)
              }
            >
              {document.stoppedAt ? "使用を再開" : "使用を停止"}
            </button>
            <FormStatus
              failure={stopMutation.failure}
              message={stopMutation.message}
            />
          </div>
        ) : null}
      </div>
      <div className="grid min-w-0 gap-2">
        <h3 className="font-medium">対象システム</h3>
        <div className="grid min-w-0 gap-2 grid-cols-1 sm:grid-cols-2">
          {systems.map((system) => (
            <label
              key={system.id}
              className="flex min-w-0 items-center gap-2 rounded-md border border-border p-3 text-sm"
            >
              <input
                type="checkbox"
                checked={selected.includes(system.id)}
                onChange={(event) =>
                  setSelected((current) =>
                    event.target.checked
                      ? [...current, system.id]
                      : current.filter((id) => id !== system.id),
                  )
                }
              />
              {system.customerName} / {system.name}
            </label>
          ))}
        </div>
        <button
          type="button"
          className="w-fit rounded-md border border-border px-3 py-2 text-sm"
          onClick={() => void mutation.submit(selected)}
        >
          保存
        </button>
        <FormStatus failure={mutation.failure} message={mutation.message} />
      </div>
      <div className="grid min-w-0 grid-cols-1 gap-3">
        <h3 className="font-medium">本文</h3>
        {document.ingestStatus === "succeeded" &&
        !bodyIsExpanded &&
        sections.length > 0 ? (
          <button
            type="button"
            className="w-fit rounded-md border border-border px-3 py-2 text-sm"
            onClick={() => setShowAll(true)}
          >
            全文を表示
          </button>
        ) : null}
        {document.ingestStatus === "failed" ? (
          <p role="alert">{document.ingestError}</p>
        ) : (
          <div
            className={
              bodyIsExpanded
                ? "grid min-w-0 gap-3"
                : "grid min-w-0 gap-3 max-h-dvh overflow-hidden"
            }
          >
            {sections.map((section) => (
              <article
                key={section.id}
                id={`section-${section.id}`}
                className="min-w-0 rounded-md border border-border p-3"
              >
                <h4 className="font-medium">
                  {sectionLocationText(section.location)}
                </h4>
                <MarkdownText source={section.body} />
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

export function App({ actor }: { actor: Actor }) {
  const path = window.location.pathname;
  const isNew = path === "/documents/new";
  const id = isNew ? null : (routeMatch("/documents/*", path)?.[0] ?? null);
  const documents = useResource<DocumentsResponse>("/api/documents");
  const systems = useResource<SystemsResponse>("/api/customer-systems");
  const document = documents.data?.items.find((item) => item.id === id);
  const detail = useResource<Document>(id ? `/api/documents/${id}` : null);
  const [saved, setSaved] = useState(false);
  const hash = window.location.hash;
  const hasMatchingSection = Boolean(
    document &&
      detail.data?.sections?.some(
        (section) => `section-${section.id}` === hash.slice(1),
      ),
  );
  useEffect(() => {
    if (!hasMatchingSection) return;
    const element = window.document.getElementById(hash.slice(1));
    element?.scrollIntoView?.({ block: "start" });
  }, [hash, hasMatchingSection]);
  if (
    actor.isSuperAdmin ||
    (isNew && !actorCanAccess(actor, "document_management"))
  )
    return <PermissionDenied />;
  return (
    <>
      <PageHeading title={isNew ? "資料の追加" : id ? "資料の詳細" : "資料"}>
        {!id && !isNew && actorCanAccess(actor, "document_management") ? (
          <AppLink
            href="/documents/new"
            className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground"
          >
            資料を追加
          </AppLink>
        ) : null}
      </PageHeading>
      <DataState
        loading={!documents.data || !systems.data}
        error={documents.error ?? systems.error}
        empty={
          !id &&
          !isNew &&
          Boolean(documents.data && documents.data.items.length === 0)
        }
        emptyText="資料はありません"
      />
      {isNew ? (
        <DocumentForm
          systems={systems.data?.items ?? []}
          onSaved={() => {
            setSaved(true);
            void documents.reload();
          }}
        />
      ) : id ? (
        document ? (
          <DocumentDetail
            document={detail.data ?? document}
            systems={systems.data?.items ?? []}
            reload={async () => {
              await documents.reload();
              await detail.reload();
            }}
            canManage={actorCanAccess(actor, "document_management")}
          />
        ) : (
          <p>資料が見つかりません</p>
        )
      ) : (
        <ul className="grid gap-3">
          {documents.data?.items.map((item) => (
            <li key={item.id} className="rounded-md border border-border p-4">
              <AppLink
                href={`/documents/${item.id}`}
                className="font-medium underline"
              >
                {item.title}
              </AppLink>
              <span className="ml-3 text-sm">{kindLabels[item.kind]}</span>
              {item.stoppedAt ? (
                <span className="ml-3 text-sm font-medium">停止中</span>
              ) : null}
              <p className="mt-1 break-all text-sm text-muted-foreground">
                {item.fileName}
              </p>
              {item.ingestStatus === "failed" ? (
                <p className="text-sm">読み込み失敗</p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {saved ? <p role="status">保存しました</p> : null}
    </>
  );
}
