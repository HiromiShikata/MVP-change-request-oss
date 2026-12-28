import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it, vi } from "vitest";

const resourceReload = vi.hoisted(() => vi.fn(async () => undefined));
const apiRequest = vi.hoisted(() => vi.fn(async () => null));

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
      items: [],
      histories: [],
    },
    error: null,
    reload: resourceReload,
  }),
}));
vi.mock("../shared/adapter/repository/apiClient", () => ({ apiRequest }));
vi.mock("./adapter/presentation/ChangeRequestView", () => ({
  ChangeRequestView: (props: {
    onItemEdit: (itemId: string, content: string) => Promise<void>;
    onItemConfirm: (itemId: string) => Promise<void>;
    onItemEffort: (itemId: string, effortDays: number | null) => Promise<void>;
  }) => (
    <div>
      <button
        type="button"
        onClick={() => void props.onItemEdit("item-a", "変更後")}
      >
        edit
      </button>
      <button type="button" onClick={() => void props.onItemConfirm("item-a")}>
        confirm
      </button>
      <button
        type="button"
        onClick={() => void props.onItemEffort("item-a", 2.5)}
      >
        effort
      </button>
    </div>
  ),
}));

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

afterEach(() => cleanup());

describe("change request page item actions", () => {
  it("performs each item request and reloads after it succeeds", async () => {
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

    fireEvent.click(screen.getByRole("button", { name: "edit" }));
    await waitFor(() =>
      expect(apiRequest).toHaveBeenCalledWith(
        "PUT",
        "/api/change-requests/request-a/items/item-a",
        { content: "変更後" },
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "confirm" }));
    await waitFor(() =>
      expect(apiRequest).toHaveBeenCalledWith(
        "PUT",
        "/api/change-requests/request-a/items/item-a/review",
        { reviewStatus: "confirmed" },
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "effort" }));
    await waitFor(() =>
      expect(apiRequest).toHaveBeenCalledWith(
        "PUT",
        "/api/change-requests/request-a/items/item-a/effort",
        { effortDays: 2.5 },
      ),
    );
    expect(resourceReload).toHaveBeenCalledTimes(6);
  });
});
