import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it, vi } from "vitest";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/",
});
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  HTMLInputElement: dom.window.HTMLInputElement,
  HTMLTextAreaElement: dom.window.HTMLTextAreaElement,
  HTMLSelectElement: dom.window.HTMLSelectElement,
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

import { ChangeRequestView } from "./ChangeRequestView";

const aiItem = {
  id: "item-ai",
  category: "requirement" as const,
  content: "AI requirement",
  reviewStatus: "unreviewed" as const,
  effortDays: null,
  origin: "ai" as const,
  sections: [],
};
const manualItem = {
  id: "item-manual",
  category: "test_viewpoint" as const,
  content: "Manual check",
  reviewStatus: "unreviewed" as const,
  effortDays: null,
  origin: "manual" as const,
  sections: [],
};

function view(
  overrides: Partial<Parameters<typeof ChangeRequestView>[0]> = {},
) {
  return (
    <ChangeRequestView
      request={{
        id: "request-a",
        title: "依頼",
        body: "本文",
        status: "draft_failed",
        effortVisible: false,
        histories: [],
        items: [aiItem, manualItem],
      }}
      onItemEdit={vi.fn(async () => undefined)}
      onItemConfirm={vi.fn(async () => undefined)}
      onItemEffort={vi.fn(async () => undefined)}
      {...overrides}
    />
  );
}

afterEach(() => {
  cleanup();
});

describe("ChangeRequestView manual items", () => {
  it("labels each item by its origin", () => {
    render(view());

    expect(screen.getByText("AI で作成")).toBeTruthy();
    expect(screen.getByText("手入力")).toBeTruthy();
  });

  it("explains a failed draft and the two ways forward", () => {
    render(view());

    expect(
      screen.getByText(
        "下書きの作成に失敗しました。「再実行」で下書きを作り直すか、「項目を手で追加」で項目を手で入力できます。",
      ),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "再実行" })).toBeTruthy();
  });

  it("adds an item with the chosen category and typed content", async () => {
    const onItemAdd = vi.fn(async () => undefined);
    render(view({ onItemAdd }));

    fireEvent.click(screen.getByRole("button", { name: "項目を手で追加" }));
    fireEvent.change(screen.getByLabelText("項目の種類"), {
      target: { value: "affected_scope" },
    });
    fireEvent.change(screen.getByLabelText("項目の本文"), {
      target: { value: "Affected report" },
    });
    fireEvent.click(screen.getByRole("button", { name: "追加" }));

    await waitFor(() =>
      expect(onItemAdd).toHaveBeenCalledWith(
        "affected_scope",
        "Affected report",
      ),
    );
  });

  it("shows no add control to a viewer who cannot add items", () => {
    render(view());

    expect(screen.queryByRole("button", { name: "項目を手で追加" })).toBeNull();
    expect(screen.queryByLabelText("項目の種類")).toBeNull();
  });

  it("names a history entry for a manually added item", () => {
    render(
      view({
        request: {
          id: "request-a",
          title: "依頼",
          body: "本文",
          status: "reviewing",
          effortVisible: false,
          items: [manualItem],
          histories: [
            {
              action: "item_added",
              userName: "Owner A",
              occurredAt: "2027-01-01T10:00:00.000Z",
            },
          ],
        },
      }),
    );

    expect(screen.getByText(/項目を手で追加/)).toBeTruthy();
  });
});
