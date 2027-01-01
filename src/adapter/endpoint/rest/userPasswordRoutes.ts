import {
  userPasswordChange,
  userPasswordResetConfirm,
  userPasswordResetRequest,
} from "../../../domain/usecase/userPasswordUseCase";
import { requestBodyRead, requestBodyString } from "./requestBody";
import { responseEmpty } from "./response";
import type { ProtectedRoute, PublicRoute } from "./routeTypes";

export const userPasswordPublicRoutes: PublicRoute[] = [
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
];

export const userPasswordProtectedRoutes: ProtectedRoute[] = [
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
];
