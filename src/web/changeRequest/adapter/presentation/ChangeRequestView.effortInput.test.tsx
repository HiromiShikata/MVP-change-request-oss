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
  HTMLInputElement: dom.window.HTMLInputElement,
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
const { useState } = await import("react");

import { ChangeRequestView } from "./ChangeRequestView";

type PendingSave = { value: number | null; complete: () => void };

// The page reloads the server state after every save, so the effort value the
// parent passes back arrives later than the keystrokes that caused it.
function EffortPage({ saves }: { saves: PendingSave[] }) {
  const [effortDays, setEffortDays] = useState<number | null>(null);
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
            effortDays,
            sections: [],
          },
        ],
      }}
      onItemEdit={vi.fn(async () => undefined)}
      onItemConfirm={vi.fn(async () => undefined)}
      onItemEffort={(_itemId, value) =>
        new Promise<void>((resolve) => {
          saves.push({
            value,
            complete: () => {
              setEffortDays(value);
              resolve();
            },
          });
        })
      }
    />
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ChangeRequestView effort input", () => {
  it("keeps the typed effort when earlier saves answer after later keystrokes", async () => {
    const saves: PendingSave[] = [];
    render(<EffortPage saves={saves} />);
    const input = screen.getByRole("spinbutton") as HTMLInputElement;

    fireEvent.change(input, { target: { value: "1" } });
    fireEvent.change(input, { target: { value: "12" } });
    await waitFor(() => expect(saves.length).toBe(1));
    await act(async () => saves[0]?.complete());
    await waitFor(() => expect(saves.length).toBe(2));
    expect(input.value).toBe("12");

    fireEvent.change(input, { target: { value: "12.5" } });
    await act(async () => saves[1]?.complete());
    await waitFor(() => expect(saves.length).toBe(3));
    expect(input.value).toBe("12.5");

    await act(async () => saves[2]?.complete());
    expect(input.value).toBe("12.5");
    expect(saves.map((save) => save.value)).toEqual([1, 12, 12.5]);
  });
});
