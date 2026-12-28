import { JSDOM } from "jsdom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const resourceData = vi.hoisted(() => ({
  current: new Map<string, unknown>(),
}));

const apiRequest = vi.hoisted(() => vi.fn(async () => null));

vi.mock("./shared/adapter/repository/useResource", () => ({
  useResource: (path: string) => ({
    data: resourceData.current.get(path) ?? null,
    error: null,
    reload: async () => undefined,
  }),
}));
vi.mock("./shared/adapter/repository/apiClient", () => ({ apiRequest }));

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
const { cleanup, fireEvent, render, screen } = await import(
  "@testing-library/react"
);

import { App as DocumentApp } from "./document/index";

const actor = {
  id: "actor",
  name: "担当者",
  email: "actor@example.test",
  tenantId: "tenant",
  tenantName: "テナント",
  isSuperAdmin: false,
  isOwner: true,
  permissions: ["document_management"],
} as const;

beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState(null, "", "/documents/new");
  resourceData.current = new Map([
    ["/api/documents", { items: [] }],
    ["/api/customer-systems", { items: [] }],
  ]);
});

afterEach(() => cleanup());

describe("document screen defects", () => {
  it("sends the new document to the API when 保存 is pressed", () => {
    render(<DocumentApp actor={actor} />);

    fireEvent.change(screen.getByLabelText("タイトル"), {
      target: { value: "仕様書" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    expect(apiRequest).toHaveBeenCalledWith(
      "POST",
      "/api/documents",
      expect.any(FormData),
    );
  });

  it("shows the body returned by the document detail API", async () => {
    window.history.replaceState(null, "", "/documents/document-a");
    resourceData.current = new Map([
      [
        "/api/documents",
        {
          items: [
            {
              id: "document-a",
              title: "仕様書",
              kind: "specification",
              sourceUrl: null,
              ingestStatus: "succeeded",
              ingestError: null,
              fileName: "spec.md",
              createdAt: "2026-12-27T00:00:00Z",
              sectionCount: 1,
              customerSystemIds: [],
            },
          ],
        },
      ],
      ["/api/customer-systems", { items: [] }],
      [
        "/api/documents/document-a",
        {
          id: "document-a",
          title: "仕様書",
          kind: "specification",
          sourceUrl: null,
          ingestStatus: "succeeded",
          ingestError: null,
          fileName: "spec.md",
          createdAt: "2026-12-27T00:00:00Z",
          sectionCount: 1,
          customerSystemIds: [],
          sections: [{ id: "section-a", location: "第1章", body: "API本文" }],
        },
      ],
    ]);

    render(<DocumentApp actor={actor} />);

    expect(await screen.findByText("API本文")).toBeTruthy();
  });

  it("keeps long document detail content within the screen width", async () => {
    const title = "非常に長い資料タイトル".repeat(20);
    const longSectionBody = `https://example.test/${"a".repeat(800)}`;
    const systemLabel = "非常に長い顧客名 / 非常に長いシステム名";
    window.history.replaceState(null, "", "/documents/document-a");
    resourceData.current = new Map([
      [
        "/api/documents",
        {
          items: [
            {
              id: "document-a",
              title,
              kind: "specification",
              sourceUrl: null,
              ingestStatus: "succeeded",
              ingestError: null,
              fileName: "spec.md",
              createdAt: "2026-12-27T00:00:00Z",
              sectionCount: 1,
              customerSystemIds: ["system-a"],
            },
          ],
        },
      ],
      [
        "/api/customer-systems",
        {
          items: [
            {
              id: "system-a",
              customerName: "非常に長い顧客名",
              name: "非常に長いシステム名",
              product: null,
              version: null,
            },
          ],
        },
      ],
      [
        "/api/documents/document-a",
        {
          id: "document-a",
          title,
          kind: "specification",
          sourceUrl: null,
          ingestStatus: "succeeded",
          ingestError: null,
          fileName: "spec.md",
          createdAt: "2026-12-27T00:00:00Z",
          sectionCount: 1,
          customerSystemIds: ["system-a"],
          sections: [
            { id: "section-a", location: "第1章", body: longSectionBody },
          ],
        },
      ],
    ]);

    render(<DocumentApp actor={actor} />);

    const heading = await screen.findByRole("heading", { name: title });
    const detail = heading.closest("section");
    const systemGrid =
      screen.getByText(systemLabel).parentElement?.parentElement;
    const classNames = (element: Element | null) =>
      element?.className.split(" ") ?? [];
    const allowsShrink = (element: Element | null) => {
      const classes = classNames(element);
      return classes.includes("min-w-0") || classes.includes("grid-cols-1");
    };

    expect(
      ["break-words", "break-all"].some((className) =>
        classNames(heading).includes(className),
      ),
    ).toBe(true);
    expect(allowsShrink(detail)).toBe(true);
    expect(allowsShrink(systemGrid ?? null)).toBe(true);
    expect(classNames(screen.getByText(systemLabel))).toContain("min-w-0");

    const bodyHeading = screen.getByRole("heading", { name: "本文" });
    const bodySectionList = bodyHeading.parentElement;
    const sectionArticle = screen.getByRole("article");
    const bodyParagraph = sectionArticle.querySelector("p");

    expect(classNames(bodySectionList)).toContain("grid-cols-1");
    expect(classNames(sectionArticle)).toContain("min-w-0");
    expect(classNames(bodyParagraph)).toContain("wrap-anywhere");
  });

  it("keeps the file input text vertically aligned at desktop width", () => {
    render(<DocumentApp actor={actor} />);

    const fileInput = screen.getByLabelText("ファイル");
    expect(fileInput.className.split(" ")).toContain("leading-10");
  });
});
