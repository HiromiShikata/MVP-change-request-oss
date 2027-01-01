import {
  organizationCreate,
  organizationDelete,
  organizationList,
  organizationUpdate,
} from "../../../domain/usecase/organizationUseCase";
import { requestBodyRead, requestBodyString } from "./requestBody";
import { responseEmpty, responseJson } from "./response";
import { type ProtectedRoute, parameter } from "./routeTypes";

function organizationInput(body: Record<string, unknown>) {
  return {
    name: requestBodyString(body, "name"),
    code: requestBodyString(body, "code"),
  };
}

export const organizationProtectedRoutes: ProtectedRoute[] = [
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
];
