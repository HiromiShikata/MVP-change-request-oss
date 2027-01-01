import { JSDOM } from "jsdom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  LONG_TEXT_MAX_LENGTH,
  ONE_LINE_TEXT_MAX_LENGTH,
} from "@/domain/entity/textLimit";

const resourceData = vi.hoisted(() => ({
  current: new Map<string, unknown>(),
}));
const apiRequest = vi.hoisted(() => vi.fn(async () => null));

vi.mock("./shared/adapter/repository/useResource", () => ({
  useResource: (path: string | null) => ({
    data: path ? (resourceData.current.get(path) ?? null) : null,
    error: null,
    reload: async () => undefined,
  }),
}));
vi.mock("./shared/adapter/repository/apiClient", () => ({ apiRequest }));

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
});
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: dom.window.navigator,
});
const { cleanup, fireEvent, render, waitFor } = await import(
  "@testing-library/react"
);
const { ChangeRequestView } = await import(
  "./changeRequest/adapter/presentation/ChangeRequestView"
);

import { App as ChangeRequestApp } from "./changeRequest/index";
import { App as CustomerApp } from "./customer/index";
import { App as DocumentApp } from "./document/index";

const actor = {
  id: "actor",
  name: "担当者",
  email: "actor@example.test",
  tenantId: "tenant",
  tenantName: "テナント",
  isSuperAdmin: false,
  isOwner: true,
  permissions: [],
} as const;

const customerA = {
  id: "customer-a",
  name: "Customer A",
  status: "active",
  systems: [
    {
      id: "system-a",
      customerId: "customer-a",
      name: "System A",
      product: "Product",
      version: "1",
    },
  ],
};

beforeEach(() => {
  resourceData.current = new Map<string, unknown>([
    ["/api/customers", { items: [customerA] }],
    ["/api/documents", { items: [] }],
    ["/api/customer-systems", { items: [] }],
    ["/api/change-requests", { items: [] }],
    ["/api/change-request-assignees", { items: [] }],
  ]);
});

afterEach(() => {
  cleanup();
});

function maxLengthOf(container: HTMLElement, id: string): string | null {
  const element = container.ownerDocument.getElementById(id);
  expect(element, `#${id} is rendered`).not.toBeNull();
  return element?.getAttribute("maxlength") ?? null;
}

describe("screen input length limits match the server limits", () => {
  it("caps customer and system name, product, and version fields", () => {
    window.history.replaceState(null, "", "/customers/customer-a");
    const { container } = render(<CustomerApp actor={actor} />);
    expect(maxLengthOf(container, "customer-name")).toBe(
      String(2 * ONE_LINE_TEXT_MAX_LENGTH),
    );
    expect(maxLengthOf(container, "system-a-name")).toBe(
      String(2 * ONE_LINE_TEXT_MAX_LENGTH),
    );
    expect(maxLengthOf(container, "system-a-product")).toBe(
      String(2 * ONE_LINE_TEXT_MAX_LENGTH),
    );
    expect(maxLengthOf(container, "system-a-version")).toBe(
      String(2 * ONE_LINE_TEXT_MAX_LENGTH),
    );
  });

  it("caps the document title", () => {
    window.history.replaceState(null, "", "/documents/new");
    const { container } = render(<DocumentApp actor={actor} />);
    expect(maxLengthOf(container, "document-title")).toBe(
      String(2 * ONE_LINE_TEXT_MAX_LENGTH),
    );
  });

  it("caps the change request title and body", () => {
    window.history.replaceState(null, "", "/change-requests/new");
    const { container } = render(<ChangeRequestApp actor={actor} />);
    expect(maxLengthOf(container, "request-title")).toBe(
      String(2 * ONE_LINE_TEXT_MAX_LENGTH),
    );
    expect(maxLengthOf(container, "request-body")).toBe(
      String(2 * LONG_TEXT_MAX_LENGTH),
    );
  });

  it("caps the item content editor", () => {
    const { container } = render(
      <ChangeRequestView
        request={{
          id: "request-a",
          title: "Request A",
          body: "Body",
          status: "reviewing",
          effortVisible: false,
          items: [
            {
              id: "item-a",
              category: "requirement",
              content: "Item content",
              reviewStatus: "unreviewed",
              effortDays: null,
              sections: [],
            },
          ],
          histories: [],
        }}
        onItemEdit={async () => undefined}
        onItemConfirm={async () => undefined}
        onItemEffort={async () => undefined}
      />,
    );
    const editButton = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === "編集",
    );
    expect(editButton).toBeDefined();
    fireEvent.click(editButton as HTMLButtonElement);
    const editor = container.querySelector("textarea");
    expect(editor?.getAttribute("maxlength")).toBe(
      String(2 * LONG_TEXT_MAX_LENGTH),
    );
  });

  it("does not save item content over the limit and shows the limit message", async () => {
    const onItemEdit = vi.fn(async () => undefined);
    const { container } = render(
      <ChangeRequestView
        request={{
          id: "request-a",
          title: "Request A",
          body: "Body",
          status: "reviewing",
          effortVisible: false,
          items: [
            {
              id: "item-a",
              category: "requirement",
              content: "Item content",
              reviewStatus: "unreviewed",
              effortDays: null,
              sections: [],
            },
          ],
          histories: [],
        }}
        onItemEdit={onItemEdit}
        onItemConfirm={async () => undefined}
        onItemEffort={async () => undefined}
      />,
    );
    const editButton = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === "編集",
    );
    fireEvent.click(editButton as HTMLButtonElement);
    const editor = container.querySelector("textarea") as HTMLTextAreaElement;
    fireEvent.change(editor, {
      target: { value: "あ".repeat(LONG_TEXT_MAX_LENGTH + 1) },
    });
    const saveButton = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === "保存",
    );
    fireEvent.click(saveButton as HTMLButtonElement);
    await waitFor(() =>
      expect(container.textContent).toContain(
        "項目の本文は50000文字以内で入力してください",
      ),
    );
    expect(onItemEdit).not.toHaveBeenCalled();
  });
});
