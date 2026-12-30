import type { Meta, StoryObj } from "@storybook/react-vite";
import { App, DocumentDetail } from "./index";
export default { title: "Document/App", component: App } satisfies Meta<
  typeof App
>;
export const Default: StoryObj<typeof App> = {
  args: {
    actor: {
      id: "owner",
      name: "Owner A",
      email: "owner@example.com",
      tenantId: "tenant",
      tenantName: "Example Co., Ltd.",
      isSuperAdmin: false,
      isOwner: true,
      permissions: [],
    },
  },
};

export const Detail: StoryObj<typeof DocumentDetail> = {
  render: () => (
    <DocumentDetail
      document={{
        id: "document-a",
        title: "ログイン仕様書",
        kind: "specification",
        sourceUrl: null,
        ingestStatus: "succeeded",
        ingestError: null,
        fileName: "login.md",
        createdAt: "2026-12-27T00:00:00Z",
        sectionCount: 1,
        customerSystemIds: [],
        sections: [
          {
            id: "section-a",
            location: "第1章 / 入力欄",
            body: "# 入力条件\n\n[![build](https://img.example.test/build.svg)](https://ci.example.test/run)\n\n```\nnpm test\n```",
          },
        ],
      }}
      systems={[]}
      reload={async () => undefined}
    />
  ),
};

export const MarkdownHeadingLocation: StoryObj<typeof DocumentDetail> = {
  render: () => (
    <DocumentDetail
      document={{
        id: "document-a",
        title: "Sample changelog",
        kind: "change_record",
        sourceUrl: null,
        ingestStatus: "succeeded",
        ingestError: null,
        fileName: "CHANGELOG.md",
        createdAt: "2026-12-27T00:00:00Z",
        sectionCount: 1,
        customerSystemIds: [],
        sections: [
          {
            id: "section-a",
            location:
              "[2.308.0](https://github.com/example/sample-tool/compare/v2.307.1...v2.308.0) (2026-12-27) / / Features",
            body: "- Improve the sample tool's feature summary.",
          },
        ],
      }}
      systems={[]}
      reload={async () => undefined}
    />
  ),
};
