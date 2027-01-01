import {
  tenantCreate,
  tenantList,
  tenantSettingsGet,
  tenantSettingsUpdate,
  tenantStatusUpdate,
} from "../../../domain/usecase/tenantUseCase";
import {
  requestBodyChoice,
  requestBodyNullableNumber,
  requestBodyNullableString,
  requestBodyRead,
  requestBodyString,
} from "./requestBody";
import { responseJson } from "./response";
import { type ProtectedRoute, parameter } from "./routeTypes";

export const tenantProtectedRoutes: ProtectedRoute[] = [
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
