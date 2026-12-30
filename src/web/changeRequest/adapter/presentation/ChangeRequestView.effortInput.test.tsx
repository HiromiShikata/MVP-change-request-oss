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

  it("renders exactly one effort input or value according to visibility and status", () => {
    const cases = [
      {
        name: "hidden",
        effortVisible: false,
        reviewStatus: "unreviewed" as const,
        effortDays: null,
        inputCount: 0,
        valueCount: 0,
      },
      {
        name: "editable and empty",
        effortVisible: true,
        reviewStatus: "unreviewed" as const,
        effortDays: null,
        inputCount: 1,
        valueCount: 0,
      },
      {
        name: "editable with a value",
        effortVisible: true,
        reviewStatus: "unreviewed" as const,
        effortDays: 3,
        inputCount: 1,
        valueCount: 0,
      },
      {
        name: "confirmed and empty",
        effortVisible: true,
        reviewStatus: "confirmed" as const,
        effortDays: null,
        inputCount: 0,
        valueCount: 1,
      },
      {
        name: "confirmed with a value",
        effortVisible: true,
        reviewStatus: "confirmed" as const,
        effortDays: 3,
        inputCount: 0,
        valueCount: 1,
      },
    ];

    for (const testCase of cases) {
      const { container } = render(
        <ChangeRequestView
          request={{
            id: `request-${testCase.name}`,
            title: "Request",
            body: "Body",
            status: "reviewing",
            effortVisible: testCase.effortVisible,
            histories: [],
            items: [
              {
                id: "item-a",
                category: "estimate",
                content: "Estimate content",
                reviewStatus: testCase.reviewStatus,
                effortDays: testCase.effortDays,
                sections: [],
              },
            ],
          }}
          onItemEdit={vi.fn(async () => undefined)}
          onItemConfirm={vi.fn(async () => undefined)}
          onItemEffort={vi.fn(async () => undefined)}
        />,
      );

      expect(container.querySelectorAll('input[type="number"]')).toHaveLength(
        testCase.inputCount,
      );
      expect(
        Array.from(container.querySelectorAll("span")).filter(
          (element) =>
            element.textContent ===
            (testCase.effortDays === null ? "未入力" : "3日"),
        ),
      ).toHaveLength(testCase.valueCount);
      if (testCase.inputCount === 1) {
        expect(
          container
            .querySelector('input[type="number"]')
            ?.getAttribute("placeholder"),
        ).toBe("未入力");
      }
      cleanup();
    }
  });
});
