import {
  Bell,
  Building2,
  FileText,
  LogOut,
  Menu,
  Network,
  Settings,
  ShieldCheck,
  UserRound,
  UsersRound,
  X,
} from "lucide-react";
import { type ReactNode, useState } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { AppLink } from "../../../shared/adapter/presentation/AppLink";
import {
  actorCanManageSettings,
  actorCanManageUsers,
} from "../../../shared/domain/route";
import type { Actor, UserNotification } from "../../../shared/domain/types";

type NavigationItem = { href: string; label: string; icon: typeof Bell };

function navigationItems(actor: Actor): NavigationItem[] {
  if (actor.isSuperAdmin) {
    return [{ href: "/admin/tenants", label: "テナント", icon: Building2 }];
  }
  const items: NavigationItem[] = [];
  if (
    actor.isOwner ||
    actor.permissions.some((permission) =>
      ["change_request_intake", "draft_review", "estimate_management"].includes(
        permission,
      ),
    )
  )
    items.push({ href: "/change-requests", label: "改修依頼", icon: FileText });
  if (actor.isOwner || actor.permissions.includes("document_management"))
    items.push({ href: "/documents", label: "資料", icon: FileText });
  if (
    actor.isOwner ||
    actor.permissions.some((permission) =>
      ["customer_management", "user_role_management"].includes(permission),
    )
  )
    items.push({ href: "/customers", label: "顧客", icon: Building2 });
  if (actorCanManageUsers(actor)) {
    items.push(
      { href: "/users", label: "ユーザー", icon: UsersRound },
      { href: "/roles", label: "ロールと権限", icon: ShieldCheck },
      { href: "/organizations", label: "組織", icon: Network },
    );
  }
  if (actorCanManageSettings(actor)) {
    items.push({ href: "/settings", label: "テナント設定", icon: Settings });
  }
  items.push({ href: "/profile", label: "プロフィール", icon: UserRound });
  return items;
}

function SidebarItems({
  actor,
  pathname,
  onSelect,
}: {
  actor: Actor;
  pathname: string;
  onSelect: () => void;
}) {
  return (
    <nav className="grid gap-1 p-3">
      {navigationItems(actor).map(({ href, label, icon: Icon }) => (
        <AppLink
          key={href}
          href={href}
          onClick={onSelect}
          aria-current={pathname.startsWith(href) ? "page" : undefined}
          className={cn(
            "flex items-center gap-3 rounded-md px-3 py-2 text-sm",
            pathname.startsWith(href)
              ? "bg-primary text-primary-foreground"
              : "hover:bg-muted",
          )}
        >
          <Icon className="size-4" />
          {label}
        </AppLink>
      ))}
    </nav>
  );
}

export function AppLayout({
  actor,
  pathname,
  notifications,
  unread,
  onNotificationRead,
  onLogout,
  initialOpen = null,
  children,
}: {
  actor: Actor;
  pathname: string;
  notifications: UserNotification[];
  unread: number;
  onNotificationRead: (id: string) => void;
  onLogout: () => void;
  initialOpen?: "navigation" | "notifications" | "user" | null;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(initialOpen);
  const toggle = (menu: "navigation" | "notifications" | "user") =>
    setOpen((current) => (current === menu ? null : menu));
  const close = () => setOpen(null);
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-2 border-b border-border bg-background px-3 md:px-6">
        <div className="flex min-w-0 items-center gap-2">
          <Button
            variant="ghost"
            className="md:hidden"
            aria-label="メニュー"
            aria-expanded={open === "navigation"}
            onClick={() => toggle("navigation")}
          >
            {open === "navigation" ? <X /> : <Menu />}
          </Button>
          <span className="truncate font-semibold">改修依頼管理</span>
          {actor.tenantName ? (
            <span className="hidden truncate border-l border-border pl-3 text-sm text-muted-foreground sm:inline">
              {actor.tenantName}
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            aria-label={`通知 未読 ${unread} 件`}
            aria-expanded={open === "notifications"}
            onClick={() => toggle("notifications")}
            className="relative"
          >
            <Bell />
            {unread > 0 ? (
              <span className="absolute top-0 right-0 rounded-full bg-primary px-1.5 text-[10px] text-primary-foreground">
                {unread}
              </span>
            ) : null}
          </Button>
          <Button
            variant="ghost"
            aria-label="ユーザーメニュー"
            aria-expanded={open === "user"}
            onClick={() => toggle("user")}
          >
            <UserRound />
            <span className="hidden sm:inline">{actor.name}</span>
          </Button>
        </div>
      </header>
      {open === "notifications" ? (
        <div className="fixed top-14 right-2 z-30 w-[min(22rem,calc(100vw-1rem))] rounded-lg border border-border bg-background p-2 shadow-lg">
          {notifications.length === 0 ? (
            <p className="p-3 text-sm text-muted-foreground">
              通知はありません
            </p>
          ) : (
            <ul className="max-h-80 overflow-auto">
              {notifications.slice(0, 5).map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className={cn(
                      "w-full rounded-md p-3 text-left text-sm hover:bg-muted",
                      item.readAt ? "text-muted-foreground" : "font-semibold",
                    )}
                    onClick={() => onNotificationRead(item.id)}
                  >
                    {item.message}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <AppLink
            href="/notifications"
            onClick={close}
            className="block border-t border-border p-2 text-center text-sm underline"
          >
            すべての通知
          </AppLink>
        </div>
      ) : null}
      {open === "user" ? (
        <div className="fixed top-14 right-2 z-30 grid w-64 gap-1 rounded-lg border border-border bg-background p-2 shadow-lg">
          <div className="border-b border-border px-3 py-2">
            <p className="text-sm font-medium">{actor.name}</p>
            <p className="truncate text-xs text-muted-foreground">
              {actor.email}
            </p>
          </div>
          <AppLink
            href="/profile"
            onClick={close}
            className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-muted"
          >
            <UserRound className="size-4" />
            プロフィール
          </AppLink>
          <button
            type="button"
            onClick={onLogout}
            className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-muted"
          >
            <LogOut className="size-4" />
            ログアウト
          </button>
        </div>
      ) : null}
      <div className="flex">
        <aside className="sticky top-14 hidden h-[calc(100vh-3.5rem)] max-h-[calc(100vh-3.5rem)] w-56 shrink-0 self-start overflow-y-auto border-r border-border md:block">
          <SidebarItems actor={actor} pathname={pathname} onSelect={close} />
        </aside>
        {open === "navigation" ? (
          <div className="fixed inset-x-0 top-14 bottom-0 z-20 flex md:hidden">
            <div className="w-64 border-r border-border bg-background">
              <SidebarItems
                actor={actor}
                pathname={pathname}
                onSelect={close}
              />
            </div>
            <button
              type="button"
              aria-label="メニューを閉じる"
              className="flex-1 bg-scrim"
              onClick={close}
            />
          </div>
        ) : null}
        <main className="mx-auto grid w-full min-w-0 max-w-4xl content-start gap-4 p-4 md:p-8">
          {children}
        </main>
      </div>
    </div>
  );
}
