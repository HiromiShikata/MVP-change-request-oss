import { SESSION_LIFETIME_MILLISECONDS } from "../../../domain/usecase/sessionUseCase";

export function sessionCookieRead(request: Request): string | null {
  const header = request.headers.get("cookie") ?? "";
  const match = header.match(/(?:^|;\s*)session=([^;]+)/);
  return match?.[1] ?? null;
}

export function sessionCookieWrite(token: string, secure: boolean): string {
  const maxAge = SESSION_LIFETIME_MILLISECONDS / 1000;
  return `session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
}

export function sessionCookieClear(secure: boolean): string {
  return `session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure ? "; Secure" : ""}`;
}
