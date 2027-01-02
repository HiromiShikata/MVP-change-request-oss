import type { Actor } from "../../../domain/entity/actor";
import { DomainError } from "../../../domain/entity/domainError";
import { USER_STATUSES } from "../../../domain/entity/user";
import {
  changeRequestAddItem,
  changeRequestAssign,
  changeRequestAssignees,
  changeRequestCreate,
  changeRequestDraftRequest,
  changeRequestEditItem,
  changeRequestEffort,
  changeRequestGet,
  changeRequestList,
  changeRequestOutput,
  changeRequestReview,
} from "../../../domain/usecase/changeRequestUseCase";
import {
  customerCreate,
  customerGet,
  customerList,
  customerUpdate,
  systemCreate,
  systemList,
  systemUpdate,
} from "../../../domain/usecase/customerUseCase";
import type { Dependencies } from "../../../domain/usecase/dependencies";
import {
  documentCreate,
  documentGet,
  documentList,
  documentRelink,
  documentSetStopped,
} from "../../../domain/usecase/documentUseCase";
import { fileImportCreate } from "../../../domain/usecase/fileImportUseCase";
import {
  organizationCreate,
  organizationDelete,
  organizationList,
  organizationUpdate,
} from "../../../domain/usecase/organizationUseCase";
import { profileUpdate } from "../../../domain/usecase/profileUseCase";
import {
  permissionScopeList,
  roleCreate,
  roleDelete,
  roleList,
  roleUpdate,
} from "../../../domain/usecase/roleUseCase";
import {
  sessionCreate,
  sessionDelete,
  sessionFind,
} from "../../../domain/usecase/sessionUseCase";
import {
  tenantCreate,
  tenantList,
  tenantSettingsGet,
  tenantSettingsUpdate,
  tenantStatusUpdate,
} from "../../../domain/usecase/tenantUseCase";
import {
  userInvitationAccept,
  userInvitationFind,
} from "../../../domain/usecase/userInvitationUseCase";
import {
  userNotificationList,
  userNotificationRead,
} from "../../../domain/usecase/userNotificationUseCase";
import {
  userPasswordChange,
  userPasswordResetConfirm,
  userPasswordResetRequest,
} from "../../../domain/usecase/userPasswordUseCase";
import {
  userGet,
  userInvitationResend,
  userInvite,
  userList,
  userUpdate,
} from "../../../domain/usecase/userUseCase";
import {
  requestBodyBoolean,
  requestBodyChoice,
  requestBodyFile,
  requestBodyNullableNumber,
  requestBodyNullableString,
  requestBodyRead,
  requestBodyString,
  requestBodyStringList,
} from "./requestBody";
import { responseEmpty, responseJson } from "./response";
import {
  sessionCookieClear,
  sessionCookieRead,
  sessionCookieWrite,
} from "./sessionCookie";

export type RouteContext = {
  request: Request;
  url: URL;
  dependencies: Dependencies;
  secureCookie: boolean;
  parameters: string[];
};

type PublicRoute = {
  method: string;
  pattern: RegExp;
  public: (context: RouteContext) => Promise<Response>;
};

type ProtectedRoute = {
  method: string;
  pattern: RegExp;
  handle: (context: RouteContext, actor: Actor) => Promise<Response>;
};

function parameter(context: RouteContext, index = 0): string {
  return context.parameters[index] ?? "";
}

function pageNumber(
  url: URL,
  key: string,
  fallback: number,
  maximum: number,
): number {
  const raw = url.searchParams.get(key);
  if (raw === null) {
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0 || value > maximum) {
    throw new DomainError("invalid", `${key} が不正です`);
  }
  return value;
}

function userInput(body: Record<string, unknown>) {
  return {
    name: requestBodyString(body, "name"),
    status: requestBodyChoice(body, "status", USER_STATUSES),
    roleIds: requestBodyStringList(body, "roleIds"),
    organizationIds: requestBodyStringList(body, "organizationIds"),
    viewableOrganizationIds: requestBodyStringList(
      body,
      "viewableOrganizationIds",
    ),
  };
}

function roleInput(body: Record<string, unknown>) {
  return {
    name: requestBodyString(body, "name"),
    permissionCodes: requestBodyStringList(body, "permissionCodes"),
    customerIds: requestBodyStringList(body, "customerIds"),
  };
}

function organizationInput(body: Record<string, unknown>) {
  return {
    name: requestBodyString(body, "name"),
    code: requestBodyString(body, "code"),
  };
}

const PUBLIC_ROUTES: PublicRoute[] = [
  {
    method: "GET",
    pattern: /^\/api\/health$/,
    public: async () => responseJson({ status: "ok" }),
  },
  {
    method: "POST",
    pattern: /^\/api\/auth\/login$/,
    public: async ({ request, dependencies, secureCookie }) => {
      const body = await requestBodyRead(request);
      const issued = await sessionCreate(
        dependencies,
        requestBodyString(body, "email"),
        requestBodyString(body, "password"),
      );
      return responseJson(issued.actor, 200, {
        "set-cookie": sessionCookieWrite(issued.token, secureCookie),
      });
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/auth\/password-reset$/,
    public: async ({ request, dependencies }) => {
      const body = await requestBodyRead(request);
      await userPasswordResetRequest(
        dependencies,
        requestBodyString(body, "email"),
      );
      return responseEmpty(202);
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/auth\/password-reset\/confirm$/,
    public: async ({ request, dependencies }) => {
      const body = await requestBodyRead(request);
      await userPasswordResetConfirm(
        dependencies,
        requestBodyString(body, "token"),
        requestBodyString(body, "password"),
      );
      return responseEmpty();
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/invitations\/([^/]+)$/,
    public: async (context) => {
      const invitation = await userInvitationFind(
        context.dependencies,
        parameter(context),
      );
      return responseJson({
        email: invitation.email,
        name: invitation.name,
        tenantName: invitation.tenantName,
      });
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/invitations\/([^/]+)\/accept$/,
    public: async (context) => {
      const body = await requestBodyRead(context.request);
      const issued = await userInvitationAccept(
        context.dependencies,
        parameter(context),
        {
          name: requestBodyString(body, "name"),
          password: requestBodyString(body, "password"),
          agreedToPrivacyPolicy: body.agreedToPrivacyPolicy === true,
        },
      );
      return responseJson(issued.actor, 200, {
        "set-cookie": sessionCookieWrite(issued.token, context.secureCookie),
      });
    },
  },
];

const PROTECTED_ROUTES: ProtectedRoute[] = [
  {
    method: "POST",
    pattern: /^\/api\/auth\/logout$/,
    handle: async ({ request, dependencies, secureCookie }) => {
      await sessionDelete(dependencies, sessionCookieRead(request) ?? "");
      return responseEmpty(204, {
        "set-cookie": sessionCookieClear(secureCookie),
      });
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/auth\/session$/,
    handle: async (_, actor) => responseJson(actor),
  },
  {
    method: "PUT",
    pattern: /^\/api\/profile$/,
    handle: async ({ request, dependencies }, actor) => {
      const body = await requestBodyRead(request);
      return responseJson(
        await profileUpdate(
          dependencies,
          actor,
          requestBodyString(body, "name"),
        ),
      );
    },
  },
  {
    method: "PUT",
    pattern: /^\/api\/profile\/password$/,
    handle: async ({ request, dependencies }, actor) => {
      const body = await requestBodyRead(request);
      await userPasswordChange(
        dependencies,
        actor,
        requestBodyString(body, "currentPassword"),
        requestBodyString(body, "newPassword"),
      );
      return responseEmpty();
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/users$/,
    handle: async ({ dependencies, url }, actor) =>
      responseJson(
        await userList(
          dependencies,
          actor,
          pageNumber(url, "limit", 50, 200),
          pageNumber(url, "offset", 0, Number.MAX_SAFE_INTEGER),
        ),
      ),
  },
  {
    method: "POST",
    pattern: /^\/api\/users\/invitations$/,
    handle: async ({ request, dependencies }, actor) => {
      const body = await requestBodyRead(request);
      const user = await userInvite(dependencies, actor, {
        email: requestBodyString(body, "email"),
        name: requestBodyString(body, "name"),
        roleIds: requestBodyStringList(body, "roleIds"),
        organizationIds: requestBodyStringList(body, "organizationIds"),
      });
      return responseJson(user, 201);
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/users\/([^/]+)\/invitation$/,
    handle: async (context, actor) => {
      await userInvitationResend(
        context.dependencies,
        actor,
        parameter(context),
      );
      return responseEmpty();
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/users\/([^/]+)$/,
    handle: async (context, actor) =>
      responseJson(
        await userGet(context.dependencies, actor, parameter(context)),
      ),
  },
  {
    method: "PUT",
    pattern: /^\/api\/users\/([^/]+)$/,
    handle: async (context, actor) => {
      const body = await requestBodyRead(context.request);
      return responseJson(
        await userUpdate(
          context.dependencies,
          actor,
          parameter(context),
          userInput(body),
        ),
      );
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/permission-scopes$/,
    handle: async ({ dependencies }, actor) =>
      responseJson({
        items: await permissionScopeList(dependencies, actor),
      }),
  },
  {
    method: "GET",
    pattern: /^\/api\/roles$/,
    handle: async ({ dependencies }, actor) =>
      responseJson({ items: await roleList(dependencies, actor) }),
  },
  {
    method: "POST",
    pattern: /^\/api\/roles$/,
    handle: async ({ request, dependencies }, actor) => {
      const body = await requestBodyRead(request);
      return responseJson(
        await roleCreate(dependencies, actor, roleInput(body)),
        201,
      );
    },
  },
  {
    method: "PUT",
    pattern: /^\/api\/roles\/([^/]+)$/,
    handle: async (context, actor) => {
      const body = await requestBodyRead(context.request);
      return responseJson(
        await roleUpdate(
          context.dependencies,
          actor,
          parameter(context),
          roleInput(body),
        ),
      );
    },
  },
  {
    method: "DELETE",
    pattern: /^\/api\/roles\/([^/]+)$/,
    handle: async (context, actor) => {
      await roleDelete(context.dependencies, actor, parameter(context));
      return responseEmpty();
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/customers$/,
    handle: async ({ dependencies }, actor) =>
      responseJson({ items: await customerList(dependencies, actor) }),
  },
  {
    method: "POST",
    pattern: /^\/api\/customers$/,
    handle: async ({ request, dependencies }, actor) => {
      const body = await requestBodyRead(request);
      return responseJson(
        await customerCreate(dependencies, actor, {
          name: requestBodyString(body, "name"),
          status:
            body.status === undefined
              ? undefined
              : requestBodyChoice(body, "status", [
                  "active",
                  "inactive",
                ] as const),
        }),
        201,
      );
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/customers\/([^/]+)$/,
    handle: async (context, actor) =>
      responseJson(
        await customerGet(context.dependencies, actor, parameter(context)),
      ),
  },
  {
    method: "PUT",
    pattern: /^\/api\/customers\/([^/]+)$/,
    handle: async (context, actor) => {
      const body = await requestBodyRead(context.request);
      return responseJson(
        await customerUpdate(context.dependencies, actor, parameter(context), {
          name: requestBodyString(body, "name"),
          status: requestBodyChoice(body, "status", [
            "active",
            "inactive",
          ] as const),
        }),
      );
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/customers\/([^/]+)\/systems$/,
    handle: async (context, actor) => {
      const body = await requestBodyRead(context.request);
      return responseJson(
        await systemCreate(context.dependencies, actor, parameter(context), {
          name: requestBodyString(body, "name"),
          product: requestBodyNullableString(body, "product"),
          version: requestBodyNullableString(body, "version"),
        }),
        201,
      );
    },
  },
  {
    method: "PUT",
    pattern: /^\/api\/customers\/([^/]+)\/systems\/([^/]+)$/,
    handle: async (context, actor) => {
      const body = await requestBodyRead(context.request);
      return responseJson(
        await systemUpdate(context.dependencies, actor, parameter(context, 1), {
          name: requestBodyString(body, "name"),
          product: requestBodyNullableString(body, "product"),
          version: requestBodyNullableString(body, "version"),
        }),
      );
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/customer-systems$/,
    handle: async ({ dependencies }, actor) =>
      responseJson({ items: await systemList(dependencies, actor) }),
  },
  {
    method: "GET",
    pattern: /^\/api\/documents$/,
    handle: async ({ dependencies }, actor) =>
      responseJson(await documentList(dependencies, actor)),
  },
  {
    method: "GET",
    pattern: /^\/api\/documents\/([^/]+)$/,
    handle: async (context, actor) =>
      responseJson(
        await documentGet(context.dependencies, actor, parameter(context)),
      ),
  },
  {
    method: "PUT",
    pattern: /^\/api\/documents\/([^/]+)\/stopped$/,
    handle: async (context, actor) => {
      const body = await requestBodyRead(context.request);
      return responseJson(
        await documentSetStopped(
          context.dependencies,
          actor,
          parameter(context),
          requestBodyBoolean(body, "stopped"),
        ),
      );
    },
  },
  {
    method: "PUT",
    pattern: /^\/api\/documents\/([^/]+)\/customer-systems$/,
    handle: async (context, actor) => {
      await documentGet(context.dependencies, actor, parameter(context));
      const body = await requestBodyRead(context.request);
      return responseJson(
        await documentRelink(
          context.dependencies,
          actor,
          parameter(context),
          requestBodyStringList(body, "customerSystemIds"),
        ),
      );
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/documents$/,
    handle: async (context, actor) => {
      await documentList(context.dependencies, actor);
      const form = await context.request.formData();
      const file = form.get("file");
      if (!(file instanceof File))
        throw new DomainError("invalid", "ファイルを指定してください");
      const ids = form
        .getAll("customerSystemIds")
        .filter((v): v is string => typeof v === "string");
      const result = await documentCreate(context.dependencies, actor, {
        bytes: new Uint8Array(await file.arrayBuffer()),
        fileName: file.name,
        title: String(form.get("title") ?? ""),
        kind: String(form.get("kind") ?? "") as
          | "specification"
          | "change_record"
          | "public_notice",
        sourceUrl: String(form.get("sourceUrl") ?? "") || null,
        customerSystemIds: ids,
      });
      return responseJson(result, "duplicate" in result ? 200 : 201);
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/change-requests$/,
    handle: async ({ dependencies }, actor) =>
      responseJson(await changeRequestList(dependencies, actor)),
  },
  {
    method: "POST",
    pattern: /^\/api\/change-requests$/,
    handle: async ({ request, dependencies }, actor) => {
      await changeRequestList(dependencies, actor);
      const body = await requestBodyRead(request);
      return responseJson(
        await changeRequestCreate(dependencies, actor, {
          title: requestBodyString(body, "title"),
          body: requestBodyString(body, "body"),
          receivedOn: requestBodyString(body, "receivedOn"),
          customerSystemId:
            body.customerSystemId === null
              ? null
              : requestBodyString(body, "customerSystemId"),
          assignedUserId:
            body.assignedUserId === null
              ? null
              : requestBodyString(body, "assignedUserId"),
        }),
        201,
      );
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/change-requests\/([^/]+)\/draft$/,
    handle: async (context, actor) => {
      await changeRequestDraftRequest(
        context.dependencies,
        actor,
        parameter(context),
      );
      return responseEmpty(202);
    },
  },
  {
    method: "PUT",
    pattern: /^\/api\/change-requests\/([^/]+)\/assignee$/,
    handle: async (context, actor) => {
      await changeRequestGet(context.dependencies, actor, parameter(context));
      const body = await requestBodyRead(context.request);
      return responseJson(
        await changeRequestAssign(
          context.dependencies,
          actor,
          parameter(context),
          body.assignedUserId === null
            ? null
            : requestBodyString(body, "assignedUserId"),
        ),
      );
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/change-request-assignees$/,
    handle: async ({ dependencies }, actor) =>
      responseJson(await changeRequestAssignees(dependencies, actor)),
  },
  {
    method: "POST",
    pattern: /^\/api\/change-requests\/([^/]+)\/items$/,
    handle: async (context, actor) => {
      const body = await requestBodyRead(context.request);
      return responseJson(
        await changeRequestAddItem(
          context.dependencies,
          actor,
          parameter(context),
          {
            category: requestBodyString(body, "category"),
            content: requestBodyString(body, "content"),
          },
        ),
        201,
      );
    },
  },
  {
    method: "PUT",
    pattern: /^\/api\/change-requests\/([^/]+)\/items\/([^/]+)$/,
    handle: async (context, actor) => {
      await changeRequestGet(context.dependencies, actor, parameter(context));
      const body = await requestBodyRead(context.request);
      return responseJson(
        await changeRequestEditItem(
          context.dependencies,
          actor,
          parameter(context),
          parameter(context, 1),
          requestBodyString(body, "content"),
        ),
      );
    },
  },
  {
    method: "PUT",
    pattern: /^\/api\/change-requests\/([^/]+)\/items\/([^/]+)\/effort$/,
    handle: async (context, actor) => {
      await changeRequestGet(context.dependencies, actor, parameter(context));
      const body = await requestBodyRead(context.request);
      return responseJson(
        await changeRequestEffort(
          context.dependencies,
          actor,
          parameter(context),
          parameter(context, 1),
          requestBodyNullableNumber(body, "effortDays"),
        ),
      );
    },
  },
  {
    method: "PUT",
    pattern: /^\/api\/change-requests\/([^/]+)\/items\/([^/]+)\/review$/,
    handle: async (context, actor) => {
      await changeRequestGet(context.dependencies, actor, parameter(context));
      const body = await requestBodyRead(context.request);
      if (body.reviewStatus !== "confirmed")
        throw new DomainError("invalid", "確認状態が不正です");
      return responseJson(
        await changeRequestReview(
          context.dependencies,
          actor,
          parameter(context),
          parameter(context, 1),
        ),
      );
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/change-requests\/([^/]+)\/output$/,
    handle: async (context, actor) =>
      new Response(
        await changeRequestOutput(
          context.dependencies,
          actor,
          parameter(context),
        ),
        {
          status: 200,
          headers: {
            "content-type": "text/markdown; charset=utf-8",
            "content-disposition": `attachment; filename="change-request-${parameter(context)}.md"`,
          },
        },
      ),
  },
  {
    method: "GET",
    pattern: /^\/api\/change-requests\/([^/]+)$/,
    handle: async (context, actor) =>
      responseJson(
        await changeRequestGet(context.dependencies, actor, parameter(context)),
      ),
  },
  {
    method: "GET",
    pattern: /^\/api\/organizations$/,
    handle: async ({ dependencies }, actor) =>
      responseJson({ items: await organizationList(dependencies, actor) }),
  },
  {
    method: "POST",
    pattern: /^\/api\/organizations$/,
    handle: async ({ request, dependencies }, actor) => {
      const body = await requestBodyRead(request);
      return responseJson(
        await organizationCreate(dependencies, actor, organizationInput(body)),
        201,
      );
    },
  },
  {
    method: "PUT",
    pattern: /^\/api\/organizations\/([^/]+)$/,
    handle: async (context, actor) => {
      const body = await requestBodyRead(context.request);
      return responseJson(
        await organizationUpdate(
          context.dependencies,
          actor,
          parameter(context),
          organizationInput(body),
        ),
      );
    },
  },
  {
    method: "DELETE",
    pattern: /^\/api\/organizations\/([^/]+)$/,
    handle: async (context, actor) => {
      await organizationDelete(context.dependencies, actor, parameter(context));
      return responseEmpty();
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/imports\/(organizations|users)$/,
    handle: async (context, actor) =>
      responseJson(
        await fileImportCreate(
          context.dependencies,
          actor,
          parameter(context) === "users" ? "users" : "organizations",
          await requestBodyFile(context.request),
        ),
      ),
  },
  {
    method: "GET",
    pattern: /^\/api\/notifications$/,
    handle: async ({ dependencies }, actor) =>
      responseJson(await userNotificationList(dependencies, actor)),
  },
  {
    method: "PUT",
    pattern: /^\/api\/notifications\/([^/]+)\/read$/,
    handle: async (context, actor) => {
      await userNotificationRead(
        context.dependencies,
        actor,
        parameter(context),
      );
      return responseEmpty();
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/settings$/,
    handle: async ({ dependencies }, actor) =>
      responseJson(await tenantSettingsGet(dependencies, actor)),
  },
  {
    method: "PUT",
    pattern: /^\/api\/settings$/,
    handle: async ({ request, dependencies }, actor) => {
      const body = await requestBodyRead(request);
      return responseJson(
        await tenantSettingsUpdate(dependencies, actor, {
          name: requestBodyString(body, "name"),
          aiModel: requestBodyNullableString(body, "aiModel"),
          monthlyUsageLimit: requestBodyNullableNumber(
            body,
            "monthlyUsageLimit",
          ),
        }),
      );
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/admin\/tenants$/,
    handle: async ({ dependencies }, actor) =>
      responseJson({ items: await tenantList(dependencies, actor) }),
  },
  {
    method: "POST",
    pattern: /^\/api\/admin\/tenants$/,
    handle: async ({ request, dependencies }, actor) => {
      const body = await requestBodyRead(request);
      return responseJson(
        await tenantCreate(dependencies, actor, {
          name: requestBodyString(body, "name"),
          ownerName: requestBodyString(body, "ownerName"),
          ownerEmail: requestBodyString(body, "ownerEmail"),
        }),
        201,
      );
    },
  },
  {
    method: "PUT",
    pattern: /^\/api\/admin\/tenants\/([^/]+)\/status$/,
    handle: async (context, actor) => {
      const body = await requestBodyRead(context.request);
      return responseJson(
        await tenantStatusUpdate(
          context.dependencies,
          actor,
          parameter(context),
          requestBodyChoice(body, "status", ["active", "suspended"] as const),
        ),
      );
    },
  },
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
