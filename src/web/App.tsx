import { useCallback, useEffect, useState } from "react";
import { AppDisplay } from "./AppDisplay";
import { App as ChangeRequestApp } from "./changeRequest";
import { App as CustomerApp } from "./customer";
import { App as DocumentApp } from "./document";
import { AppLayout } from "./layout/adapter/presentation/AppLayout";
import { FileImportPage, OrganizationListPage } from "./organization";
import {
  PasswordResetConfirmPage,
  PasswordResetRequestPage,
} from "./passwordReset";
import { PrivacyPolicyPage } from "./privacy";
import { ProfilePage } from "./profile";
import { RoleFormPage, RoleListPage } from "./role";
import { SessionCreatePage } from "./session";
import { navigate } from "./shared/adapter/presentation/navigation";
import { PageHeading } from "./shared/adapter/presentation/PageHeading";
import { PermissionDenied } from "./shared/adapter/presentation/PermissionDenied";
import { ApiError, apiRequest } from "./shared/adapter/repository/apiClient";
import { useLocationPath } from "./shared/adapter/repository/navigation";
import { useResource } from "./shared/adapter/repository/useResource";
import {
  actorCanManageSettings,
  actorCanManageUsers,
  actorHomePath,
  routeMatch,
} from "./shared/domain/route";
import type { Actor, UserNotification } from "./shared/domain/types";
import { TenantCreatePage, TenantListPage } from "./tenant";
import { TenantSettingsPage } from "./tenantSettings";
import { UserEditPage, UserInvitePage, UserListPage } from "./user";
import { UserInvitationAcceptPage } from "./userInvitation";
import { UserNotificationListPage } from "./userNotification";

const permissionGatedRoutes = [
  "/change-requests",
  "/change-requests/new",
  "/change-requests/*",
  "/documents",
  "/documents/new",
  "/documents/*",
  "/customers",
  "/customers/new",
  "/customers/*",
  "/settings",
  "/users",
  "/users/invite",
  "/users/*",
  "/roles",
  "/roles/new",
  "/roles/*",
  "/organizations",
  "/organizations/import",
  "/admin/tenants",
  "/admin/tenants/new",
];

function isPermissionGatedRoute(pathname: string): boolean {
  return permissionGatedRoutes.some((pattern) =>
    pattern.endsWith("/*")
      ? routeMatch(pattern, pathname) !== null
      : pattern === pathname,
  );
}

function NotFound({ pathname }: { pathname: string }) {
  return isPermissionGatedRoute(pathname) ? (
    <PermissionDenied />
  ) : (
    <PageHeading title="ページがありません" />
  );
}

function AuthenticatedApp({
  actor,
  pathname,
  search,
  onActorChange,
}: {
  actor: Actor;
  pathname: string;
  search: string;
  onActorChange: (actor: Actor | null) => void;
}) {
  const notifications = useResource<{
    items: UserNotification[];
    unread: number;
  }>("/api/notifications");
  const read = async (id: string) => {
    await apiRequest("PUT", `/api/notifications/${id}/read`);
    await notifications.reload();
  };
  const logout = async () => {
    await apiRequest("POST", "/api/auth/logout");
    onActorChange(null);
    navigate("/login");
  };
  const manageUsers = actorCanManageUsers(actor);
  const page = () => {
    if (pathname.startsWith("/change-requests")) {
      if (
        pathname === "/change-requests" ||
        pathname === "/change-requests/new" ||
        routeMatch("/change-requests/*", pathname)
      )
        return <ChangeRequestApp actor={actor} />;
    }
    if (pathname.startsWith("/documents")) {
      if (
        pathname === "/documents" ||
        pathname === "/documents/new" ||
        routeMatch("/documents/*", pathname)
      )
        return <DocumentApp actor={actor} />;
    }
    if (pathname.startsWith("/customers")) {
      if (
        pathname === "/customers" ||
        pathname === "/customers/new" ||
        routeMatch("/customers/*", pathname)
      )
        return <CustomerApp actor={actor} />;
    }
    if (pathname === "/profile") {
      return <ProfilePage actor={actor} onActorChange={onActorChange} />;
    }
    if (pathname === "/notifications") {
      return (
        <UserNotificationListPage
          notifications={notifications.data?.items ?? []}
          loading={!notifications.data}
          error={notifications.error}
          onRead={read}
        />
      );
    }
    if (actor.isSuperAdmin) {
      if (pathname === "/admin/tenants") {
        return <TenantListPage />;
      }
      if (pathname === "/admin/tenants/new") {
        return <TenantCreatePage />;
      }
    }
    if (actorCanManageSettings(actor) && pathname === "/settings") {
      return <TenantSettingsPage />;
    }
    if (manageUsers) {
      if (pathname === "/users") {
        return <UserListPage search={search} />;
      }
      if (pathname === "/users/invite") {
        return <UserInvitePage />;
      }
      const user = routeMatch("/users/*", pathname);
      if (user) {
        return <UserEditPage userId={user[0] ?? ""} />;
      }
      if (pathname === "/roles") {
        return <RoleListPage actor={actor} />;
      }
      if (actor.isOwner && pathname === "/roles/new") {
        return <RoleFormPage key="new" roleId={null} />;
      }
      const role = routeMatch("/roles/*", pathname);
      if (actor.isOwner && role) {
        return <RoleFormPage key={role[0]} roleId={role[0] ?? null} />;
      }
      if (pathname === "/organizations") {
        return <OrganizationListPage actor={actor} />;
      }
      if (pathname === "/organizations/import") {
        return <FileImportPage actor={actor} />;
      }
    }
    return <NotFound pathname={pathname} />;
  };
  return (
    <AppLayout
      actor={actor}
      pathname={pathname}
      notifications={notifications.data?.items ?? []}
      unread={notifications.data?.unread ?? 0}
      onNotificationRead={read}
      onLogout={logout}
      key={pathname}
    >
      {page()}
    </AppLayout>
  );
}

export function App() {
  const { pathname, search } = useLocationPath();
  const [actor, setActor] = useState<Actor | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setActor(await apiRequest<Actor>("GET", "/api/auth/session"));
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 401) {
        setActor(null);
      } else {
        setError(failure instanceof Error ? failure.message : String(failure));
      }
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const signIn = (signedIn: Actor) => {
    setActor(signedIn);
    navigate(actorHomePath(signedIn));
  };
  const redirect =
    actor === null
      ? "/login"
      : actor && (pathname === "/" || pathname === "/login")
        ? actorHomePath(actor)
        : null;
  const invitation = routeMatch("/invitations/*", pathname);
  const reset = routeMatch("/password-reset/*", pathname);
  const isPublic =
    Boolean(invitation) ||
    Boolean(reset) ||
    pathname === "/password-reset" ||
    pathname === "/privacy";
  useEffect(() => {
    if (!isPublic && redirect && redirect !== pathname) {
      navigate(redirect);
    }
  }, [isPublic, redirect, pathname]);
  if (invitation) {
    return (
      <UserInvitationAcceptPage token={invitation[0] ?? ""} onSignIn={signIn} />
    );
  }
  if (reset) {
    return <PasswordResetConfirmPage token={reset[0] ?? ""} />;
  }
  if (pathname === "/password-reset") {
    return <PasswordResetRequestPage />;
  }
  if (pathname === "/privacy") {
    return <PrivacyPolicyPage />;
  }
  if (error || actor === undefined) {
    return (
      <AppDisplay loading={actor === undefined} error={error}>
        {null}
      </AppDisplay>
    );
  }
  if (actor === null) {
    return <SessionCreatePage onSignIn={signIn} />;
  }
  return (
    <AuthenticatedApp
      actor={actor}
      pathname={pathname}
      search={search}
      onActorChange={setActor}
    />
  );
}
