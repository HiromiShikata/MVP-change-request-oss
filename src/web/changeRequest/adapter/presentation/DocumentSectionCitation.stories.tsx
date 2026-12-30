import type { Meta, StoryObj } from "@storybook/react-vite";
import { DocumentSectionCitation } from "./DocumentSectionCitation";

const meta = {
  title: "ChangeRequest/DocumentSectionCitation",
  component: DocumentSectionCitation,
} satisfies Meta<typeof DocumentSectionCitation>;
export default meta;

const section = {
  id: "section-a",
  documentId: "document-a",
  documentTitle: "ログイン仕様書",
  location: "第1章 / 入力欄",
  sourceUrl: "https://example.test/spec",
  quote: "",
};

export const ShortBody: StoryObj<typeof meta> = {
  args: { section: { ...section, body: "メールアドレスを入力します。" } },
};

export const LongBody: StoryObj<typeof meta> = {
  args: { section: { ...section, body: "入力条件\n".repeat(80) } },
};

export const QuotedBody: StoryObj<typeof meta> = {
  args: {
    section: {
      ...section,
      body: `${"入力条件\n".repeat(80)}メールアドレスは必須です。ほかの項目は任意です。`,
      quote: "メールアドレスは必須です。",
    },
  },
};

export const MarkdownLinkLocation: StoryObj<typeof meta> = {
  args: {
    section: {
      ...section,
      documentTitle: "CHANGELOG.md",
      location:
        "[2.308.0](https://github.com/example/sample-tool/compare/v2.307.1...v2.308.0) (2026-12-27) / / Features",
      body: "- Improve the sample tool's feature summary.",
    },
  },
};
