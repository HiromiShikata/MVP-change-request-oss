import { JSDOM } from "jsdom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiRequest = vi.hoisted(() =>
  vi.fn(async (method: string, path: string, body?: unknown) => {
    if (method === "POST" && path === "/api/change-requests") return null;
    if (path === "/api/change-requests" || path === "/api/documents")
      return { items: [] };
    if (path === "/api/customer-systems")
      return {
        items: [
          {
            id: "system-a",
            customerName: "顧客 A",
            name: "システム A",
            product: null,
            version: null,
          },
        ],
      };
    if (path === "/api/change-request-assignees") return { items: [] };
    return body ?? null;
  }),
);

vi.mock("./shared/adapter/repository/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  apiRequest,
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
});
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: dom.window.navigator,
});
const { cleanup, fireEvent, render, screen, waitFor } = await import(
  "@testing-library/react"
);

import { App as ChangeRequestApp } from "./changeRequest/index";
import { App as DocumentApp } from "./document/index";
import { ApiError } from "./shared/adapter/repository/apiClient";

const actor = {
  id: "actor",
  name: "担当者",
  email: "actor@example.test",
  tenantId: "tenant",
  tenantName: "テナント",
  isSuperAdmin: false,
  isOwner: false,
  permissions: ["change_request_intake", "document_management"],
} as const;

const owner = { ...actor, isOwner: true } as const;

beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState(null, "", "/change-requests");
});

afterEach(() => cleanup());

describe("resource loading for list and new pages", () => {
  it.each([
    [
      "change requests",
      ChangeRequestApp,
      "/change-requests",
      actor,
      "/api/change-requests",
    ],
    [
      "new change request",
      ChangeRequestApp,
      "/change-requests/new",
      actor,
      "/api/change-requests",
    ],
    ["documents", DocumentApp, "/documents", owner, "/api/documents"],
    ["new document", DocumentApp, "/documents/new", owner, "/api/documents"],
  ])(
    "does not request a detail resource on the %s page",
    async (_name, Page, path, currentActor, resourcePath) => {
      window.history.replaceState(null, "", path);
      render(<Page actor={currentActor} />);

      await waitFor(() => expect(apiRequest).toHaveBeenCalled());
      expect(
        apiRequest.mock.calls.some(
          ([method, requestedPath]) =>
            method === "GET" && requestedPath.startsWith(`${resourcePath}/`),
        ),
      ).toBe(false);
    },
  );
});

describe("change request creation system selection", () => {
  it("requires a system for a non-owner", async () => {
    window.history.replaceState(null, "", "/change-requests/new");
    apiRequest.mockImplementation(async (method, path) => {
      if (method === "POST" && path === "/api/change-requests")
        throw new ApiError(403, "顧客を指定してください");
      if (path === "/api/change-requests") return { items: [] };
      if (path === "/api/customer-systems")
        return {
          items: [
            { id: "system-a", customerName: "顧客 A", name: "システム A" },
          ],
        };
      if (path === "/api/change-request-assignees") return { items: [] };
      return null;
    });
    render(<ChangeRequestApp actor={actor} />);

    const system = await screen.findByLabelText("システム");
    expect(system).toHaveProperty("required", true);
    expect(screen.queryByRole("option", { name: "指定なし" })).toBeNull();
  });

  it("shows the server rejection when a non-owner submission has no system", async () => {
    window.history.replaceState(null, "", "/change-requests/new");
    apiRequest.mockImplementation(async (method, path) => {
      if (method === "POST" && path === "/api/change-requests")
        throw new ApiError(403, "顧客を指定してください");
      if (path === "/api/change-requests") return { items: [] };
      if (path === "/api/customer-systems") return { items: [] };
      if (path === "/api/change-request-assignees") return { items: [] };
      return null;
    });
    render(<ChangeRequestApp actor={actor} />);

    fireEvent.change(screen.getByLabelText("タイトル"), {
      target: { value: "依頼" },
    });
    fireEvent.change(screen.getByLabelText("本文"), {
      target: { value: "本文" },
    });
    fireEvent.change(screen.getByLabelText("受付日"), {
      target: { value: "2026-12-27" },
    });
    const form = screen.getByRole("button", { name: "作成" }).closest("form");
    if (!form) throw new Error("creation form is missing");
    fireEvent.submit(form);

    expect((await screen.findByRole("alert")).textContent).toContain(
      "顧客を指定してください",
    );
  });

  it("keeps the unspecified choice and submits without a system for the Owner", async () => {
    window.history.replaceState(null, "", "/change-requests/new");
    render(<ChangeRequestApp actor={owner} />);

    const system = await screen.findByLabelText("システム");
    expect(system).toHaveProperty("required", false);
    expect(screen.getByRole("option", { name: "指定なし" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("タイトル"), {
      target: { value: "依頼" },
    });
    fireEvent.change(screen.getByLabelText("本文"), {
      target: { value: "本文" },
    });
    fireEvent.change(screen.getByLabelText("受付日"), {
      target: { value: "2026-12-27" },
    });
    const form = screen.getByRole("button", { name: "作成" }).closest("form");
    if (!form) throw new Error("creation form is missing");
    fireEvent.submit(form);

    await waitFor(() =>
      expect(apiRequest).toHaveBeenCalledWith(
        "POST",
        "/api/change-requests",
        expect.objectContaining({ customerSystemId: null }),
      ),
    );
  });
});
