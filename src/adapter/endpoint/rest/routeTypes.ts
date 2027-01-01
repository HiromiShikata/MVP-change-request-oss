import type { Actor } from "../../../domain/entity/actor";
import type { Dependencies } from "../../../domain/usecase/dependencies";

export type RouteContext = {
  request: Request;
  url: URL;
  dependencies: Dependencies;
  secureCookie: boolean;
  parameters: string[];
};

export type PublicRoute = {
  method: string;
  pattern: RegExp;
  public: (context: RouteContext) => Promise<Response>;
};

export type ProtectedRoute = {
  method: string;
  pattern: RegExp;
  handle: (context: RouteContext, actor: Actor) => Promise<Response>;
};

export function parameter(context: RouteContext, index = 0): string {
  return context.parameters[index] ?? "";
}
