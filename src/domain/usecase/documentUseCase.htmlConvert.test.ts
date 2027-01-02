import { describe, expect, it, vi } from "vitest";

import type { Actor } from "../entity/actor";
import type { Dependencies } from "./dependencies";
import { documentCreate } from "./documentUseCase";

const owner: Actor = {
  id: "owner-a",
  name: "Owner A",
  email: "owner-a@example.com",
  tenantId: "tenant-a",
  tenantName: "Tenant A",
  isSuperAdmin: false,
  isOwner: true,
  permissions: [],
};

function dependenciesWith() {
  const documents = {
    findByHash: vi.fn(async () => null),
    create: vi.fn(async (value: unknown) => value),
  };
  const files = { put: vi.fn() };
  const dependencies = {
    documents,
    files,
    customerSystems: {},
    now: () => new Date("2027-01-01T00:00:00.000Z"),
  } as unknown as Dependencies;
  return { dependencies, documents };
}

function htmlInput(html: string) {
  return {
    bytes: new TextEncoder().encode(html),
    fileName: "page.html",
    title: "Page",
    kind: "specification" as const,
    sourceUrl: null,
    customerSystemIds: [],
  };
}

describe("HTML document conversion", () => {
  it("turns headings into sections and strips other tags", async () => {
    const { dependencies, documents } = dependenciesWith();

    await documentCreate(
      dependencies,
      owner,
      htmlInput("<h1>Title</h1><p>Body</p>"),
    );

    const saved = documents.create.mock.calls[0]?.[0] as {
      sections: Array<{ location: string; body: string }>;
    };
    expect(saved.sections).toEqual([
      expect.objectContaining({ location: "Title", body: "Body" }),
    ]);
  });

  it("converts an HTML body with many unclosed angle brackets in linear time", async () => {
    const { dependencies, documents } = dependenciesWith();
    const unclosed = "<".repeat(20_000);

    const started = performance.now();
    await documentCreate(dependencies, owner, htmlInput(unclosed));
    const elapsedMilliseconds = performance.now() - started;

    expect(elapsedMilliseconds).toBeLessThan(2000);
    const saved = documents.create.mock.calls[0]?.[0] as {
      sections: Array<{ body: string }>;
    };
    expect(saved.sections[0]?.body.startsWith("<<<")).toBe(true);
  });
});
