import type { Actor } from "./types";

export function routeMatch(pattern: string, pathname: string): string[] | null {
  const patternParts = pattern.split("/");
  const parts = pathname.split("/");
  if (patternParts.length !== parts.length) {
    return null;
  }
  const parameters: string[] = [];
  for (const [index, part] of patternParts.entries()) {
    const actual = parts[index] ?? "";
    if (part === "*" && actual !== "") {
      parameters.push(actual);
    } else if (part !== actual) {
      return null;
    }
  }
  return parameters;
}

export function actorCanManageUsers(actor: Actor): boolean {
  return (
    !actor.isSuperAdmin &&
    (actor.isOwner || actor.permissions.includes("user_role_management"))
  );
}

export function actorCanManageSettings(actor: Actor): boolean {
  return (
    !actor.isSuperAdmin &&
    (actor.isOwner || actor.permissions.includes("tenant_settings"))
  );
}

export function actorCanAccess(
  actor: Actor,
  permission: Actor["permissions"][number],
): boolean {
  return (
    !actor.isSuperAdmin &&
    (actor.isOwner || actor.permissions.includes(permission))
  );
}

export function actorCanSeeChangeRequests(actor: Actor): boolean {
  return (
    actorCanAccess(actor, "change_request_intake") ||
    actorCanAccess(actor, "draft_review") ||
    actorCanAccess(actor, "estimate_management")
  );
}

export function actorHomePath(actor: Actor): string {
  if (actor.isSuperAdmin) {
    return "/admin/tenants";
  }
  return actor.permissions.some((permission) =>
    ["change_request_intake", "draft_review", "estimate_management"].includes(
      permission,
    ),
  ) || actor.isOwner
    ? "/change-requests"
    : actorCanManageUsers(actor)
      ? "/users"
      : "/profile";
}
