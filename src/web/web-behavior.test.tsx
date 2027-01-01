import { JSDOM } from "jsdom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const scheduledCallbackDelay = vi.hoisted(() => {
  const state = { delayMs: 0 };
  const originalSetImmediate = globalThis.setImmediate;
  globalThis.setImmediate = ((callback: () => void) => {
    if (state.delayMs === 0) {
      return originalSetImmediate(callback);
    }
    return setTimeout(() => originalSetImmediate(callback), state.delayMs);
  }) as unknown as typeof setImmediate;
  return state;
});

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
  getComputedStyle: dom.window.getComputedStyle,
});
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: dom.window.navigator,
});
const { cleanup, fireEvent, render, screen } = await import(
  "@testing-library/react"
);

vi.mock("./shared/adapter/repository/useResource", () => ({
  useResource: vi.fn(),
}));
vi.mock("./shared/adapter/repository/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  apiRequest: vi.fn(),
}));

import { App } from "./App";
import { AppLayout } from "./layout/adapter/presentation/AppLayout";
import { OrganizationListPage } from "./organization";
import { RoleListPage } from "./role";
import { RoleList } from "./role/adapter/presentation/RoleList";
import { ApiError, apiRequest } from "./shared/adapter/repository/apiClient";
import { useResource } from "./shared/adapter/repository/useResource";
import { TenantListPage } from "./tenant";
import { UserListPage } from "./user";
import { UserInvitationAcceptForm } from "./userInvitation/adapter/presentation/UserInvitationAcceptForm";

const actor = {
  id: "actor",
  name: "利用者",
  email: "actor@example.com",
  tenantId: "tenant",
  tenantName: "テナント",
  isSuperAdmin: false,
  isOwner: false,
  permissions: [],
} as const;

const owner = { ...actor, isOwner: true } as const;
const superAdmin = {
  ...actor,
  tenantId: null,
  tenantName: null,
  isSuperAdmin: true,
} as const;

function renderLayout(currentActor: typeof actor) {
  return render(
    <AppLayout
      actor={currentActor}
      pathname="/"
      notifications={[]}
      unread={0}
      onNotificationRead={() => undefined}
      onLogout={() => undefined}
    >
      <div />
    </AppLayout>,
  );
}

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

describe("role behavior", () => {
  it("keeps only the fixed Owner role without edit or delete navigation", () => {
    render(
      <RoleList
        roles={[
          {
            id: "owner",
            name: "Owner",
            fixed: 1,
            permissionCodes: [],
            customerIds: [],
          },
          {
            id: "reviewer",
            name: "Reviewer",
            fixed: 0,
            permissionCodes: [],
            customerIds: [],
          },
        ]}
        permissionScopes={[]}
        editable
      />,
    );

    expect(screen.getByText("Owner").closest("a")).toBeNull();
    expect(
      screen.getByRole("link", { name: /Reviewer/ }).getAttribute("href"),
    ).toBe("/roles/reviewer");
  });
});

describe("list pages", () => {
  it.each([
    ["ユーザー", "ユーザーはありません", UserListPage, { search: "" }],
    ["組織", "組織はありません", OrganizationListPage, { actor: owner }],
    ["ロールと権限", "ロールはありません", RoleListPage, { actor: owner }],
    ["テナント", "テナントはありません", TenantListPage, undefined],
  ])(
    "shows a heading and empty state for %s",
    (heading, emptyText, Page, props) => {
      vi.mocked(useResource).mockReturnValue({
        data: { items: [] },
        error: null,
        reload: async () => undefined,
      });

      render(<Page {...(props ?? {})} />);

      expect(screen.getByRole("heading", { name: heading })).toBeTruthy();
      expect(screen.getByText(emptyText)).toBeTruthy();
    },
  );
});

describe("invitation acceptance", () => {
  it("requires consent and submits agreedToPrivacyPolicy", () => {
    const onSubmit = vi.fn();
    render(
      <UserInvitationAcceptForm
        invitation={{
          email: "invitee@example.com",
          name: "招待ユーザー",
          tenantName: "テナント",
        }}
        pending={false}
        failure={null}
        onSubmit={onSubmit}
      />,
    );

    expect(
      screen
        .getByRole("link", { name: "個人情報の取り扱い" })
        .getAttribute("href"),
    ).toBe("/privacy");
    const consent = screen.getByRole("checkbox");
    expect(consent).toHaveProperty("required", true);
    fireEvent.click(consent);
    fireEvent.change(screen.getByLabelText("パスワード（8 文字以上）"), {
      target: { value: "password" },
    });
    const form = screen
      .getByRole("button", { name: "アカウントを登録" })
      .closest("form");
    if (form === null) {
      throw new Error("Account registration form was not rendered");
    }
    fireEvent.submit(form);

    expect(onSubmit).toHaveBeenCalledWith({
      name: "招待ユーザー",
      password: "password",
      agreedToPrivacyPolicy: true,
    });
  });
});

describe("navigation and public routes", () => {
  it("offers tenant navigation to SuperAdmin but not user management", () => {
    renderLayout(superAdmin);

    expect(
      screen.getByRole("link", { name: "テナント" }).getAttribute("href"),
    ).toBe("/admin/tenants");
    expect(screen.queryByRole("link", { name: "ユーザー" })).toBeNull();
  });

  it("does not offer user management without permission and gives Owner all management links", () => {
    const noPermission = renderLayout(actor);
    expect(noPermission.queryByRole("link", { name: "ユーザー" })).toBeNull();
    noPermission.unmount();

    renderLayout(owner);
    for (const label of ["ユーザー", "ロールと権限", "組織", "テナント設定"]) {
      expect(screen.getByRole("link", { name: label })).toBeTruthy();
    }
  });

  it("shows login at root for unauthenticated visitors and keeps privacy public", async () => {
    vi.mocked(apiRequest).mockRejectedValue(new ApiError(401, "unauthorized"));
    scheduledCallbackDelay.delayMs = 50;
    try {
      render(<App />);
      expect(
        await screen.findByRole("heading", { name: "ログイン" }),
      ).toBeTruthy();
      await vi.waitFor(() => {
        expect(window.location.pathname).toBe("/login");
      });

      window.history.replaceState(null, "", "/privacy");
      cleanup();
      render(<App />);
      expect(
        await screen.findByRole(
          "heading",
          { name: "プライバシーポリシー" },
          { timeout: 10000 },
        ),
      ).toBeTruthy();

      window.history.replaceState(null, "", "/terms");
      cleanup();
      render(<App />);
      expect(
        await screen.findByRole(
          "heading",
          { name: "利用規約" },
          { timeout: 10000 },
        ),
      ).toBeTruthy();

      window.history.replaceState(null, "", "/legal/commercial-transaction");
      cleanup();
      render(<App />);
      expect(
        await screen.findByRole(
          "heading",
          { name: "特定商取引法に基づく表示" },
          { timeout: 10000 },
        ),
      ).toBeTruthy();
    } finally {
      scheduledCallbackDelay.delayMs = 0;
    }
  });
});
