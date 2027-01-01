import {
  userInvitationAccept,
  userInvitationFind,
} from "../../../domain/usecase/userInvitationUseCase";
import { requestBodyRead, requestBodyString } from "./requestBody";
import { responseJson } from "./response";
import { type PublicRoute, parameter } from "./routeTypes";
import { sessionCookieWrite } from "./sessionCookie";

export const userInvitationPublicRoutes: PublicRoute[] = [
  {
    method: "GET",
    pattern: /^\/api\/invitations\/([^/]+)$/,
    public: async (context) => {
      const invitation = await userInvitationFind(
        context.dependencies,
        parameter(context),
      );
      return responseJson({
        email: invitation.email,
        name: invitation.name,
        tenantName: invitation.tenantName,
      });
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/invitations\/([^/]+)\/accept$/,
    public: async (context) => {
      const body = await requestBodyRead(context.request);
      const issued = await userInvitationAccept(
        context.dependencies,
        parameter(context),
        {
          name: requestBodyString(body, "name"),
          password: requestBodyString(body, "password"),
          agreedToPrivacyPolicy: body.agreedToPrivacyPolicy === true,
        },
      );
      return responseJson(issued.actor, 200, {
        "set-cookie": sessionCookieWrite(issued.token, context.secureCookie),
      });
    },
  },
];
