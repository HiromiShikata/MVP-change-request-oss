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
      status: "draft_failed",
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
    reload,
  }),
}));
vi.mock("../shared/adapter/repository/apiClient", () => ({ apiRequest }));

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/change-requests/new",
});
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  HTMLInputElement: dom.window.HTMLInputElement,
  HTMLTextAreaElement: dom.window.HTMLTextAreaElement,
  HTMLSelectElement: dom.window.HTMLSelectElement,
  HTMLFormElement: dom.window.HTMLFormElement,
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

import { App } from "./index";

const owner = {
  id: "actor",
  name: "担当者",
  email: "actor@example.test",
  tenantId: "tenant",
  tenantName: "テナント",
  isSuperAdmin: false,
  isOwner: true,
  permissions: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  apiRequest.mockResolvedValue(null);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("change request create and manual item pages", () => {
  it("defaults the received date to today in Japan and opens the new request after saving", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-31T15:30:00.000Z"));
    apiRequest.mockImplementation(async (method: string) =>
      method === "POST" ? { id: "request-new" } : null,
    );
    window.history.replaceState(null, "", "/change-requests/new");
    render(<App actor={owner} />);

    const date = document.querySelector<HTMLInputElement>("#request-date");
    expect(date?.value).toBe("2027-01-01");

    const title = document.querySelector<HTMLInputElement>("#request-title");
    const body = document.querySelector<HTMLTextAreaElement>("#request-body");
    if (!title || !body) throw new Error("expected the create form");
    fireEvent.change(title, { target: { value: "Title" } });
    fireEvent.change(body, { target: { value: "Body" } });
    fireEvent.submit(title.form as HTMLFormElement);

    await waitFor(() =>
      expect(window.location.pathname).toBe("/change-requests/request-new"),
    );
    expect(apiRequest).toHaveBeenCalledWith(
      "POST",
      "/api/change-requests",
      expect.objectContaining({ title: "Title", receivedOn: "2027-01-01" }),
    );
  });

  it("adds a manual item to the open request with its category and content", async () => {
    window.history.replaceState(null, "", "/change-requests/request-a");
    render(<App actor={owner} />);

    fireEvent.click(screen.getByRole("button", { name: "項目を手で追加" }));
    fireEvent.change(screen.getByLabelText("項目の種類"), {
      target: { value: "requirement" },
    });
    fireEvent.change(screen.getByLabelText("項目の本文"), {
      target: { value: "Manual requirement" },
    });
    fireEvent.click(screen.getByRole("button", { name: "追加" }));

    await waitFor(() =>
      expect(apiRequest).toHaveBeenCalledWith(
        "POST",
        "/api/change-requests/request-a/items",
        { category: "requirement", content: "Manual requirement" },
      ),
    );
    expect(reload).toHaveBeenCalled();
  });
});
