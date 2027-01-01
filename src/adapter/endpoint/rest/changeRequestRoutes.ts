import { DomainError } from "../../../domain/entity/domainError";
import {
  changeRequestAssign,
  changeRequestAssignees,
  changeRequestCreate,
  changeRequestDraftRequest,
  changeRequestEditItem,
  changeRequestEffort,
  changeRequestGet,
  changeRequestList,
  changeRequestOutput,
  changeRequestReview,
} from "../../../domain/usecase/changeRequestUseCase";
import {
  requestBodyNullableNumber,
  requestBodyRead,
  requestBodyString,
} from "./requestBody";
import { responseEmpty, responseJson } from "./response";
import { type ProtectedRoute, parameter } from "./routeTypes";

export const changeRequestProtectedRoutes: ProtectedRoute[] = [
  {
    method: "GET",
    pattern: /^\/api\/change-requests$/,
    handle: async ({ dependencies }, actor) =>
      responseJson(await changeRequestList(dependencies, actor)),
  },
  {
    method: "POST",
    pattern: /^\/api\/change-requests$/,
    handle: async ({ request, dependencies }, actor) => {
      await changeRequestList(dependencies, actor);
      const body = await requestBodyRead(request);
      return responseJson(
        await changeRequestCreate(dependencies, actor, {
          title: requestBodyString(body, "title"),
          body: requestBodyString(body, "body"),
          receivedOn: requestBodyString(body, "receivedOn"),
          customerSystemId:
            body.customerSystemId === null
              ? null
              : requestBodyString(body, "customerSystemId"),
          assignedUserId:
            body.assignedUserId === null
              ? null
              : requestBodyString(body, "assignedUserId"),
        }),
        201,
      );
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/change-requests\/([^/]+)\/draft$/,
    handle: async (context, actor) => {
      await changeRequestDraftRequest(
        context.dependencies,
        actor,
        parameter(context),
      );
      return responseEmpty(202);
    },
  },
  {
    method: "PUT",
    pattern: /^\/api\/change-requests\/([^/]+)\/assignee$/,
    handle: async (context, actor) => {
      await changeRequestGet(context.dependencies, actor, parameter(context));
      const body = await requestBodyRead(context.request);
      return responseJson(
        await changeRequestAssign(
          context.dependencies,
          actor,
          parameter(context),
          body.assignedUserId === null
            ? null
            : requestBodyString(body, "assignedUserId"),
        ),
      );
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/change-request-assignees$/,
    handle: async ({ dependencies }, actor) =>
      responseJson(await changeRequestAssignees(dependencies, actor)),
  },
  {
    method: "PUT",
    pattern: /^\/api\/change-requests\/([^/]+)\/items\/([^/]+)$/,
    handle: async (context, actor) => {
      await changeRequestGet(context.dependencies, actor, parameter(context));
      const body = await requestBodyRead(context.request);
      return responseJson(
        await changeRequestEditItem(
          context.dependencies,
          actor,
          parameter(context),
          parameter(context, 1),
          requestBodyString(body, "content"),
        ),
      );
    },
  },
  {
    method: "PUT",
    pattern: /^\/api\/change-requests\/([^/]+)\/items\/([^/]+)\/effort$/,
    handle: async (context, actor) => {
      await changeRequestGet(context.dependencies, actor, parameter(context));
      const body = await requestBodyRead(context.request);
      return responseJson(
        await changeRequestEffort(
          context.dependencies,
          actor,
          parameter(context),
          parameter(context, 1),
          requestBodyNullableNumber(body, "effortDays"),
        ),
      );
    },
  },
  {
    method: "PUT",
    pattern: /^\/api\/change-requests\/([^/]+)\/items\/([^/]+)\/review$/,
    handle: async (context, actor) => {
      await changeRequestGet(context.dependencies, actor, parameter(context));
      const body = await requestBodyRead(context.request);
      if (body.reviewStatus !== "confirmed")
        throw new DomainError("invalid", "確認状態が不正です");
      return responseJson(
        await changeRequestReview(
          context.dependencies,
          actor,
          parameter(context),
          parameter(context, 1),
        ),
      );
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/change-requests\/([^/]+)\/output$/,
    handle: async (context, actor) =>
      new Response(
        await changeRequestOutput(
          context.dependencies,
          actor,
          parameter(context),
        ),
        {
          status: 200,
          headers: {
            "content-type": "text/markdown; charset=utf-8",
            "content-disposition": `attachment; filename="change-request-${parameter(context)}.md"`,
          },
        },
      ),
  },
  {
    method: "GET",
    pattern: /^\/api\/change-requests\/([^/]+)$/,
    handle: async (context, actor) =>
      responseJson(
        await changeRequestGet(context.dependencies, actor, parameter(context)),
      ),
  },
];
