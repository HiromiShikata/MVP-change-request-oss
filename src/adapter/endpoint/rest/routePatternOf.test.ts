import { describe, expect, it } from "vitest";

import { routePatternOf } from "@/adapter/endpoint/rest/router";

describe("routePatternOf", () => {
  it.each([
    { method: "GET", pathname: "/api/users", expected: "/api/users" },
    {
      method: "GET",
      pathname: "/api/users/user-a",
      expected: "/api/users/:id",
    },
    { method: "GET", pathname: "/api/unknown", expected: "unmatched" },
    { method: "TRACE", pathname: "/api/users", expected: "unmatched" },
  ])(
    "maps $method $pathname to $expected without the request values",
    ({ method, pathname, expected }) => {
      expect(routePatternOf(method, pathname)).toBe(expected);
    },
  );
});
