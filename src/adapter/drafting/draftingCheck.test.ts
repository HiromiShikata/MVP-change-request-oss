import { describe, expect, it } from "vitest";

import { claimsEveryWork, isWrittenName } from "./draftingCheck";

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
