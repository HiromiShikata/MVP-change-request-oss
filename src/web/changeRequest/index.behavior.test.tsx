import { JSDOM } from "jsdom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiRequest = vi.hoisted(() => vi.fn(async () => null));
const reload = vi.hoisted(() => vi.fn(async () => undefined));

vi.mock("../shared/adapter/repository/useResource", () => ({
  useResource: () => ({
    data: {
      id: "request-a",
      title: "依頼",
      body: "本文",
      status: "reviewing",
      receivedOn: "2026-12-27",
      customerName: null,
      systemName: null,
      assignedUserName: null,
      assignedUserId: null,
      effortVisible: true,
      items: [
        {
          id: "item-a",
          category: "requirement",
          content: "現在の内容",
          reviewStatus: "unreviewed",
          effortDays: null,
          sections: [],
        },
      ],
      histories: [],
    },
    error: null,
    reload,
  }),
}));
vi.mock("../shared/adapter/repository/apiClient", () => ({ apiRequest }));

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/change-requests/request-a",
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
const { cleanup, fireEvent, render, screen, waitFor } = await import(
  "@testing-library/react"
);

import { App } from "./index";

beforeEach(() => {
  vi.clearAllMocks();
  apiRequest.mockResolvedValue(null);
});

afterEach(() => cleanup());

describe("change request item request paths", () => {
  it("keeps the edit, confirm, and effort requests", async () => {
    render(
      <App
        actor={{
          id: "actor",
          name: "担当者",
          email: "actor@example.test",
          tenantId: "tenant",
          tenantName: "テナント",
          isSuperAdmin: false,
          isOwner: true,
          permissions: [],
        }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "編集" }));
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "変更後" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() =>
      expect(apiRequest).toHaveBeenCalledWith(
        "PUT",
        "/api/change-requests/request-a/items/item-a",
        { content: "変更後" },
      ),
    );

    fireEvent.click(screen.getByRole("button", { name: "確定" }));
    await waitFor(() =>
      expect(apiRequest).toHaveBeenCalledWith(
        "PUT",
        "/api/change-requests/request-a/items/item-a/review",
        { reviewStatus: "confirmed" },
      ),
    );

    fireEvent.change(screen.getByRole("spinbutton"), {
      target: { value: "2.5" },
    });
    await waitFor(() =>
      expect(apiRequest).toHaveBeenCalledWith(
        "PUT",
        "/api/change-requests/request-a/items/item-a/effort",
        { effortDays: 2.5 },
      ),
    );
  });
});
