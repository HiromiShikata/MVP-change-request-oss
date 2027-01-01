import { fileImportCreate } from "../../../domain/usecase/fileImportUseCase";
import { requestBodyFile } from "./requestBody";
import { responseJson } from "./response";
import { type ProtectedRoute, parameter } from "./routeTypes";

export const fileImportProtectedRoutes: ProtectedRoute[] = [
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
];
