import { responseJson } from "./response";
import type { PublicRoute } from "./routeTypes";

export const healthPublicRoutes: PublicRoute[] = [
  {
    method: "GET",
    pattern: /^\/api\/health$/,
    public: async () => responseJson({ status: "ok" }),
  },
];
