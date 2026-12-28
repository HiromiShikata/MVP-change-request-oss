import { readdir, readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

const workflowDirectory = new URL("../../.github/workflows/", import.meta.url);
const usesLine = /^\s*(?:-\s*)?uses:\s*(\S+)(.*)$/;
const pinnedAction = /^[^@\s]+\/[^@\s]+@[0-9a-f]{40}$/;

describe("workflow action version pins", () => {
  it("pins every third-party action to a full commit SHA with a version comment", async () => {
    const files = (await readdir(workflowDirectory.pathname))
      .filter((name) => name.endsWith(".yml"))
      .sort();
    const unpinned: string[] = [];
    for (const file of files) {
      const lines = (
        await readFile(new URL(file, workflowDirectory), "utf8")
      ).split("\n");
      lines.forEach((line, index) => {
        const match = usesLine.exec(line);
        if (!match) return;
        const [, reference, trailing] = match;
        if (reference.startsWith("./") || reference.startsWith("docker://"))
          return;
        const pinned =
          pinnedAction.test(reference) && /^\s*#\s*v\d+/.test(trailing);
        if (!pinned) unpinned.push(`${file}:${index + 1} ${line.trim()}`);
      });
    }
    expect(unpinned).toEqual([]);
  });
});
