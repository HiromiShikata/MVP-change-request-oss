import { JSDOM } from "jsdom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const resourceData = vi.hoisted(() => ({
  current: new Map<string, unknown>(),
}));
const apiRequest = vi.hoisted(() => vi.fn(async () => null));

vi.mock("../shared/adapter/repository/useResource", () => ({
  useResource: (path: string) => ({
    data: resourceData.current.get(path) ?? null,
    error: null,
    reload: async () => undefined,
  }),
}));
vi.mock("../shared/adapter/repository/apiClient", () => ({ apiRequest }));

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
const { cleanup, render, screen } = await import("@testing-library/react");

import { App as DocumentApp } from "./index";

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
        sections: [
          {
            id: "sec-1",
            location: "## Usage",
            body: "[![Test](https://img.example.test/b.svg)](https://ci.example.test/run)\n\n```\nnpm test\n```",
          },
        ],
      },
    ],
  ]);
});

afterEach(() => cleanup());

describe("document detail page", () => {
  it("renders section anchors and safe markdown content", async () => {
    render(<DocumentApp actor={actor} />);

    const sectionContainer = document.getElementById("section-sec-1");
    expect(sectionContainer).toBeTruthy();

    const link = screen.getByRole("link", { name: "Test" });
    const code = screen.getByText("npm test");

    expect(link.getAttribute("href")).toBe("https://ci.example.test/run");
    expect(code.closest("pre")?.querySelector("code")?.textContent).toBe(
      "npm test",
    );
    expect(document.body.textContent).not.toContain("```");
    expect(document.body.textContent).not.toContain("](");
  });

  it("shows a plain location in the section heading", () => {
    const documentData = resourceData.current.get(
      "/api/documents/document-a",
    ) as { sections: { id: string; location: string; body: string }[] };
    documentData.sections = [
      {
        id: "sec-1",
        location:
          "[2.308.0](https://github.com/o/r/compare/v2.307.1...v2.308.0) (2026-12-27) / / Features",
        body: "text",
      },
    ];

    render(<DocumentApp actor={actor} />);

    expect(
      screen.getByRole("heading", {
        name: "2.308.0 (2026-12-27) / Features",
      }),
    ).toBeTruthy();
    expect(document.body.textContent).not.toContain("](");
  });

  it("scrolls to the section named by the location hash", async () => {
    window.history.replaceState(
      null,
      "",
      "/documents/document-a#section-sec-1",
    );
    const documentData = resourceData.current.get(
      "/api/documents/document-a",
    ) as {
      sections?: { id: string; location: string; body: string }[];
    };
    documentData.sections = [
      { id: "sec-1", location: "## Usage", body: "text" },
    ];

    const scrollIntoView = vi.fn();
    const elementPrototype = dom.window.Element.prototype;
    const previous = Object.getOwnPropertyDescriptor(
      elementPrototype,
      "scrollIntoView",
    );
    Object.defineProperty(elementPrototype, "scrollIntoView", {
      configurable: true,
      value: scrollIntoView,
    });

    try {
      render(<DocumentApp actor={actor} />);

      await screen.findByText("## Usage");
      const section = document.getElementById("section-sec-1");

      expect(scrollIntoView).toHaveBeenCalledTimes(1);
      expect(scrollIntoView.mock.contexts[0]).toBe(section);
    } finally {
      if (previous) {
        Object.defineProperty(elementPrototype, "scrollIntoView", previous);
      } else {
        delete (
          elementPrototype as Element & {
            scrollIntoView?: () => void;
          }
        ).scrollIntoView;
      }
    }
  });

  it("scrolls when the detail resolves before the document list", async () => {
    window.history.replaceState(
      null,
      "",
      "/documents/document-a#section-sec-1",
    );
    const documents = resourceData.current.get("/api/documents");
    resourceData.current.delete("/api/documents");

    const scrollIntoView = vi.fn();
    const elementPrototype = dom.window.Element.prototype;
    const previous = Object.getOwnPropertyDescriptor(
      elementPrototype,
      "scrollIntoView",
    );
    Object.defineProperty(elementPrototype, "scrollIntoView", {
      configurable: true,
      value: scrollIntoView,
    });

    try {
      const view = render(<DocumentApp actor={actor} />);

      resourceData.current.set("/api/documents", documents);
      view.rerender(<DocumentApp actor={actor} />);
      await screen.findByText("## Usage");

      const section = document.getElementById("section-sec-1");
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
      expect(scrollIntoView.mock.contexts[0]).toBe(section);
    } finally {
      if (previous) {
        Object.defineProperty(elementPrototype, "scrollIntoView", previous);
      } else {
        delete (
          elementPrototype as Element & {
            scrollIntoView?: () => void;
          }
        ).scrollIntoView;
      }
    }
  });

  it("expands the body when the cited section arrives after the list", async () => {
    window.history.replaceState(
      null,
      "",
      "/documents/document-a#section-sec-1",
    );
    const detail = resourceData.current.get("/api/documents/document-a");
    resourceData.current.delete("/api/documents/document-a");

    const view = render(<DocumentApp actor={actor} />);

    resourceData.current.set("/api/documents/document-a", detail);
    view.rerender(<DocumentApp actor={actor} />);
    await screen.findByText("## Usage");

    expect(screen.queryByText("全文を表示")).toBeNull();
  });

  it("scrolls when the document list resolves before the detail", async () => {
    window.history.replaceState(
      null,
      "",
      "/documents/document-a#section-sec-1",
    );
    const detail = resourceData.current.get("/api/documents/document-a");
    resourceData.current.delete("/api/documents/document-a");

    const scrollIntoView = vi.fn();
    const elementPrototype = dom.window.Element.prototype;
    const previous = Object.getOwnPropertyDescriptor(
      elementPrototype,
      "scrollIntoView",
    );
    Object.defineProperty(elementPrototype, "scrollIntoView", {
      configurable: true,
      value: scrollIntoView,
    });

    try {
      const view = render(<DocumentApp actor={actor} />);

      resourceData.current.set("/api/documents/document-a", detail);
      view.rerender(<DocumentApp actor={actor} />);
      await screen.findByText("## Usage");

      const section = document.getElementById("section-sec-1");
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
      expect(scrollIntoView.mock.contexts[0]).toBe(section);
    } finally {
      if (previous) {
        Object.defineProperty(elementPrototype, "scrollIntoView", previous);
      } else {
        delete (
          elementPrototype as Element & {
            scrollIntoView?: () => void;
          }
        ).scrollIntoView;
      }
    }
  });
});
