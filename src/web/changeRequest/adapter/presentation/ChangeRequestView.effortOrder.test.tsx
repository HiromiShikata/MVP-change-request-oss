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
const { act, cleanup, fireEvent, render, screen, waitFor } = await import(
  "@testing-library/react"
);

import { ChangeRequestView } from "./ChangeRequestView";

type PendingSave = { value: number | null; complete: () => void };

function EffortOrderPage({ saves }: { saves: PendingSave[] }) {
  return (
    <ChangeRequestView
      request={{
        id: "request-a",
        title: "依頼",
        body: "本文",
        status: "reviewing",
        effortVisible: true,
        histories: [],
        items: [
          {
            id: "item-a",
            category: "estimate",
            content: "見積の内容",
            reviewStatus: "unreviewed",
            effortDays: null,
            sections: [],
          },
        ],
      }}
      onItemEdit={vi.fn(async () => undefined)}
      onItemConfirm={vi.fn(async () => undefined)}
      onItemEffort={(_itemId, value) =>
        new Promise<void>((resolve) => {
          saves.push({ value, complete: resolve });
        })
      }
    />
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ChangeRequestView effort save order", () => {
  it("sends one save at a time and sends the latest typed value last", async () => {
    const saves: PendingSave[] = [];
    render(<EffortOrderPage saves={saves} />);
    const input = screen.getByRole("spinbutton") as HTMLInputElement;

    fireEvent.change(input, { target: { value: "1" } });
    fireEvent.change(input, { target: { value: "12" } });
    fireEvent.change(input, { target: { value: "12.5" } });
    await waitFor(() => expect(saves.length).toBe(1));
    expect(saves[0]?.value).toBe(1);

    await act(async () => saves[0]?.complete());
    await waitFor(() => expect(saves.length).toBe(2));
    expect(saves[1]?.value).toBe(12);

    await act(async () => saves[1]?.complete());
    await waitFor(() => expect(saves.length).toBe(3));
    expect(saves[2]?.value).toBe(12.5);

    await act(async () => saves[2]?.complete());
    expect(input.value).toBe("12.5");
  });
});
