import {
  userNotificationList,
  userNotificationRead,
} from "../../../domain/usecase/userNotificationUseCase";
import { responseEmpty, responseJson } from "./response";
import { type ProtectedRoute, parameter } from "./routeTypes";

export const notificationProtectedRoutes: ProtectedRoute[] = [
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
];
