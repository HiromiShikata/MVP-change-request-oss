import { describe, expect, it } from "vitest";

import type { Actor } from "../entity/actor";
import type { DocumentCreate } from "./adapter-interface/repository/documentRepository";
import type { Dependencies } from "./dependencies";
import { documentCreate } from "./documentUseCase";

const actor: Actor = {
  id: "owner-a",
  name: "Owner A",
  email: "owner@example.test",
  tenantId: "tenant-a",
  tenantName: "Tenant A",
  isSuperAdmin: false,
  isOwner: true,
  permissions: [],
};

function dependencies(created: DocumentCreate[] = []): Dependencies {
  return {
    customerSystems: {
      customerAllowed: async () => true,
    } as Dependencies["customerSystems"],
    documents: {
      findByHash: async () => null,
      create: async (value) => {
        created.push(value);
        return {
          ...value,
          sectionCount: value.sections.length,
        };
      },
      list: async () => [],
      get: async () => null,
      relink: async () => null,
    },
    files: { put: async () => undefined } as Dependencies["files"],
    now: () => new Date("2026-12-29T00:00:00.000Z"),
  } as Dependencies;
}

async function createMarkdown(
  text: string,
  fileName = "document.md",
): Promise<DocumentCreate> {
  const created: DocumentCreate[] = [];
  await documentCreate(dependencies(created), actor, {
    bytes: new TextEncoder().encode(text),
    fileName,
    title: "資料",
    kind: "specification",
    sourceUrl: null,
    customerSystemIds: [],
  });
  const value = created[0];
  if (!value) throw new Error("document was not created");
  return value;
}

describe("documentCreate section splitting", () => {
  it("pins heading paths, body location, short bodies, and HTML heading conversion", async () => {
    const markdown = await createMarkdown(
      "冒頭本文\n# Parent\n本文\n## Child\n短い本文\n### Grandchild\n孫の本文",
    );
    expect(
      markdown.sections.map(({ location, body }) => ({ location, body })),
    ).toEqual([
      { location: "本文", body: "冒頭本文" },
      { location: "Parent", body: "本文" },
      { location: "Parent / Child", body: "短い本文" },
      { location: "Parent / Child / Grandchild", body: "孫の本文" },
    ]);

    const html = await createMarkdown(
      "<h1>Overview</h1>\n<p>本文</p>\n<h2>Details</h2>\n<p>詳細</p>",
      "document.html",
    );
    expect(
      html.sections.map(({ location, body }) => ({ location, body })),
    ).toEqual([
      { location: "Overview", body: "本文" },
      { location: "Overview / Details", body: "詳細" },
    ]);
  });

  it("treats a heading inside a fenced block as a section boundary", async () => {
    const document = await createMarkdown(
      "# Heading\n```\n# nested\ncode\n```\nBody",
    );
    expect(
      document.sections.map(({ location, body }) => ({ location, body })),
    ).toEqual([
      { location: "Heading", body: "```" },
      { location: "nested", body: "code\n```\nBody" },
    ]);
  });

  it("splits long section bodies at exactly 2000 characters", async () => {
    const body = `${"a".repeat(1998)} word boundary`;
    const document = await createMarkdown(`# Heading\n${body}`);
    expect(document.sections.map((section) => section.body)).toEqual([
      body.slice(0, 2000),
      body.slice(2000),
    ]);
  });
});
