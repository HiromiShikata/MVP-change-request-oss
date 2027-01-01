import { DomainError } from "../../../domain/entity/domainError";
import { USER_STATUSES } from "../../../domain/entity/user";
import {
  userGet,
  userInvitationResend,
  userInvite,
  userList,
  userUpdate,
} from "../../../domain/usecase/userUseCase";
import {
  requestBodyChoice,
  requestBodyRead,
  requestBodyString,
  requestBodyStringList,
} from "./requestBody";
import { responseEmpty, responseJson } from "./response";
import { type ProtectedRoute, parameter } from "./routeTypes";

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

export const userProtectedRoutes: ProtectedRoute[] = [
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
];
