import { JSDOM } from "jsdom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const resourceData = vi.hoisted(() => ({
  current: new Map<string, unknown>(),
}));

vi.mock("./shared/adapter/repository/useResource", () => ({
  useResource: (path: string | null) => ({
    data: path ? (resourceData.current.get(path) ?? null) : null,
    error: null,
    reload: async () => undefined,
  }),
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
  FormData: dom.window.FormData,
  File: dom.window.File,
});
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: dom.window.navigator,
});
const { cleanup, fireEvent, render, screen } = await import(
  "@testing-library/react"
);

import { App as ChangeRequestApp } from "./changeRequest/index";
import { App as CustomerApp } from "./customer/index";
import { App as DocumentApp } from "./document/index";
import { FileImportPage } from "./organization";
import { TenantSettingsForm } from "./tenantSettings/adapter/presentation/TenantSettingsForm";

const actor = {
  id: "actor",
  name: "担当者",
  email: "actor@example.test",
  tenantId: "tenant",
  tenantName: "テナント",
  isSuperAdmin: false,
  isOwner: true,
  permissions: [
    "change_request_intake",
    "draft_review",
    "estimate_management",
    "document_management",
    "customer_management",
  ],
} as const;

beforeEach(() => {
  resourceData.current = new Map([
    ["/api/change-requests", { items: [] }],
    ["/api/customer-systems", { items: [] }],
    ["/api/documents", { items: [] }],
    ["/api/customers", { items: [] }],
  ]);
  window.history.replaceState(null, "", "/");
});

afterEach(() => cleanup());

describe("page layout and headings", () => {
  it.each([
    ["change-request list", ChangeRequestApp, "/change-requests", "改修依頼"],
    [
      "change-request create",
      ChangeRequestApp,
      "/change-requests/new",
      "改修依頼の作成",
    ],
    [
      "change-request detail",
      ChangeRequestApp,
      "/change-requests/request-a",
      "改修依頼の詳細",
    ],
    ["document list", DocumentApp, "/documents", "資料"],
    ["document create", DocumentApp, "/documents/new", "資料の追加"],
    ["document detail", DocumentApp, "/documents/document-a", "資料の詳細"],
    ["customer list", CustomerApp, "/customers", "顧客"],
    ["customer create", CustomerApp, "/customers/new", "顧客の追加"],
    ["customer edit", CustomerApp, "/customers/customer-a", "顧客の編集"],
  ])(
    "uses the required heading on the %s view",
    (_name, Page, path, heading) => {
      window.history.replaceState(null, "", path);
      if (path.endsWith("/request-a")) {
        resourceData.current.set("/api/change-requests/request-a", {
          id: "request-a",
          title: "依頼",
          body: "本文",
          status: "reviewing",
          receivedOn: "2026-12-29",
          customerName: null,
          systemName: null,
          assignedUserName: null,
          assignedUserId: null,
          effortVisible: false,
          items: [],
          histories: [],
        });
      }
      if (path.endsWith("/document-a")) {
        resourceData.current.set("/api/documents/document-a", {
          id: "document-a",
          title: "資料 A",
          kind: "specification",
          sourceUrl: null,
          ingestStatus: "succeeded",
          ingestError: null,
          fileName: "a.md",
          createdAt: "2026-12-29T00:00:00Z",
          sectionCount: 0,
          customerSystemIds: [],
        });
        resourceData.current.set("/api/documents", {
          items: [
            {
              id: "document-a",
              title: "資料 A",
              kind: "specification",
              sourceUrl: null,
              ingestStatus: "succeeded",
              ingestError: null,
              fileName: "a.md",
              createdAt: "2026-12-29T00:00:00Z",
              sectionCount: 0,
              customerSystemIds: [],
            },
          ],
        });
      }
      if (path.endsWith("/customer-a")) {
        resourceData.current.set("/api/customers", {
          items: [
            { id: "customer-a", name: "顧客 A", status: "active", systems: [] },
          ],
        });
      }

      const view = render(<Page actor={actor} />);
      expect(screen.getByRole("heading", { name: heading })).toBeTruthy();
      expect(view.container.querySelector("main")).toBeNull();
      const createLinks = screen.queryAllByRole("link", {
        name: /^(改修依頼を作成|資料を追加|顧客を追加)$/,
      });
      expect(createLinks).toHaveLength(
        ["/change-requests", "/documents", "/customers"].includes(path) ? 1 : 0,
      );
    },
  );

  it("shows a create link only on each list view", () => {
    for (const [Page, path, label] of [
      [ChangeRequestApp, "/change-requests", "改修依頼を作成"],
      [DocumentApp, "/documents", "資料を追加"],
      [CustomerApp, "/customers", "顧客を追加"],
    ] as const) {
      window.history.replaceState(null, "", path);
      const view = render(<Page actor={actor} />);
      expect(screen.getByRole("link", { name: label })).toBeTruthy();
      view.unmount();
    }
    for (const [Page, path, label] of [
      [ChangeRequestApp, "/change-requests/new", "改修依頼を作成"],
      [DocumentApp, "/documents/new", "資料を追加"],
      [CustomerApp, "/customers/new", "顧客を追加"],
    ] as const) {
      window.history.replaceState(null, "", path);
      render(<Page actor={actor} />);
      expect(screen.queryByRole("link", { name: label })).toBeNull();
      cleanup();
    }
  });
});

describe("organization import and tenant settings", () => {
  it("explains every organization and user CSV column and keeps its name visible", () => {
    render(<FileImportPage actor={actor} />);

    for (const text of [
      "code",
      "組織コード",
      "必須",
      "name",
      "組織名",
      "email",
      "メールアドレス",
      "氏名",
      "organization_code",
      "所属する組織のコード",
      "任意",
      "空欄可",
    ]) {
      expect(screen.getAllByText(new RegExp(text))).not.toHaveLength(0);
    }
  });

  it("explains the AI model provider and monthly limit empty values", () => {
    render(
      <TenantSettingsForm
        settings={{ name: "テナント", aiModel: null, monthlyUsageLimit: null }}
        pending={false}
        failure={null}
        message={null}
        onSubmit={() => undefined}
      />,
    );

    expect(screen.getByText(/Anthropic/).textContent).toContain("Workers AI");
    expect(screen.getByText(/Anthropic/).textContent).toContain("空欄");
    expect(screen.getByText(/Anthropic/).textContent).toContain(
      "claude-sonnet-5-6",
    );
    expect(screen.getByText(/Anthropic/).textContent).toContain("Llama 3.3");
    expect(screen.getByText(/上限なし/).textContent).toContain("空欄");
  });
});

describe("FileField", () => {
  it("shows Japanese empty, selected, and reset states", async () => {
    const { FileField } = await import(
      "./shared/adapter/presentation/FileField"
    );
    render(
      <form>
        <FileField id="file" name="file" label="ファイル" />
      </form>,
    );
    expect(screen.getByText("ファイルを選択")).toBeTruthy();
    expect(screen.getByText("選択されていません")).toBeTruthy();
    const input = screen.getByLabelText("ファイル") as HTMLInputElement;
    const file = new File(["body"], "sample.csv", { type: "text/csv" });
    fireEvent.change(input, { target: { files: [file] } });
    expect(screen.getByText("sample.csv")).toBeTruthy();
    fireEvent.reset(input.form as HTMLFormElement);
    expect(screen.getByText("選択されていません")).toBeTruthy();
  });

  it("is used by document creation and organization CSV import", async () => {
    const { FileField } = await import(
      "./shared/adapter/presentation/FileField"
    );
    expect(FileField).toBeTypeOf("function");
    window.history.replaceState(null, "", "/documents/new");
    const documentView = render(<DocumentApp actor={actor} />);
    expect((screen.getByLabelText("ファイル") as HTMLInputElement).type).toBe(
      "file",
    );
    documentView.unmount();
    render(<FileImportPage actor={actor} />);
    const inputs = screen.getAllByLabelText("CSV ファイル（UTF-8）");
    expect(inputs.map((input) => (input as HTMLInputElement).type)).toEqual([
      "file",
      "file",
    ]);
  });
});
