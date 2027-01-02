import type { Meta, StoryObj } from "@storybook/react-vite";
import { ChangeRequestView } from "./ChangeRequestView";

const meta = {
  title: "ChangeRequest/ChangeRequestView",
  component: ChangeRequestView,
} satisfies Meta<typeof ChangeRequestView>;
export default meta;
export const Confirmed: StoryObj<typeof meta> = {
  args: {
    onItemEdit: async () => undefined,
    onItemConfirm: async () => undefined,
    onItemEffort: async () => undefined,
    request: {
      id: "request",
      title: "ログイン画面の変更",
      body: "## Problem\n\nTake ownership of `https://example.test/change-request/very-long-path-that-must-wrap-at-mobile-width`\n\n- **入力欄**を追加",
      status: "confirmed",
      effortVisible: true,
      histories: [],
      items: [
        {
          id: "item",
          category: "requirement",
          content: "入力欄を追加",
          origin: "ai",
          reviewStatus: "confirmed",
          effortDays: 2,
          sections: [
            {
              id: "section",
              documentId: "document",
              documentTitle: "ログイン仕様書",
              location: "第1章",
              body: "## 入力条件\n\n入力欄の値を確認します。\n\nTake ownership of https://example.test/change-request/very-long-path-that-must-wrap-at-mobile-width",
              sourceUrl: "https://example.test/spec",
              quote: "",
            },
          ],
        },
      ],
    },
  },
};

export const ItemMarkupAndEffort: StoryObj<typeof meta> = {
  args: {
    onItemEdit: async () => undefined,
    onItemConfirm: async () => undefined,
    onItemEffort: async () => undefined,
    request: {
      id: "request",
      title: "Sample change request",
      body: "## Problem\n\n- Review the requirements and effort values.",
      status: "reviewing",
      effortVisible: true,
      histories: [],
      items: [
        {
          id: "unreviewed-item",
          category: "requirement",
          content: "`claude` プロセスは `-p` を指定した場合に分類する。",
          origin: "ai",
          reviewStatus: "unreviewed",
          effortDays: null,
          sections: [],
        },
        {
          id: "confirmed-item",
          category: "requirement",
          content: "確定済みの要件",
          origin: "ai",
          reviewStatus: "confirmed",
          effortDays: 3,
          sections: [],
        },
      ],
    },
  },
};

export const DraftFailedWithManualItem: StoryObj<typeof meta> = {
  args: {
    onItemEdit: async () => undefined,
    onItemConfirm: async () => undefined,
    onItemEffort: async () => undefined,
    onItemAdd: async () => undefined,
    onRerun: () => undefined,
    request: {
      id: "request",
      title: "Sample change request",
      body: "## Problem\n\n- Add the missing requirement by hand.",
      status: "draft_failed",
      effortVisible: true,
      histories: [
        {
          action: "draft_failed",
          userName: null,
          occurredAt: "2027-01-01T10:00:00.000Z",
        },
        {
          action: "item_added",
          userName: "Sample user",
          occurredAt: "2027-01-01T10:05:00.000Z",
        },
      ],
      items: [
        {
          id: "manual-item",
          category: "test_viewpoint",
          content: "手で追加したテスト観点",
          origin: "manual",
          reviewStatus: "unreviewed",
          effortDays: null,
          sections: [],
        },
      ],
    },
  },
};
