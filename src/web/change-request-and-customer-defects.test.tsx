import { JSDOM } from "jsdom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const resourceData = vi.hoisted(() => ({ current: null as unknown }));

vi.mock("./shared/adapter/repository/useResource", () => ({
  useResource: () => ({
    data: resourceData.current,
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
});
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: dom.window.navigator,
});
const { cleanup, render, screen } = await import("@testing-library/react");

import { ChangeRequestView } from "./changeRequest/adapter/presentation/ChangeRequestView";
import { App as CustomerApp } from "./customer/index";

const actor = {
  id: "actor",
  name: "担当者",
  email: "actor@example.test",
  tenantId: "tenant",
  tenantName: "テナント",
  isSuperAdmin: false,
  isOwner: true,
  permissions: ["customer_management"],
} as const;

beforeEach(() => {
  vi.clearAllMocks();
  resourceData.current = {
    items: [
      {
        id: "customer-a",
        name: "顧客",
        status: "active",
        systems: [
          {
            id: "system-a",
            customerId: "customer-a",
            name: "非常に長い導入システム名を入力欄内に表示するための値",
            product: null,
            version: null,
          },
        ],
      },
    ],
  };
});

afterEach(() => cleanup());

describe("change request detail defects", () => {
  it("formats history timestamps as human-readable local dates", () => {
    const isoTimestamp = "2026-12-27T10:30:22.755Z";

    render(
      <ChangeRequestView
        request={{
          id: "request-a",
          title: "依頼",
          body: "本文",
          status: "reviewing",
          effortVisible: false,
          items: [],
          histories: [
            {
              action: "created",
              userName: "担当者",
              occurredAt: isoTimestamp,
            },
          ],
        }}
      />,
    );

    const history = screen.getByRole("heading", { name: "履歴" }).parentElement;
    expect(history?.textContent).not.toContain(isoTimestamp);
    expect(history?.textContent).toMatch(/2026年12月27日|2026\/12\/27/);
  });

  it("shows local hours and minutes for same-day history timestamps", () => {
    const firstDate = new Date(2026, 11, 27, 10, 30, 22, 755);
    const secondDate = new Date(2026, 11, 27, 19, 45, 8, 120);
    const firstIsoTimestamp = firstDate.toISOString();
    const secondIsoTimestamp = secondDate.toISOString();
    const localDateTimeFormatter = new Intl.DateTimeFormat("ja-JP", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });

    render(
      <ChangeRequestView
        request={{
          id: "request-a",
          title: "依頼",
          body: "本文",
          status: "reviewing",
          effortVisible: false,
          items: [],
          histories: [
            {
              action: "created",
              userName: "担当者",
              occurredAt: firstIsoTimestamp,
            },
            {
              action: "updated",
              userName: "担当者",
              occurredAt: secondIsoTimestamp,
            },
          ],
        }}
      />,
    );

    const history = screen.getByRole("heading", { name: "履歴" }).parentElement;
    expect(history?.textContent).toContain(
      localDateTimeFormatter.format(firstDate),
    );
    expect(history?.textContent).toContain(
      localDateTimeFormatter.format(secondDate),
    );
    expect(history?.textContent).not.toContain(firstIsoTimestamp);
    expect(history?.textContent).not.toContain(secondIsoTimestamp);
  });

  it("renders 作成失敗 exactly once across the failed change request detail", () => {
    render(
      <ChangeRequestView
        request={{
          id: "request-a",
          title: "依頼",
          body: "本文",
          status: "draft_failed",
          effortVisible: false,
          items: [],
          histories: [],
        }}
      />,
    );

    expect(screen.getAllByText(/作成失敗/)).toHaveLength(1);
    expect(screen.getByRole("button", { name: "再実行" })).toBeTruthy();
  });
});

describe("customer detail defects", () => {
  it("renders the full system name in a non-input read-view element", async () => {
    window.history.replaceState(null, "", "/customers/customer-a");
    render(<CustomerApp actor={actor} />);

    const systemNameLabel = await screen.findByText("システム名");
    const systemName = systemNameLabel.nextElementSibling;
    expect(systemName?.tagName).not.toBe("INPUT");
    expect(systemName?.textContent).toContain(
      "非常に長い導入システム名を入力欄内に表示するための値",
    );
  });
});
