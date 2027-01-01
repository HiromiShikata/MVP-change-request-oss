import { DomainError } from "../../../domain/entity/domainError";
import { sessionFind } from "../../../domain/usecase/sessionUseCase";
import { changeRequestProtectedRoutes } from "./changeRequestRoutes";
import { customerProtectedRoutes } from "./customerRoutes";
import { documentProtectedRoutes } from "./documentRoutes";
import { fileImportProtectedRoutes } from "./fileImportRoutes";
import { healthPublicRoutes } from "./healthRoutes";
import { notificationProtectedRoutes } from "./notificationRoutes";
import { organizationProtectedRoutes } from "./organizationRoutes";
import { profileProtectedRoutes } from "./profileRoutes";
import { roleProtectedRoutes } from "./roleRoutes";
import type { ProtectedRoute, PublicRoute, RouteContext } from "./routeTypes";
import { sessionCookieRead } from "./sessionCookie";
import { sessionProtectedRoutes, sessionPublicRoutes } from "./sessionRoutes";
import { tenantProtectedRoutes } from "./tenantRoutes";
import { userInvitationPublicRoutes } from "./userInvitationRoutes";
import {
  userPasswordProtectedRoutes,
  userPasswordPublicRoutes,
} from "./userPasswordRoutes";
import { userProtectedRoutes } from "./userRoutes";

export const PUBLIC_ROUTES: PublicRoute[] = [
  ...healthPublicRoutes,
  ...sessionPublicRoutes,
  ...userPasswordPublicRoutes,
  ...userInvitationPublicRoutes,
];

export const PROTECTED_ROUTES: ProtectedRoute[] = [
  ...sessionProtectedRoutes,
  ...profileProtectedRoutes,
  ...userPasswordProtectedRoutes,
  ...userProtectedRoutes,
  ...roleProtectedRoutes,
  ...customerProtectedRoutes,
  ...documentProtectedRoutes,
  ...changeRequestProtectedRoutes,
  ...organizationProtectedRoutes,
  ...fileImportProtectedRoutes,
  ...notificationProtectedRoutes,
  ...tenantProtectedRoutes,
];

function match<T extends { method: string; pattern: RegExp }>(
  routes: T[],
  method: string,
  pathname: string,
): { route: T; parameters: string[] } | null {
  for (const route of routes) {
    const found = route.method === method && route.pattern.exec(pathname);
    if (found) {
      return { route, parameters: found.slice(1) };
    }
  }
  return null;
}

export async function routeRequest(
  context: Omit<RouteContext, "parameters">,
): Promise<Response> {
  const { request, url, dependencies } = context;
  const origin = request.headers.get("origin");
  if (request.method !== "GET" && origin !== null && origin !== url.origin) {
    throw new DomainError("forbidden", "許可されていない送信元です");
  }
  const open = match(PUBLIC_ROUTES, request.method, url.pathname);
  if (open) {
    return open.route.public({ ...context, parameters: open.parameters });
  }
  const actor = await sessionFind(dependencies, sessionCookieRead(request));
  const found = match(PROTECTED_ROUTES, request.method, url.pathname);
  if (!found) {
    throw new DomainError("not_found", "見つかりません");
  }
  return found.route.handle(
    { ...context, parameters: found.parameters },
    actor,
  );
}

export function routePatternOf(method: string, pathname: string): string {
  const found = [...PUBLIC_ROUTES, ...PROTECTED_ROUTES].find(
    (route) => route.method === method && route.pattern.test(pathname),
  );
  if (!found) {
    return "unmatched";
  }
  return found.pattern.source
    .replace(/^\^/, "")
    .replace(/\$$/, "")
    .replace(/\\\//g, "/")
    .replace(/\(\[\^\/\]\+\)/g, ":id");
}
