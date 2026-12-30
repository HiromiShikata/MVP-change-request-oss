import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it, vi } from "vitest";

const apiRequest = vi.hoisted(() => vi.fn());

vi.mock("../../../shared/adapter/repository/apiClient", () => ({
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
});
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: dom.window.navigator,
});
const { cleanup, render, screen } = await import("@testing-library/react");

import { ChangeRequestView } from "./ChangeRequestView";

const item = (id: string, reviewStatus: "unreviewed" | "confirmed") => ({
  id,
  category: "requirement" as const,
  content: `内容 ${id}`,
  reviewStatus,
  effortDays: null,
  sections: [],
});

function renderView(items: ReturnType<typeof item>[]) {
  return render(
    <ChangeRequestView
      request={{
        id: "request-a",
        title: "依頼",
        body: "本文",
        status: "reviewing",
        effortVisible: false,
        histories: [],
        items,
      }}
      onOutput={vi.fn()}
      onItemEdit={vi.fn(async () => undefined)}
      onItemConfirm={vi.fn(async () => undefined)}
      onItemEffort={vi.fn(async () => undefined)}
    />,
  );
}

afterEach(() => cleanup());

const buttonNamed = (name: string) =>
  screen.getByRole("button", { name }) as HTMLButtonElement;

describe("ChangeRequestView disabled actions", () => {
  it("disables output and explains why while an item is unconfirmed", () => {
    renderView([item("item-a", "confirmed"), item("item-b", "unreviewed")]);

    expect(buttonNamed("出力").disabled).toBe(true);
    expect(screen.getByText("全項目を確定すると出力できます").tagName).toBe(
      "P",
    );
    const confirmButtons = screen.getAllByRole("button", { name: "確定" });
    expect(confirmButtons[0].disabled).toBe(true);
    expect(confirmButtons[1].disabled).toBe(false);
  });

  it("enables output without the reason once every item is confirmed", () => {
    renderView([item("item-a", "confirmed"), item("item-b", "confirmed")]);

    expect(buttonNamed("出力").disabled).toBe(false);
    expect(screen.queryByText("全項目を確定すると出力できます")).toBeNull();
  });
});
