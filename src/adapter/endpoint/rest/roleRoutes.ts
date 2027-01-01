import {
  permissionScopeList,
  roleCreate,
  roleDelete,
  roleList,
  roleUpdate,
} from "../../../domain/usecase/roleUseCase";
import {
  requestBodyRead,
  requestBodyString,
  requestBodyStringList,
} from "./requestBody";
import { responseEmpty, responseJson } from "./response";
import { type ProtectedRoute, parameter } from "./routeTypes";

function roleInput(body: Record<string, unknown>) {
  return {
    name: requestBodyString(body, "name"),
    permissionCodes: requestBodyStringList(body, "permissionCodes"),
    customerIds: requestBodyStringList(body, "customerIds"),
  };
}

export const roleProtectedRoutes: ProtectedRoute[] = [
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
];
