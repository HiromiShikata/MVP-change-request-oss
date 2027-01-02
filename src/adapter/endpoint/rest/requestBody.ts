import { DomainError } from "../../../domain/entity/domainError";

export type RequestBody = Record<string, unknown>;

function invalid(): never {
  throw new DomainError("invalid", "入力内容を確認してください");
}

export async function requestBodyRead(request: Request): Promise<RequestBody> {
  const body: unknown = await request.json().catch(invalid);
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    invalid();
  }
  return body as RequestBody;
}

export function requestBodyString(body: RequestBody, key: string): string {
  const value = body[key];
  return typeof value === "string" ? value : invalid();
}

export function requestBodyBoolean(body: RequestBody, key: string): boolean {
  const value = body[key];
  return typeof value === "boolean" ? value : invalid();
}

export function requestBodyStringList(
  body: RequestBody,
  key: string,
): string[] {
  const value = body[key];
  return Array.isArray(value) && value.every((item) => typeof item === "string")
    ? value
    : invalid();
}

export function requestBodyChoice<T extends string>(
  body: RequestBody,
  key: string,
  choices: readonly T[],
): T {
  const value = requestBodyString(body, key);
  return choices.find((choice) => choice === value) ?? invalid();
}

export function requestBodyNullableString(
  body: RequestBody,
  key: string,
): string | null {
  return body[key] === null ? null : requestBodyString(body, key);
}

export function requestBodyNullableNumber(
  body: RequestBody,
  key: string,
): number | null {
  const value = body[key];
  if (value === null) {
    return null;
  }
  return typeof value === "number" ? value : invalid();
}

const IMPORT_FILE_MAXIMUM_BYTES = 1024 * 1024;

export async function requestBodyFile(
  request: Request,
): Promise<{ name: string; bytes: ArrayBuffer }> {
  const form = await request.formData().catch(invalid);
  const file = form.get("file") as File | string | null;
  if (file === null || typeof file === "string") {
    invalid();
  }
  if (file.size > IMPORT_FILE_MAXIMUM_BYTES) {
    throw new DomainError("invalid", "ファイルは 1MB 以下にしてください");
  }
  return { name: file.name, bytes: await file.arrayBuffer() };
}
