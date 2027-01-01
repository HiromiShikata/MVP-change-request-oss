import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../shared/adapter/repository/useResource", () => ({
  useResource: () => ({
    data: { items: [] },
    error: null,
    reload: async () => undefined,
  }),
}));
vi.mock("../shared/adapter/repository/apiClient", () => ({
  apiRequest: vi.fn(async () => null),
}));

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/customers/new",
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

import { App } from "./index";

const noRoleActor = {
  id: "actor",
  name: "担当者",
  email: "actor@example.test",
  tenantId: "tenant",
  tenantName: "テナント",
  isSuperAdmin: false,
  isOwner: false,
  permissions: [] as string[],
};

afterEach(() => cleanup());

describe("customer create screen permission", () => {
  it("shows only the permission message to an actor without the role", () => {
    const { container } = render(<App actor={noRoleActor} />);

    expect(
      screen.getByRole("heading", { name: "権限がありません" }).tagName,
    ).toBe("H1");
    expect(container.querySelector("form")).toBeNull();
  });

  it("shows the create form to an actor with the role", () => {
    const { container } = render(
      <App
        actor={{
          ...noRoleActor,
          isOwner: true,
          permissions: ["customer_management"],
        }}
      />,
    );

    expect(screen.queryByText("権限がありません")).toBeNull();
    expect(container.querySelector("form")).not.toBeNull();
  });

  it("shows the create form to a non-owner with customer management permission", () => {
    const { container } = render(
      <App
        actor={{
          ...noRoleActor,
          isOwner: false,
          permissions: ["customer_management"],
        }}
      />,
    );

    expect(screen.queryByText("権限がありません")).toBeNull();
    expect(container.querySelector("form")).not.toBeNull();
  });

  it("shows the add button and create form to a non-owner with customer management permission", () => {
    const actor = {
      ...noRoleActor,
      isOwner: false,
      permissions: ["customer_management"],
    };

    window.history.pushState(null, "", "/customers");
    render(<App actor={actor} />);

    expect(screen.getByText("顧客を追加")).not.toBeNull();

    cleanup();
    window.history.pushState(null, "", "/customers/new");
    const { container } = render(<App actor={actor} />);

    expect(screen.queryByText("権限がありません")).toBeNull();
    expect(container.querySelector("form")).not.toBeNull();
  });

  it("hides the add button and create form from a non-owner without customer management permission", () => {
    window.history.pushState(null, "", "/customers");
    render(<App actor={noRoleActor} />);

    expect(screen.queryByText("顧客を追加")).toBeNull();

    cleanup();
    window.history.pushState(null, "", "/customers/new");
    const { container } = render(<App actor={noRoleActor} />);

    expect(
      screen.getByRole("heading", { name: "権限がありません" }).tagName,
    ).toBe("H1");
    expect(container.querySelector("form")).toBeNull();
  });

  it("shows the add button to an owner with the role", () => {
    window.history.pushState(null, "", "/customers");

    render(
      <App
        actor={{
          ...noRoleActor,
          isOwner: true,
          permissions: ["customer_management"],
        }}
      />,
    );

    expect(screen.getByText("顧客を追加")).not.toBeNull();
  });
});
