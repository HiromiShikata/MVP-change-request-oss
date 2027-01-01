import { describe, expect, it } from "vitest";

import {
  PROTECTED_ROUTES,
  PUBLIC_ROUTES,
} from "@/adapter/endpoint/rest/router";

describe("REST route table", () => {
  it("lists every route's kind, method and path pattern in dispatch order", () => {
    const table = [
      ...PUBLIC_ROUTES.map((route) => ({
        kind: "public",
        method: route.method,
        pattern: route.pattern.source,
      })),
      ...PROTECTED_ROUTES.map((route) => ({
        kind: "protected",
        method: route.method,
        pattern: route.pattern.source,
      })),
    ];
    expect(table).toEqual([
      { kind: "public", method: "GET", pattern: String.raw`^\/api\/health$` },
      {
        kind: "public",
        method: "POST",
        pattern: String.raw`^\/api\/auth\/login$`,
      },
      {
        kind: "public",
        method: "POST",
        pattern: String.raw`^\/api\/auth\/password-reset$`,
      },
      {
        kind: "public",
        method: "POST",
        pattern: String.raw`^\/api\/auth\/password-reset\/confirm$`,
      },
      {
        kind: "public",
        method: "GET",
        pattern: String.raw`^\/api\/invitations\/([^/]+)$`,
      },
      {
        kind: "public",
        method: "POST",
        pattern: String.raw`^\/api\/invitations\/([^/]+)\/accept$`,
      },
      {
        kind: "protected",
        method: "POST",
        pattern: String.raw`^\/api\/auth\/logout$`,
      },
      {
        kind: "protected",
        method: "GET",
        pattern: String.raw`^\/api\/auth\/session$`,
      },
      {
        kind: "protected",
        method: "PUT",
        pattern: String.raw`^\/api\/profile$`,
      },
      {
        kind: "protected",
        method: "PUT",
        pattern: String.raw`^\/api\/profile\/password$`,
      },
      { kind: "protected", method: "GET", pattern: String.raw`^\/api\/users$` },
      {
        kind: "protected",
        method: "POST",
        pattern: String.raw`^\/api\/users\/invitations$`,
      },
      {
        kind: "protected",
        method: "POST",
        pattern: String.raw`^\/api\/users\/([^/]+)\/invitation$`,
      },
      {
        kind: "protected",
        method: "GET",
        pattern: String.raw`^\/api\/users\/([^/]+)$`,
      },
      {
        kind: "protected",
        method: "PUT",
        pattern: String.raw`^\/api\/users\/([^/]+)$`,
      },
      {
        kind: "protected",
        method: "GET",
        pattern: String.raw`^\/api\/permission-scopes$`,
      },
      { kind: "protected", method: "GET", pattern: String.raw`^\/api\/roles$` },
      {
        kind: "protected",
        method: "POST",
        pattern: String.raw`^\/api\/roles$`,
      },
      {
        kind: "protected",
        method: "PUT",
        pattern: String.raw`^\/api\/roles\/([^/]+)$`,
      },
      {
        kind: "protected",
        method: "DELETE",
        pattern: String.raw`^\/api\/roles\/([^/]+)$`,
      },
      {
        kind: "protected",
        method: "GET",
        pattern: String.raw`^\/api\/customers$`,
      },
      {
        kind: "protected",
        method: "POST",
        pattern: String.raw`^\/api\/customers$`,
      },
      {
        kind: "protected",
        method: "GET",
        pattern: String.raw`^\/api\/customers\/([^/]+)$`,
      },
      {
        kind: "protected",
        method: "PUT",
        pattern: String.raw`^\/api\/customers\/([^/]+)$`,
      },
      {
        kind: "protected",
        method: "POST",
        pattern: String.raw`^\/api\/customers\/([^/]+)\/systems$`,
      },
      {
        kind: "protected",
        method: "PUT",
        pattern: String.raw`^\/api\/customers\/([^/]+)\/systems\/([^/]+)$`,
      },
      {
        kind: "protected",
        method: "GET",
        pattern: String.raw`^\/api\/customer-systems$`,
      },
      {
        kind: "protected",
        method: "GET",
        pattern: String.raw`^\/api\/documents$`,
      },
      {
        kind: "protected",
        method: "GET",
        pattern: String.raw`^\/api\/documents\/([^/]+)$`,
      },
      {
        kind: "protected",
        method: "PUT",
        pattern: String.raw`^\/api\/documents\/([^/]+)\/customer-systems$`,
      },
      {
        kind: "protected",
        method: "POST",
        pattern: String.raw`^\/api\/documents$`,
      },
      {
        kind: "protected",
        method: "GET",
        pattern: String.raw`^\/api\/change-requests$`,
      },
      {
        kind: "protected",
        method: "POST",
        pattern: String.raw`^\/api\/change-requests$`,
      },
      {
        kind: "protected",
        method: "POST",
        pattern: String.raw`^\/api\/change-requests\/([^/]+)\/draft$`,
      },
      {
        kind: "protected",
        method: "PUT",
        pattern: String.raw`^\/api\/change-requests\/([^/]+)\/assignee$`,
      },
      {
        kind: "protected",
        method: "GET",
        pattern: String.raw`^\/api\/change-request-assignees$`,
      },
      {
        kind: "protected",
        method: "PUT",
        pattern: String.raw`^\/api\/change-requests\/([^/]+)\/items\/([^/]+)$`,
      },
      {
        kind: "protected",
        method: "PUT",
        pattern: String.raw`^\/api\/change-requests\/([^/]+)\/items\/([^/]+)\/effort$`,
      },
      {
        kind: "protected",
        method: "PUT",
        pattern: String.raw`^\/api\/change-requests\/([^/]+)\/items\/([^/]+)\/review$`,
      },
      {
        kind: "protected",
        method: "GET",
        pattern: String.raw`^\/api\/change-requests\/([^/]+)\/output$`,
      },
      {
        kind: "protected",
        method: "GET",
        pattern: String.raw`^\/api\/change-requests\/([^/]+)$`,
      },
      {
        kind: "protected",
        method: "GET",
        pattern: String.raw`^\/api\/organizations$`,
      },
      {
        kind: "protected",
        method: "POST",
        pattern: String.raw`^\/api\/organizations$`,
      },
      {
        kind: "protected",
        method: "PUT",
        pattern: String.raw`^\/api\/organizations\/([^/]+)$`,
      },
      {
        kind: "protected",
        method: "DELETE",
        pattern: String.raw`^\/api\/organizations\/([^/]+)$`,
      },
      {
        kind: "protected",
        method: "POST",
        pattern: String.raw`^\/api\/imports\/(organizations|users)$`,
      },
      {
        kind: "protected",
        method: "GET",
        pattern: String.raw`^\/api\/notifications$`,
      },
      {
        kind: "protected",
        method: "PUT",
        pattern: String.raw`^\/api\/notifications\/([^/]+)\/read$`,
      },
      {
        kind: "protected",
        method: "GET",
        pattern: String.raw`^\/api\/settings$`,
      },
      {
        kind: "protected",
        method: "PUT",
        pattern: String.raw`^\/api\/settings$`,
      },
      {
        kind: "protected",
        method: "GET",
        pattern: String.raw`^\/api\/admin\/tenants$`,
      },
      {
        kind: "protected",
        method: "POST",
        pattern: String.raw`^\/api\/admin\/tenants$`,
      },
      {
        kind: "protected",
        method: "PUT",
        pattern: String.raw`^\/api\/admin\/tenants\/([^/]+)\/status$`,
      },
    ]);
  });
});
