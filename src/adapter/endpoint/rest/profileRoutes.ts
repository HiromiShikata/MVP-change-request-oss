import { profileUpdate } from "../../../domain/usecase/profileUseCase";
import { requestBodyRead, requestBodyString } from "./requestBody";
import { responseJson } from "./response";
import type { ProtectedRoute } from "./routeTypes";

export const profileProtectedRoutes: ProtectedRoute[] = [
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
];
