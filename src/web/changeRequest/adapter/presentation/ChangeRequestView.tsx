import { useRef, useState } from "react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  LONG_TEXT_MAX_LENGTH,
  textLimitError,
} from "@/domain/entity/textLimit";
import { codePointLimitInputProps } from "@/web/shared/adapter/presentation/codePointLimitInputProps";
import { FormStatus } from "../../../shared/adapter/presentation/FormStatus";
import { MarkdownText } from "../../../shared/adapter/presentation/MarkdownText";
import type { FormFailure } from "../../../shared/domain/types";
import { DocumentSectionCitation } from "./DocumentSectionCitation";

type Section = {
  id: string;
  documentId: string;
  documentTitle: string;
  sourceUrl: string | null;
  location: string;
  body: string;
  quote: string;
};
type Item = {
  id: string;
  category: "requirement" | "affected_scope" | "test_viewpoint" | "estimate";
  content: string;
  origin: "ai" | "manual";
  reviewStatus: "unreviewed" | "modified" | "confirmed";
  effortDays: number | null;
  sections: Section[];
};
export type ManualItemCategory =
  "requirement" | "affected_scope" | "test_viewpoint";
type HistoryAction =
  | "created"
  | "assigned"
  | "draft_requested"
  | "draft_succeeded"
  | "draft_failed"
  | "item_added"
  | "item_edited"
  | "item_effort_entered"
  | "item_confirmed"
  | "exported";
type Request = {
  id: string;
  title: string;
  body: string;
  status: string;
  effortVisible: boolean;
  items: Item[];
  histories: {
    action: HistoryAction;
    userName: string | null;
    occurredAt: string;
  }[];
  assignedUserName?: string | null;
};
const categories: Array<[Item["category"], string]> = [
  ["requirement", "要件"],
  ["affected_scope", "影響する画面・帳票・データ"],
  ["test_viewpoint", "テスト観点"],
  ["estimate", "見積"],
];
const historyActionLabels: Record<HistoryAction, string> = {
  created: "登録",
  assigned: "担当者を変更",
  draft_requested: "下書きの作成を依頼",
  draft_succeeded: "下書きを作成",
  draft_failed: "下書きの作成に失敗",
  item_added: "項目を手で追加",
  item_edited: "項目を編集",
  item_effort_entered: "見積を入力",
  item_confirmed: "項目を確定",
  exported: "出力",
};
const manualItemCategories: Array<[ManualItemCategory, string]> = [
  ["requirement", "要件"],
  ["affected_scope", "影響する画面・帳票・データ"],
  ["test_viewpoint", "テスト観点"],
];
const origins = { ai: "AI で作成", manual: "手入力" } as const;
const states = {
  unreviewed: "未確認",
  modified: "修正済み",
  confirmed: "確定",
} as const;

const itemStateTone = {
  unreviewed: "caution",
  modified: "info",
  confirmed: "success",
} as const;
const requestStatusTone: Record<string, BadgeTone> = {
  received: "neutral",
  drafting: "info",
  draft_failed: "warning",
  reviewing: "caution",
  confirmed: "success",
};

function formatHistoryDate(value: string): string {
  return new Intl.DateTimeFormat("ja-JP", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(value));
}

function ItemCard({
  item,
  effortVisible,
  onItemEdit,
  onItemConfirm,
  onItemEffort,
}: {
  item: Item;
  effortVisible: boolean;
  onItemEdit: (itemId: string, content: string) => Promise<void>;
  onItemConfirm: (itemId: string) => Promise<void>;
  onItemEffort: (itemId: string, effortDays: number | null) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [content, setContent] = useState(item.content);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<FormFailure | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [effortInput, setEffortInput] = useState(
    item.effortDays === null ? "" : String(item.effortDays),
  );
  const effortSaves = useRef<Promise<void>>(Promise.resolve());
  const effortEditable = effortVisible && item.reviewStatus !== "confirmed";
  const saveContent = async () => {
    const lengthError = textLimitError(
      "項目の本文",
      content,
      LONG_TEXT_MAX_LENGTH,
    );
    if (lengthError !== null) throw new Error(lengthError);
    await onItemEdit(item.id, content);
  };
  const submit = async (action: () => Promise<void>, closeEditor = false) => {
    setPending(true);
    setFailure(null);
    setMessage(null);
    try {
      await action();
      setMessage("保存しました");
      if (closeEditor) setEditing(false);
    } catch (error) {
      setFailure({
        message: error instanceof Error ? error.message : String(error),
        rows: [],
      });
    } finally {
      setPending(false);
    }
  };
  return (
    <article className="grid min-w-0 gap-3 rounded-md border border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={itemStateTone[item.reviewStatus]} className="py-1">
            {states[item.reviewStatus]}
          </Badge>
          <span className="text-sm text-muted-foreground">
            {origins[item.origin]}
          </span>
        </div>
        <div className="flex min-w-0 gap-2">
          {item.reviewStatus !== "confirmed" ? (
            <button
              type="button"
              className="rounded-md border border-border px-3 py-1 text-sm"
              onClick={() => setEditing((value) => !value)}
            >
              編集
            </button>
          ) : null}
          <Button
            type="button"
            size="sm"
            disabled={pending || item.reviewStatus === "confirmed"}
            onClick={() => void submit(() => onItemConfirm(item.id))}
          >
            確定
          </Button>
        </div>
      </div>
      {editing ? (
        <>
          <Textarea
            value={content}
            {...codePointLimitInputProps(50000)}
            onChange={(event) => setContent(event.target.value)}
          />
          <button
            type="button"
            className="w-fit rounded-md border border-border px-3 py-1 text-sm"
            disabled={pending}
            onClick={() => void submit(saveContent, true)}
          >
            保存
          </button>
        </>
      ) : (
        <div className="whitespace-pre-wrap break-words">
          <MarkdownText source={item.content} />
        </div>
      )}
      <FormStatus failure={failure} message={message} />
      {effortEditable ? (
        <label className="grid max-w-40 gap-1 text-sm">
          工数（日）
          <input
            className="h-9 rounded-md border border-input px-2"
            type="number"
            min="0"
            step="0.5"
            value={effortInput}
            placeholder="未入力"
            onChange={(event) => {
              const typed = event.target.value;
              setEffortInput(typed);
              effortSaves.current = effortSaves.current.then(() =>
                submit(() =>
                  onItemEffort(item.id, typed === "" ? null : Number(typed)),
                ),
              );
            }}
          />
        </label>
      ) : effortVisible ? (
        <div className="grid max-w-40 gap-1 text-sm">
          工数（日）
          <span className="text-sm text-muted-foreground">
            {item.effortDays === null ? "未入力" : `${item.effortDays}日`}
          </span>
        </div>
      ) : null}
      <div className="grid min-w-0 gap-2">
        {item.sections.length === 0 ? (
          <p className="text-sm text-muted-foreground">根拠資料なし</p>
        ) : (
          item.sections.map((section) => (
            <DocumentSectionCitation key={section.id} section={section} />
          ))
        )}
      </div>
    </article>
  );
}

function ItemAddForm({
  onItemAdd,
}: {
  onItemAdd: (category: ManualItemCategory, content: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<ManualItemCategory>("requirement");
  const [content, setContent] = useState("");
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<FormFailure | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const submit = async () => {
    setPending(true);
    setFailure(null);
    setMessage(null);
    try {
      const lengthError = textLimitError(
        "項目の本文",
        content,
        LONG_TEXT_MAX_LENGTH,
      );
      if (lengthError !== null) throw new Error(lengthError);
      await onItemAdd(category, content);
      setContent("");
      setMessage("追加しました");
    } catch (error) {
      setFailure({
        message: error instanceof Error ? error.message : String(error),
        rows: [],
      });
    } finally {
      setPending(false);
    }
  };
  return (
    <section className="grid max-w-2xl gap-3">
      <button
        type="button"
        className="w-fit rounded-md border border-border px-3 py-2 text-sm"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        項目を手で追加
      </button>
      {open ? (
        <>
          <label className="grid max-w-sm gap-1 text-sm">
            項目の種類
            <select
              className="h-10 rounded-md border border-input px-3"
              value={category}
              onChange={(event) =>
                setCategory(event.target.value as ManualItemCategory)
              }
            >
              {manualItemCategories.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <div className="grid gap-1 text-sm">
            <Label htmlFor="manual-item-content">項目の本文</Label>
            <Textarea
              id="manual-item-content"
              value={content}
              {...codePointLimitInputProps(50000)}
              onChange={(event) => setContent(event.target.value)}
            />
          </div>
          <Button
            type="button"
            className="w-fit"
            disabled={pending}
            onClick={() => void submit()}
          >
            追加
          </Button>
          <FormStatus failure={failure} message={message} />
        </>
      ) : null}
    </section>
  );
}

export function ChangeRequestView({
  request,
  onRerun,
  onOutput,
  assignees = [],
  onAssign,
  onItemAdd,
  onItemEdit,
  onItemConfirm,
  onItemEffort,
}: {
  request: Request;
  onRerun?: () => void;
  onOutput?: () => void;
  assignees?: { id: string; name: string }[];
  onAssign?: (id: string | null) => void;
  onItemAdd?: (category: ManualItemCategory, content: string) => Promise<void>;
  onItemEdit: (itemId: string, content: string) => Promise<void>;
  onItemConfirm: (itemId: string) => Promise<void>;
  onItemEffort: (itemId: string, effortDays: number | null) => Promise<void>;
}) {
  const confirmed =
    request.items.length > 0 &&
    request.items.every((item) => item.reviewStatus === "confirmed");
  return (
    <article className="grid min-w-0 gap-5">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold">{request.title}</h1>
          <div className="mt-2">
            <MarkdownText source={request.body} />
          </div>
        </div>
        <Badge
          tone={requestStatusTone[request.status]}
          className="py-1 text-sm"
        >
          {{
            received: "受付",
            drafting: "下書き作成中",
            draft_failed: "下書き作成失敗",
            reviewing: "整理中",
            confirmed: "確定",
          }[request.status] ?? request.status}
        </Badge>
      </div>
      {request.assignedUserName !== undefined ? (
        <label className="grid max-w-sm gap-1 text-sm">
          担当者
          <select
            className="h-10 rounded-md border border-input px-3"
            value={
              assignees.find((item) => item.name === request.assignedUserName)
                ?.id ?? ""
            }
            onChange={(event) => onAssign?.(event.target.value || null)}
          >
            <option value="">未設定</option>
            {assignees.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {request.status === "draft_failed" ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm">
            下書きの作成に失敗しました。「再実行」で下書きを作り直すか、「項目を手で追加」で項目を手で入力できます。
          </p>
          <button
            type="button"
            className="rounded-md border border-border px-3 py-2 text-sm"
            onClick={onRerun}
          >
            再実行
          </button>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" disabled={!confirmed} onClick={onOutput}>
          出力
        </Button>
        {confirmed ? null : (
          <p className="text-sm text-muted-foreground">
            全項目を確定すると出力できます
          </p>
        )}
      </div>
      {onItemAdd ? <ItemAddForm onItemAdd={onItemAdd} /> : null}
      {categories.map(([category, label]) => (
        <section key={category} className="grid gap-3">
          <h2 className="text-lg font-semibold">{label}</h2>
          {request.items
            .filter((item) => item.category === category)
            .map((item) => (
              <ItemCard
                key={item.id}
                item={item}
                effortVisible={request.effortVisible}
                onItemEdit={onItemEdit}
                onItemConfirm={onItemConfirm}
                onItemEffort={onItemEffort}
              />
            ))}
        </section>
      ))}
      <section className="grid gap-2">
        <h2 className="text-lg font-semibold">履歴</h2>
        {request.histories.length === 0 ? (
          <p className="text-sm text-muted-foreground">履歴はありません</p>
        ) : (
          <ul className="grid gap-1 text-sm">
            {request.histories.map((history) => (
              <li key={`${history.occurredAt}-${history.action}`}>
                {formatHistoryDate(history.occurredAt)} /{" "}
                {history.userName ?? "システム"} /{" "}
                {historyActionLabels[history.action]}
              </li>
            ))}
          </ul>
        )}
      </section>
    </article>
  );
}
