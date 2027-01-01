import { JSDOM } from "jsdom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiRequest = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => null));
const session = vi.hoisted(() => ({
  actor: null as unknown,
}));

vi.mock("./shared/adapter/repository/apiClient", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("./shared/adapter/repository/apiClient")
  >()),
  apiRequest: (...args: unknown[]) =>
    args[1] === "/api/auth/session" ? session.actor : apiRequest(...args),
}));

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/",
});
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  HTMLInputElement: dom.window.HTMLInputElement,
  Node: dom.window.Node,
  Event: dom.window.Event,
  FormData: dom.window.FormData,
});
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: dom.window.navigator,
});

const { cleanup, fireEvent, render, screen, waitFor } = await import(
  "@testing-library/react"
);
const { App } = await import("./App");
const { DocumentDetail } = await import("./document/index");
const { TenantSettingsForm } = await import(
  "./tenantSettings/adapter/presentation/TenantSettingsForm"
);
const { PermissionDenied } = await import(
  "./shared/adapter/presentation/PermissionDenied"
);

const baseDocument = {
  id: "document-a",
  title: "Login specification",
  kind: "specification" as const,
  sourceUrl: null,
  ingestStatus: "succeeded" as const,
  ingestError: null,
  fileName: "login.md",
  createdAt: "2026-12-27T00:00:00Z",
  sectionCount: 12,
  customerSystemIds: [],
  stoppedAt: null,
};
const longSections = Array.from({ length: 12 }, (_, index) => ({
  id: `section-${index}`,
  location: `第${index + 1}章`,
  body: `Body ${index + 1}.`,
}));
const noPermissionActor = {
  id: "actor",
  name: "担当者",
  email: "actor@example.test",
  tenantId: "tenant",
  tenantName: "テナント",
  isSuperAdmin: false,
  isOwner: false,
  permissions: [] as string[],
};

beforeEach(() => {
  apiRequest.mockClear();
  window.history.replaceState(null, "", "/");
});
afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});

describe("permission-denied page", () => {
  it("shows the heading and the request to the tenant Owner", () => {
    render(<PermissionDenied />);

    expect(
      screen.getByRole("heading", { name: "権限がありません" }),
    ).toBeTruthy();
    expect(screen.getByText(/テナントの Owner/)).toBeTruthy();
  });

  it("shows the permission page for a gated screen opened without permission", async () => {
    session.actor = noPermissionActor;
    window.history.replaceState(null, "", "/users");

    render(<App />);

    expect(
      await screen.findByRole("heading", { name: "権限がありません" }),
    ).toBeTruthy();
    expect(screen.queryByText("ページがありません")).toBeNull();
  });

  it("keeps the not-found page for a screen that does not exist", async () => {
    session.actor = noPermissionActor;
    window.history.replaceState(null, "", "/no-such-screen");

    render(<App />);

    expect(
      await screen.findByRole("heading", { name: "ページがありません" }),
    ).toBeTruthy();
    expect(screen.queryByText("権限がありません")).toBeNull();
  });
});

describe("document detail", () => {
  it("stops a document that is in use", async () => {
    render(
      <DocumentDetail
        document={baseDocument}
        systems={[]}
        reload={async () => undefined}
        canManage={true}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "使用を停止" }));

    await waitFor(() =>
      expect(apiRequest).toHaveBeenCalledWith(
        "PUT",
        "/api/documents/document-a/stopped",
        { stopped: true },
      ),
    );
  });

  it("shows the stopped mark and resumes a stopped document", async () => {
    render(
      <DocumentDetail
        document={{ ...baseDocument, stoppedAt: "2026-12-28T00:00:00Z" }}
        systems={[]}
        reload={async () => undefined}
        canManage={true}
      />,
    );

    expect(screen.getByText("停止中")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "使用を再開" }));

    await waitFor(() =>
      expect(apiRequest).toHaveBeenCalledWith(
        "PUT",
        "/api/documents/document-a/stopped",
        { stopped: false },
      ),
    );
  });

  it("hides the stop control from an actor without the management permission", () => {
    render(
      <DocumentDetail
        document={baseDocument}
        systems={[]}
        reload={async () => undefined}
        canManage={false}
      />,
    );

    expect(screen.queryByRole("button", { name: "使用を停止" })).toBeNull();
  });

  it("shows the first sections and the rest after the full-text button", () => {
    const { container } = render(
      <DocumentDetail
        document={{ ...baseDocument, sections: longSections }}
        systems={[]}
        reload={async () => undefined}
        canManage={false}
      />,
    );

    const body = container.querySelector(".max-h-dvh");
    expect(body).not.toBeNull();
    expect(body?.querySelectorAll("article")).toHaveLength(12);
    fireEvent.click(screen.getByRole("button", { name: "全文を表示" }));
    expect(container.querySelector(".max-h-dvh")).toBeNull();
    expect(container.querySelectorAll("article")).toHaveLength(12);
    expect(screen.queryByRole("button", { name: "全文を表示" })).toBeNull();
  });

  it("limits the first view by viewport height, not by section count", () => {
    const { container } = render(
      <DocumentDetail
        document={{
          ...baseDocument,
          sections: [{ id: "section-only", location: "第1章", body: "Only." }],
        }}
        systems={[]}
        reload={async () => undefined}
        canManage={false}
      />,
    );

    expect(container.querySelector(".max-h-dvh")).not.toBeNull();
    expect(screen.getByRole("button", { name: "全文を表示" })).not.toBeNull();
  });

  it("places the full-text button below the preview body", () => {
    const { container } = render(
      <DocumentDetail
        document={{ ...baseDocument, sections: longSections }}
        systems={[]}
        reload={async () => undefined}
        canManage={false}
      />,
    );

    const body = container.querySelector(".max-h-dvh");
    const button = screen.getByRole("button", { name: "全文を表示" });
    expect(body).not.toBeNull();
    expect(
      body?.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("renders a cited section beyond the preview so the link opens it", () => {
    window.history.replaceState(
      null,
      "",
      "/documents/document-a#section-section-11",
    );
    const { container } = render(
      <DocumentDetail
        document={{ ...baseDocument, sections: longSections }}
        systems={[]}
        reload={async () => undefined}
        canManage={false}
      />,
    );

    expect(container.querySelector(".max-h-dvh")).toBeNull();
    expect(container.querySelectorAll("article")).toHaveLength(12);
    expect(container.querySelector("#section-section-11")).not.toBeNull();
  });
});

describe("tenant settings form", () => {
  const settings = {
    name: "Example Co., Ltd.",
    aiModel: "kept-model",
    monthlyUsageLimit: null,
    aiModelInUse: false,
  };

  it("hides the AI model field and provider descriptions when the value is not used", () => {
    const { container } = render(
      <TenantSettingsForm
        settings={settings}
        pending={false}
        failure={null}
        message={null}
        onSubmit={() => undefined}
      />,
    );

    expect(screen.queryByText("AI モデル")).toBeNull();
    expect(container.querySelector('input[name="aiModel"]')).toBeNull();
    expect(container.textContent).not.toContain("Workers AI");
    expect(container.textContent).not.toContain("Anthropic");
  });

  it("keeps the stored AI model when the field is hidden", () => {
    const onSubmit = vi.fn();
    render(
      <TenantSettingsForm
        settings={settings}
        pending={false}
        failure={null}
        message={null}
        onSubmit={onSubmit}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ aiModel: "kept-model" }),
    );
  });

  it("shows the AI model field when the drafting provider uses it", () => {
    const { container } = render(
      <TenantSettingsForm
        settings={{ ...settings, aiModelInUse: true }}
        pending={false}
        failure={null}
        message={null}
        onSubmit={() => undefined}
      />,
    );

    expect(screen.getByText("AI モデル")).toBeTruthy();
    expect(container.querySelector('input[name="aiModel"]')).not.toBeNull();
  });
});
