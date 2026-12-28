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
});
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: dom.window.navigator,
});
const { cleanup, render, screen } = await import("@testing-library/react");

import { AppLayout } from "./layout/adapter/presentation/AppLayout";
import { actorCanAccess, actorHomePath } from "./shared/domain/route";

const actor = {
  id: "actor",
  name: "利用者",
  email: "actor@example.com",
  tenantId: "tenant",
  tenantName: "テナント",
  isSuperAdmin: false,
  isOwner: false,
  permissions: [
    "customer_management",
    "document_management",
    "change_request_intake",
  ],
} as const;

beforeEach(() => {
  window.history.replaceState(null, "", "/change-requests");
});

afterEach(() => {
  cleanup();
});

describe("change request web behavior", () => {
  it("uses change requests as the home path for users who can see them", () => {
    expect(actorHomePath(actor)).toBe("/change-requests");
  });

  it("allows the create action only for actors holding the intake permission", () => {
    const noRole = {
      ...actor,
      permissions: [] as const,
    };
    expect(actorCanAccess(actor, "change_request_intake")).toBe(true);
    expect(actorCanAccess(noRole, "change_request_intake")).toBe(false);
    expect(
      actorCanAccess(
        { ...actor, isOwner: true, permissions: [] as const },
        "change_request_intake",
      ),
    ).toBe(true);
  });

  it("shows change requests, documents, and customers in the sidebar", () => {
    render(
      <AppLayout
        actor={actor}
        pathname="/change-requests"
        notifications={[]}
        unread={0}
        onNotificationRead={() => undefined}
        onLogout={() => undefined}
      >
        <div />
      </AppLayout>,
    );

    for (const label of ["改修依頼", "資料", "顧客"]) {
      expect(screen.getByRole("link", { name: label })).toBeTruthy();
    }
  });
});
