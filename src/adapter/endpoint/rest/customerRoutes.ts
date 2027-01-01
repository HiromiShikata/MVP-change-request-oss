import {
  customerCreate,
  customerGet,
  customerList,
  customerUpdate,
  systemCreate,
  systemList,
  systemUpdate,
} from "../../../domain/usecase/customerUseCase";
import {
  requestBodyChoice,
  requestBodyNullableString,
  requestBodyRead,
  requestBodyString,
} from "./requestBody";
import { responseJson } from "./response";
import { type ProtectedRoute, parameter } from "./routeTypes";

export const customerProtectedRoutes: ProtectedRoute[] = [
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
];
