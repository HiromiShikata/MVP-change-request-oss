import { JSDOM } from "jsdom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const resourceData = vi.hoisted(() => ({
  current: null as {
    data: unknown;
    error: string | null;
    reload: () => Promise<void>;
  } | null,
}));

vi.mock("./shared/adapter/repository/useResource", () => ({
  useResource: () =>
    resourceData.current ?? {
      data: null,
      error: null,
      reload: async () => undefined,
    },
}));
vi.mock("./shared/adapter/repository/apiClient", () => ({
  apiRequest: vi.fn(async () => null),
}));

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/",
});
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  Node: dom.window.Node,
  Event: dom.window.Event,
});
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: dom.window.navigator,
});
const { cleanup, render, screen } = await import("@testing-library/react");

import { ChangeRequestView } from "./changeRequest/adapter/presentation/ChangeRequestView";
import { App as ChangeRequestApp } from "./changeRequest/index";
import { App as CustomerApp } from "./customer/index";
import { App as DocumentApp } from "./document/index";

const actor = {
  id: "user-a",
  name: "担当者",
  email: "operator@example.test",
  tenantId: "tenant-a",
  tenantName: "テナント",
  isSuperAdmin: false,
  isOwner: true,
  permissions: [
    "customer_management",
    "document_management",
    "change_request_intake",
    "draft_review",
    "estimate_management",
  ],
};

beforeEach(() => {
  window.history.replaceState(null, "", "/change-requests");
  resourceData.current = {
    data: { items: [] },
    error: null,
    reload: async () => undefined,
  };
});

afterEach(() => {
  cleanup();
  resourceData.current = null;
});

describe("Change request presentation", () => {
  it("shows 作成失敗 and 再実行 for a failed change request", async () => {
    resourceData.current = {
      data: {
        items: [{ id: "request", title: "依頼", status: "draft_failed" }],
      },
      error: null,
      reload: async () => undefined,
    };
    render(<ChangeRequestApp actor={actor} />);
    expect(await screen.findByText("作成失敗")).toBeTruthy();
    expect(screen.getByRole("button", { name: "再実行" })).toBeTruthy();
  });

  it("shows empty evidence, empty effort, badges, and disables output before confirmation", async () => {
    window.history.replaceState(null, "", "/change-requests/request");
    render(
      <ChangeRequestView
        request={{
          id: "request",
          title: "依頼",
          body: "本文",
          status: "reviewing",
          effortVisible: true,
          items: [
            {
              id: "item",
              category: "requirement",
              content: "要件",
              reviewStatus: "unreviewed",
              effortDays: null,
              sections: [],
            },
          ],
          histories: [],
        }}
      />,
    );
    expect(await screen.findByText("根拠資料なし")).toBeTruthy();
    expect(screen.getByPlaceholderText("未入力")).toBeTruthy();
    expect(screen.getByText("未確認")).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "出力" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it("shows cited document metadata and enables output only after every item is confirmed", async () => {
    window.history.replaceState(null, "", "/change-requests/request");
    render(
      <ChangeRequestView
        request={{
          id: "request",
          title: "依頼",
          body: "本文",
          status: "confirmed",
          effortVisible: true,
          items: [
            {
              id: "item",
              category: "requirement",
              content: "要件",
              reviewStatus: "confirmed",
              effortDays: 2,
              sections: [
                {
                  id: "section",
                  documentId: "document",
                  documentTitle: "仕様書",
                  sourceUrl: "https://docs.example.test/spec",
                  location: "第1章",
                  body: "本文の抜粋",
                },
              ],
            },
          ],
          histories: [],
        }}
      />,
    );
    expect(await screen.findByText("仕様書")).toBeTruthy();
    expect(screen.getByText("第1章")).toBeTruthy();
    expect(screen.getByText("本文の抜粋")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "出典" }).getAttribute("href"),
    ).toBe("https://docs.example.test/spec");
    expect(screen.getByText("2日")).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "出力" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });

  it("renders the customer and document apps through their exported App components", async () => {
    render(<CustomerApp actor={actor} />);
    expect(await screen.findByText("顧客")).toBeTruthy();
    cleanup();
    render(<DocumentApp actor={actor} />);
    expect(await screen.findByText("資料")).toBeTruthy();
  });
});

describe("MVP defects found on the screenshots", () => {
  const actorWithoutCustomerOrDocument = {
    ...actor,
    isOwner: false,
    permissions: ["change_request_intake", "draft_review"],
  };

  it("hides the add-customer action from an actor without customer_management", async () => {
    render(<CustomerApp actor={actorWithoutCustomerOrDocument} />);
    expect(await screen.findByText("顧客")).toBeTruthy();
    expect(screen.queryByText("顧客を追加")).toBeNull();
  });

  it("hides the add-document action from an actor without document_management", async () => {
    render(<DocumentApp actor={actorWithoutCustomerOrDocument} />);
    expect(await screen.findByText("資料")).toBeTruthy();
    expect(screen.queryByText("資料を追加")).toBeNull();
  });

  it("shows the add-customer action to an actor holding customer_management", async () => {
    render(<CustomerApp actor={actor} />);
    expect(await screen.findByText("顧客を追加")).toBeTruthy();
  });

  it("shows history actions in plain Japanese instead of internal codes", async () => {
    window.history.replaceState(null, "", "/change-requests/request");
    render(
      <ChangeRequestView
        request={{
          id: "request",
          title: "依頼",
          body: "本文",
          status: "draft_failed",
          effortVisible: true,
          items: [],
          histories: [
            {
              action: "created",
              userName: "担当者",
              occurredAt: "2026-12-26T00:00:00Z",
            },
            {
              action: "draft_failed",
              userName: null,
              occurredAt: "2026-12-26T00:01:00Z",
            },
          ],
        }}
      />,
    );
    expect(await screen.findByText(/登録$/)).toBeTruthy();
    expect(screen.getByText(/下書きの作成に失敗$/)).toBeTruthy();
    expect(screen.queryByText(/draft_failed/)).toBeNull();
    expect(screen.queryByText(/created/)).toBeNull();
  });

  it("renders the change request body as Markdown with the source URL linked", async () => {
    window.history.replaceState(null, "", "/change-requests/request");
    render(
      <ChangeRequestView
        request={{
          id: "request",
          title: "依頼",
          body: "## Problem\n\n- `項目` を直す\n\nFrom: https://github.com/example/repo/issues/1",
          status: "reviewing",
          effortVisible: true,
          items: [],
          histories: [],
        }}
      />,
    );
    expect(
      (await screen.findByRole("heading", { name: "Problem" })).tagName,
    ).toBe("H3");
    expect(screen.getByText("項目").tagName).toBe("CODE");
    expect(
      screen
        .getByRole("link", { name: "https://github.com/example/repo/issues/1" })
        .getAttribute("href"),
    ).toBe("https://github.com/example/repo/issues/1");
    expect(screen.queryByText(/## Problem/)).toBeNull();
  });

  it("keeps the change request status badge on one line", async () => {
    window.history.replaceState(null, "", "/change-requests/request");
    render(
      <ChangeRequestView
        request={{
          id: "request",
          title: "依頼",
          body: "本文",
          status: "reviewing",
          effortVisible: true,
          items: [],
          histories: [],
        }}
      />,
    );
    expect(
      screen
        .getByText("整理中")
        .className.split(" ")
        .includes("whitespace-nowrap"),
    ).toBe(true);
  });

  it("keeps the change request list status badge on one line", async () => {
    resourceData.current = {
      data: {
        items: [{ id: "request", title: "依頼", status: "draft_failed" }],
      },
      error: null,
      reload: async () => undefined,
    };
    render(<ChangeRequestApp actor={actor} />);
    expect(
      (await screen.findByText("作成失敗")).className
        .split(" ")
        .includes("whitespace-nowrap"),
    ).toBe(true);
  });
});
