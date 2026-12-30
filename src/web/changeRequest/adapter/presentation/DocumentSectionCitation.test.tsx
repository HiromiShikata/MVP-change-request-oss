import { JSDOM } from "jsdom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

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
const { DocumentSectionCitation } = await import("./DocumentSectionCitation");

beforeEach(() => {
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
});

const section = {
  id: "section-a",
  documentId: "document-a",
  documentTitle: "仕様書",
  location: "第1章",
  body: "本文",
  quote: "",
  sourceUrl: null,
};

afterEach(() => {
  cleanup();
});

describe("DocumentSectionCitation", () => {
  it("links to the document section and shows its title and location", () => {
    render(<DocumentSectionCitation section={section} />);

    const link = screen.getByRole("link", { name: /仕様書.*第1章/ });
    expect(link.getAttribute("href")).toBe(
      "/documents/document-a#section-section-a",
    );
  });

  it("shows a boundary-safe excerpt until expansion", () => {
    const marker = "boundaryWord";
    const longBody = `${"word ".repeat(39)}${marker} tail`;

    render(
      <DocumentSectionCitation section={{ ...section, body: longBody }} />,
    );

    expect(screen.getByText("word ".repeat(39).trim())).toBeTruthy();
    expect(screen.queryByText(marker)).toBeNull();
    const button = screen.getByRole("button");
    expect(button.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(button);

    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText(new RegExp(marker))).toBeTruthy();
  });

  it("shows a plain location without Markdown link syntax", () => {
    render(
      <DocumentSectionCitation
        section={{
          ...section,
          location:
            "[2.308.0](https://github.com/o/r/compare/v2.307.1...v2.308.0) (2026-12-27) / / Features",
        }}
      />,
    );

    expect(document.body.textContent).toContain(
      "2.308.0 (2026-12-27) / Features",
    );
    expect(document.body.textContent).not.toContain("](");
    expect(document.body.textContent).not.toContain(
      "https://github.com/o/r/compare",
    );
  });

  it("preserves line breaks in the body excerpt", () => {
    const body = "line one\nline two";
    const { container } = render(
      <DocumentSectionCitation section={{ ...section, body }} />,
    );

    const bodyContent = container.textContent ?? "";
    expect(
      bodyContent.includes("line one\nline two") ||
        container.querySelector("br") !== null,
    ).toBe(true);
  });

  it("renders the body excerpt as formatted Markdown", () => {
    render(
      <DocumentSectionCitation
        section={{
          ...section,
          body: "# Heading\n\n[![Test](https://img.example.test/b.svg)](https://ci.example.test/run)\n\n**bold**",
        }}
      />,
    );

    expect(screen.getByRole("heading", { name: "Heading" })).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Test" }).getAttribute("href"),
    ).toBe("https://ci.example.test/run");
    expect(screen.getByText("bold").tagName).toBe("STRONG");
    expect(document.body.textContent).not.toContain("[![Test]");
    expect(document.body.textContent).not.toContain("**bold**");
  });

  it.each([
    { body: "a".repeat(200), buttonCount: 0 },
    { body: "a".repeat(201), buttonCount: 1 },
  ])(
    "renders $buttonCount expansion button(s) for body length $body.length",
    ({ body, buttonCount }) => {
      render(<DocumentSectionCitation section={{ ...section, body }} />);

      expect(screen.queryAllByRole("button")).toHaveLength(buttonCount);
    },
  );
  it("shows the quoted Markdown instead of the unrelated opening and expands the full body", () => {
    const body =
      "Unrelated opening sentence.\n\nThe **supported statement** appears here.";
    render(
      <DocumentSectionCitation
        section={{
          ...section,
          body,
          quote: "The **supported statement** appears here.",
        }}
      />,
    );
    expect(screen.getByText("supported statement").tagName).toBe("STRONG");
    expect(screen.queryByText(/Unrelated opening sentence/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "全文を表示" }));
    expect(screen.getByText(/Unrelated opening sentence/)).toBeTruthy();
  });

  it("uses the existing excerpt when the quote is empty", () => {
    const body = `${"opening ".repeat(30)}ending marker`;
    render(
      <DocumentSectionCitation section={{ ...section, body, quote: "" }} />,
    );
    expect(screen.getByText(/opening/)).toBeTruthy();
    expect(screen.queryByText(/ending marker/)).toBeNull();
  });
});
