import { DomainError } from "./domainError";

export const ONE_LINE_TEXT_MAX_LENGTH = 200;
export const LONG_TEXT_MAX_LENGTH = 50000;

export function requireTextWithinLimit<T extends string | null>(
  label: string,
  value: T,
  maxLength: number,
): T {
  if (value !== null && Array.from(value).length > maxLength)
    throw new DomainError(
      "invalid",
      `${label}は${maxLength}文字以内で入力してください`,
    );
  return value;
}
