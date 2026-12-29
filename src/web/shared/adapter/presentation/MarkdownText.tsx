import type { ReactNode } from "react";

const inlinePattern =
  /(\[!\[([^\]\n]*)\]\((https:\/\/[^\s)]+)\)\]\((https:\/\/[^\s)]+)\))|(!\[([^\]\n]*)\]\((https:\/\/[^\s)]+)\))|(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\[[^\]\n]+\]\(https?:\/\/[^\s)]+\))|(https?:\/\/[^\s<>()、。]+)/g;

function renderInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let cursor = 0;
  for (const match of text.matchAll(inlinePattern)) {
    const start = match.index ?? 0;
    if (start > cursor) nodes.push(text.slice(cursor, start));
    const token = match[0];
    const key = `${start}-${token}`;
    if (token.startsWith("[![")) {
      const badge = token.match(
        /^\[!\[([^\]]*)\]\((https:\/\/[^\s)]+)\)\]\((https:\/\/[^\s)]+)\)$/,
      );
      if (badge) {
        nodes.push(
          <a key={key} className="break-all underline" href={badge[3]}>
            {badge[1]}
          </a>,
        );
      }
    } else if (token.startsWith("![")) {
      const image = token.match(/^!\[([^\]]*)\]\((https:\/\/[^\s)]+)\)$/);
      if (image) {
        nodes.push(
          <span key={key} className="break-all">
            {image[1]}
          </span>,
        );
      }
    } else if (token.startsWith("`")) {
      nodes.push(<code key={key}>{token.slice(1, -1)}</code>);
    } else if (token.startsWith("**")) {
      nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("[")) {
      const separator = token.indexOf("](");
      nodes.push(
        <a
          key={key}
          className="break-all underline"
          href={token.slice(separator + 2, -1)}
        >
          {token.slice(1, separator)}
        </a>,
      );
    } else {
      nodes.push(
        <a key={key} className="break-all underline" href={token}>
          {token}
        </a>,
      );
    }
    cursor = start + token.length;
  }
  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes;
}

type Block = { id: string } & (
  | { kind: "heading"; text: string }
  | { kind: "list"; items: { id: string; text: string }[] }
  | { kind: "code"; text: string }
  | { kind: "paragraph"; lines: string[] }
);

function parseBlocks(source: string): Block[] {
  const blocks: Block[] = [];
  const lines = source.split("\n");
  let index = 0;
  while (index < lines.length) {
    const line = lines[index] ?? "";
    const id = `line-${index}`;
    const fenceMatch = line.match(/^(\s*)```/);
    if (line.trim() === "") {
      index += 1;
    } else if (fenceMatch) {
      const code: string[] = [];
      const indentationLength = fenceMatch[1]?.length ?? 0;
      const indentationPattern = new RegExp(`^ {0,${indentationLength}}`);
      index += 1;
      while (index < lines.length && !/^\s*```/.test(lines[index] ?? "")) {
        code.push((lines[index] ?? "").replace(indentationPattern, ""));
        index += 1;
      }
      index += 1;
      blocks.push({ id, kind: "code", text: code.join("\n") });
    } else if (/^#{1,6} /.test(line)) {
      blocks.push({ id, kind: "heading", text: line.replace(/^#{1,6} /, "") });
      index += 1;
    } else if (/^\s*([-*]|\d+\.) /.test(line)) {
      const items: { id: string; text: string }[] = [];
      while (
        index < lines.length &&
        /^\s*([-*]|\d+\.) /.test(lines[index] ?? "")
      ) {
        items.push({
          id: `line-${index}`,
          text: (lines[index] ?? "").replace(/^\s*([-*]|\d+\.) /, ""),
        });
        index += 1;
      }
      blocks.push({ id, kind: "list", items });
    } else {
      const paragraph: string[] = [];
      while (
        index < lines.length &&
        (lines[index] ?? "").trim() !== "" &&
        !/^(#{1,6} |\s*```|\s*([-*]|\d+\.) )/.test(lines[index] ?? "")
      ) {
        paragraph.push(lines[index] ?? "");
        index += 1;
      }
      blocks.push({ id, kind: "paragraph", lines: paragraph });
    }
  }
  return blocks;
}

export function MarkdownText({ source }: { source: string }) {
  return (
    <div className="grid min-w-0 max-w-full gap-2 break-words wrap-anywhere [&>*]:min-w-0">
      {parseBlocks(source).map((block) => {
        const key = block.id;
        if (block.kind === "heading") {
          return (
            <h3 key={key} className="font-semibold">
              {renderInline(block.text)}
            </h3>
          );
        }
        if (block.kind === "list") {
          return (
            <ul
              key={key}
              className="grid min-w-0 max-w-full list-disc gap-1 pl-5 [&>li]:min-w-0 [&>li]:wrap-anywhere"
            >
              {block.items.map((item) => (
                <li key={item.id}>{renderInline(item.text)}</li>
              ))}
            </ul>
          );
        }
        if (block.kind === "code") {
          return (
            <pre
              key={key}
              className="min-w-0 max-w-full overflow-x-auto rounded-md bg-muted p-3 text-sm"
            >
              <code className="whitespace-pre">{block.text}</code>
            </pre>
          );
        }
        return (
          <p key={key} className="whitespace-pre-wrap wrap-anywhere">
            {renderInline(block.lines.join("\n"))}
          </p>
        );
      })}
    </div>
  );
}
