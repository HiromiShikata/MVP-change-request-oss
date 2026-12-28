import type {
  DomainError,
  DomainErrorKind,
} from "../../../domain/entity/domainError";

const STATUS: Record<DomainErrorKind, number> = {
  invalid: 400,
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  unavailable: 503,
};

export function responseJson(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store", ...headers },
  });
}

export function responseEmpty(
  status = 204,
  headers: Record<string, string> = {},
): Response {
  return new Response(null, {
    status,
    headers: { "cache-control": "no-store", ...headers },
  });
}

export function responseError(error: DomainError): Response {
  return responseJson(
    error.rows
      ? { error: error.message, rows: error.rows }
      : { error: error.message },
    STATUS[error.kind],
  );
}
