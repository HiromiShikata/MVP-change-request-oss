import { JSDOM } from "jsdom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
const { cleanup, fireEvent, render, screen, waitFor } = await import(
  "@testing-library/react"
);

import { ChangeRequestView } from "./ChangeRequestView";

const request = {
  id: "request-a",
  title: "依頼",
  body: "本文",
  status: "reviewing",
  effortVisible: true,
  items: [
    {
      id: "item-a",
      category: "requirement" as const,
      content: "現在の内容",
      reviewStatus: "unreviewed" as const,
      effortDays: null,
      sections: [],
    },
  ],
  histories: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  apiRequest.mockResolvedValue(null);
});

afterEach(() => cleanup());

describe("ChangeRequestView item action contract", () => {
  it("renders a shortened citation for a draft item's document section", () => {
    const marker = "HIDDEN_CITATION_MARKER";
    const draftRequest = {
      ...request,
      items: [
        {
          ...request.items[0],
          sections: [
            {
              id: "section-a",
              documentId: "document-a",
              documentTitle: "仕様書",
              location: "第1章",
              body: `${"a".repeat(200)}${marker}`,
              sourceUrl: null,
            },
          ],
        },
      ],
    };

    render(
      <ChangeRequestView
        request={draftRequest}
        onItemEdit={vi.fn(async () => undefined)}
        onItemConfirm={vi.fn(async () => undefined)}
        onItemEffort={vi.fn(async () => undefined)}
      />,
    );

    const link = screen.getByRole("link", { name: /仕様書.*第1章/ });
    expect(link.getAttribute("href")).toBe(
      "/documents/document-a#section-section-a",
    );
    expect(screen.queryByText(marker)).toBeNull();
  });

  it("delegates edit to the page and closes the editor after success", async () => {
    const onItemEdit = vi.fn(async () => undefined);

    render(
      <ChangeRequestView
        request={request}
        onItemEdit={onItemEdit}
        onItemConfirm={vi.fn(async () => undefined)}
        onItemEffort={vi.fn(async () => undefined)}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "編集" }));
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "変更後の内容" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => {
      expect(onItemEdit).toHaveBeenCalledWith("item-a", "変更後の内容");
      expect(screen.queryByRole("textbox")).toBeNull();
      expect(screen.getByRole("status").textContent).toContain("保存しました");
    });
    expect(apiRequest).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull());
    expect(screen.getByRole("status").textContent).toContain("保存しました");
  });

  it("renders read-only item content as safe inline Markdown", () => {
    const content = "`claude` プロセスは `-p` を使う";
    const dangerousContent =
      '<script>alert(1)</script> and <img src=x onerror="alert(1)">';

    const { container } = render(
      <ChangeRequestView
        request={{
          ...request,
          items: [
            { ...request.items[0], content },
            { ...request.items[0], id: "item-b", content: dangerousContent },
          ],
        }}
        onItemEdit={vi.fn(async () => undefined)}
        onItemConfirm={vi.fn(async () => undefined)}
        onItemEffort={vi.fn(async () => undefined)}
      />,
    );

    expect(container.querySelectorAll("code")).toHaveLength(2);
    expect(container.querySelector("code")?.textContent).toBe("claude");
    expect(container.textContent).not.toContain("`claude`");
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect(container.innerHTML).toContain("&lt;script&gt;");
  });

  it("keeps raw item content in the editor", () => {
    const content = "`claude` プロセスは `-p` を使う";

    render(
      <ChangeRequestView
        request={{ ...request, items: [{ ...request.items[0], content }] }}
        onItemEdit={vi.fn(async () => undefined)}
        onItemConfirm={vi.fn(async () => undefined)}
        onItemEffort={vi.fn(async () => undefined)}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "編集" }));
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe(
      content,
    );
  });

  it("delegates confirmation and effort changes without making API calls", async () => {
    const onItemConfirm = vi.fn(async () => undefined);
    const onItemEffort = vi.fn(async () => undefined);

    render(
      <ChangeRequestView
        request={request}
        onItemEdit={vi.fn(async () => undefined)}
        onItemConfirm={onItemConfirm}
        onItemEffort={onItemEffort}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "確定" }));
    fireEvent.change(screen.getByRole("spinbutton"), {
      target: { value: "2.5" },
    });

    await waitFor(() => {
      expect(onItemConfirm).toHaveBeenCalledWith("item-a");
      expect(onItemEffort).toHaveBeenCalledWith("item-a", 2.5);
    });
    expect(apiRequest).not.toHaveBeenCalled();
  });

  it("shows a rejected action message in the form alert", async () => {
    const onItemEdit = vi.fn(async () => {
      throw new Error("保存に失敗しました");
    });

    render(
      <ChangeRequestView
        request={request}
        onItemEdit={onItemEdit}
        onItemConfirm={vi.fn(async () => undefined)}
        onItemEffort={vi.fn(async () => undefined)}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "編集" }));
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    expect((await screen.findByRole("alert")).textContent).toContain(
      "保存に失敗しました",
    );
  });
});
