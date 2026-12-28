import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MarkdownText } from "./MarkdownText";

describe("MarkdownText", () => {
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
