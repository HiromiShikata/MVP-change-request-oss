import { DomainError } from "../../../domain/entity/domainError";
import {
  documentCreate,
  documentGet,
  documentList,
  documentRelink,
} from "../../../domain/usecase/documentUseCase";
import { requestBodyRead, requestBodyStringList } from "./requestBody";
import { responseJson } from "./response";
import { type ProtectedRoute, parameter } from "./routeTypes";

export const documentProtectedRoutes: ProtectedRoute[] = [
  {
    method: "GET",
    pattern: /^\/api\/documents$/,
    handle: async ({ dependencies }, actor) =>
      responseJson(await documentList(dependencies, actor)),
  },
  {
    method: "GET",
    pattern: /^\/api\/documents\/([^/]+)$/,
    handle: async (context, actor) =>
      responseJson(
        await documentGet(context.dependencies, actor, parameter(context)),
      ),
  },
  {
    method: "PUT",
    pattern: /^\/api\/documents\/([^/]+)\/customer-systems$/,
    handle: async (context, actor) => {
      await documentGet(context.dependencies, actor, parameter(context));
      const body = await requestBodyRead(context.request);
      return responseJson(
        await documentRelink(
          context.dependencies,
          actor,
          parameter(context),
          requestBodyStringList(body, "customerSystemIds"),
        ),
      );
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/documents$/,
    handle: async (context, actor) => {
      await documentList(context.dependencies, actor);
      const form = await context.request.formData();
      const file = form.get("file");
      if (!(file instanceof File))
        throw new DomainError("invalid", "ファイルを指定してください");
      const ids = form
        .getAll("customerSystemIds")
        .filter((v): v is string => typeof v === "string");
      const result = await documentCreate(context.dependencies, actor, {
        bytes: new Uint8Array(await file.arrayBuffer()),
        fileName: file.name,
        title: String(form.get("title") ?? ""),
        kind: String(form.get("kind") ?? "") as
          | "specification"
          | "change_record"
          | "public_notice",
        sourceUrl: String(form.get("sourceUrl") ?? "") || null,
        customerSystemIds: ids,
      });
      return responseJson(result, "duplicate" in result ? 200 : 201);
    },
  },
];
