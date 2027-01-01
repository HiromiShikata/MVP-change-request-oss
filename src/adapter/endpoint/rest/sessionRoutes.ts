import {
  sessionCreate,
  sessionDelete,
} from "../../../domain/usecase/sessionUseCase";
import { requestBodyRead, requestBodyString } from "./requestBody";
import { responseEmpty, responseJson } from "./response";
import type { ProtectedRoute, PublicRoute } from "./routeTypes";
import {
  sessionCookieClear,
  sessionCookieRead,
  sessionCookieWrite,
} from "./sessionCookie";

export const sessionPublicRoutes: PublicRoute[] = [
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
];

export const sessionProtectedRoutes: ProtectedRoute[] = [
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
];
