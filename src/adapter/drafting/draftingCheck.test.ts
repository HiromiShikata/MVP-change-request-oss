import { describe, expect, it } from "vitest";
import {
  checkedDraft,
  checkSchema,
  claimsEveryWork,
  isWrittenName,
} from "./draftingCheck";

const items = ["first", "second"];

const validReply = {
  requestedOutcome:
    "The requested state remains enabled and the failure stops.",
  verdicts: [
    { entry: 0, conflictingClause: "", contradicting: false },
    {
      entry: 1,
      conflictingClause: "The requested state is removed.",
      contradicting: true,
    },
  ],
  supported: [],
};

describe("checkedDraft", () => {
  it("uses every verdict and drops only contradicting entries", () => {
    const checked = checkedDraft(validReply, items, "Test provider");

    expect(checked.select(items)).toEqual(["first"]);
  });

  it.each([
    {
      name: "missing requested outcome",
      reply: { ...validReply, requestedOutcome: undefined },
    },
    {
      name: "blank requested outcome",
      reply: { ...validReply, requestedOutcome: "  " },
    },
    { name: "missing verdicts", reply: { ...validReply, verdicts: undefined } },
    {
      name: "verdicts is not an array",
      reply: { ...validReply, verdicts: "no" },
    },
    {
      name: "malformed verdict",
      reply: {
        ...validReply,
        verdicts: [{ entry: 0, conflictingClause: "", contradicting: "no" }],
      },
    },
    {
      name: "item has no verdict",
      reply: { ...validReply, verdicts: [validReply.verdicts[0]] },
    },
    {
      name: "item has duplicate verdicts",
      reply: {
        ...validReply,
        verdicts: [...validReply.verdicts, validReply.verdicts[0]],
      },
    },
    {
      name: "verdict entry is out of range",
      reply: {
        ...validReply,
        verdicts: [
          ...validReply.verdicts,
          { entry: 2, conflictingClause: "", contradicting: false },
        ],
      },
    },
  ])("rejects $name", ({ reply }) => {
    expect(() => checkedDraft(reply, items, "Test provider")).toThrow(
      "invalid draft check",
    );
  });

  it("rejects a reply that contradicts every item", () => {
    expect(() =>
      checkedDraft(
        {
          requestedOutcome: "Keep the requested state.",
          verdicts: items.map((_, entry) => ({
            entry,
            conflictingClause: "The requested state is removed.",
            contradicting: true,
          })),
          supported: [],
        },
        items,
        "Test provider",
      ),
    ).toThrow("Test provider drafted no item consistent with the request");
  });
});

describe("checkSchema", () => {
  it("requires the outcome and per-entry verdicts before supported citations", () => {
    expect(checkSchema.required).toEqual([
      "requestedOutcome",
      "verdicts",
      "supported",
    ]);
    expect(checkSchema.properties).toMatchObject({
      requestedOutcome: { type: "string" },
      verdicts: {
        type: "array",
        items: {
          type: "object",
          required: ["entry", "conflictingClause", "contradicting"],
        },
      },
    });
    expect(checkSchema.properties).not.toHaveProperty("contradicting");
  });
});

describe("isWrittenName", () => {
  const request =
    "受注一覧で選んだ受注ではなく、別の受注が削除されることがあります。一括削除の処理に値が送られると発生します。";
  const record =
    "この改修では、一括削除のボタンだけでなく、処理ルート、確認モーダル、関連する JavaScript も取り除き、直接リクエストした場合も利用できないようにしています。";

  it.each([
    "受注一覧画面",
    "一括削除ボタン",
    "関連 JavaScript",
    "削除処理のルート",
    "確認モーダル",
  ])("finds a reworded name in the request or documents: %s", (name) => {
    expect(isWrittenName(name, [request, record])).toBe(true);
  });

  it.each(["TaxCalculator", "サービスクラス（例: TaxCalculator）", "請求書"])(
    "does not find a name written nowhere: %s",
    (name) => {
      expect(isWrittenName(name, [request, record])).toBe(false);
    },
  );
});

describe("claimsEveryWork", () => {
  it.each([
    "税額計算ロジックの修正およびユニットテスト追加",
    "受注登録の修正とテスト追加",
    "納品書の表示を修正し、テストを追加する。",
  ])("rejects a claim of only one of the joined works: %s", (content) => {
    const claim = content.slice(content.indexOf("テスト")).replace("。", "");

    expect(claimsEveryWork(content, claim)).toBe(false);
    expect(claimsEveryWork(content, content.replace("。", ""))).toBe(true);
  });

  it("accepts a partial claim of an entry with one work", () => {
    expect(claimsEveryWork("商品ごとのテスト追加", "テスト追加")).toBe(true);
  });
});
