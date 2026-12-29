import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MarkdownText } from "./MarkdownText";

describe("MarkdownText", () => {
  it("renders linked image badges as text links", () => {
    const html = renderToStaticMarkup(
      <MarkdownText source="[![Test](https://img.example.test/badge.svg)](https://ci.example.test/run)" />,
    );

    expect(html).toContain('href="https://ci.example.test/run"');
    expect(html).toContain(">Test</a>");
    expect(html).not.toContain("<img");
  });

  it("renders standalone images as alt text without an image link", () => {
    const html = renderToStaticMarkup(
      <MarkdownText source="![Alt text](https://img.example.test/x.png)" />,
    );

    expect(html).toContain("Alt text");
    expect(html).not.toContain("<img");
    expect(html).not.toContain('href="https://img.example.test/x.png"');
  });

  it("renders fenced code as preformatted code", () => {
    const html = renderToStaticMarkup(
      <MarkdownText source={"```\nconst a = 1;\n```"} />,
    );

    expect(html).toContain("<pre");
    expect(html).toContain("<code");
    expect(html).toContain("const a = 1;");
    expect(html).not.toContain("```");
  });

  it("renders indented fenced code inside list items as preformatted code", () => {
    const html = renderToStaticMarkup(
      <MarkdownText source={"- Config:\n\n   ```json\n   [1, 2]\n   ```"} />,
    );

    expect(html).toContain("<pre");
    expect(html).toContain("<code");
    expect(html).toContain("[1, 2]");
    expect(html).not.toContain("```");
  });

  it("renders markdown headings as heading elements", () => {
    const html = renderToStaticMarkup(<MarkdownText source="## Usage" />);

    expect(html).toMatch(/<h[1-6][^>]*>Usage<\/h[1-6]>/);
    expect(html).not.toContain("## ");
  });

  it.each([
    "[![x](javascript:alert(1))](javascript:alert(2))",
    "![x](javascript:alert(1))",
  ])("refuses unsafe image scheme: %s", (source) => {
    const html = renderToStaticMarkup(<MarkdownText source={source} />);

    expect(html).not.toContain('href="javascript:');
    expect(html).not.toContain("<img");
  });

  it("renders headings, list items, bold, code and escapes raw HTML", () => {
    const html = renderToStaticMarkup(
      <MarkdownText
        source={"## Title\n\n- **bold** and `code`\n- <script>x</script>"}
      />,
    );
    expect(html).toContain("<h3");
    expect(html).toContain("Title</h3>");
    expect(html).toContain("<li>");
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain("<code>code</code>");
    expect(html).toContain("&lt;script&gt;x&lt;/script&gt;");
    expect(html).not.toContain("<script>");
  });

  it("links bare and bracketed http URLs and refuses other schemes", () => {
    const html = renderToStaticMarkup(
      <MarkdownText
        source={
          "See https://example.test/a and [doc](https://example.test/b) and [bad](javascript:alert(1))"
        }
      />,
    );
    expect(html).toContain('href="https://example.test/a"');
    expect(html).toContain('href="https://example.test/b"');
    expect(html).not.toContain('href="javascript:');
  });
});
