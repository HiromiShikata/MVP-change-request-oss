import { DomainError } from "./domainError";

export const ONE_LINE_TEXT_MAX_LENGTH = 200;
export const LONG_TEXT_MAX_LENGTH = 50000;

export function textLimitError(
  label: string,
  value: string,
  maxLength: number,
): string | null {
  return Array.from(value).length > maxLength
    ? `${label}は${maxLength}文字以内で入力してください`
    : null;
}

export function requireTextWithinLimit<T extends string | null>(
  label: string,
  value: T,
  maxLength: number,
): T {
  const message =
    value === null ? null : textLimitError(label, value, maxLength);
  if (message !== null) throw new DomainError("invalid", message);
  return value;
}
