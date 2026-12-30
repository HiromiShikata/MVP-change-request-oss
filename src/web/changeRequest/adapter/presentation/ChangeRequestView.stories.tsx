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
