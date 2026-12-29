import type { Meta, StoryObj } from "@storybook/react-vite";
import { MarkdownText } from "./MarkdownText";

const meta = {
  title: "MarkdownText",
  component: MarkdownText,
} satisfies Meta<typeof MarkdownText>;
export default meta;

export const Document: StoryObj<typeof meta> = {
  args: {
    source:
      "# 改修内容\n\n[![build](https://img.example.test/build.svg)](https://ci.example.test/run)\n\n- **入力欄**を追加\n- 仕様書: `login.md`\n\n```\nnpm test\n```",
  },
};
