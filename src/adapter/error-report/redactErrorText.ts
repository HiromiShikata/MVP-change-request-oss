const MAXIMUM_LENGTH = 300;

export function redactErrorText(
  text: string,
  secrets: readonly string[],
): string {
  let redacted = text;
  for (const secret of secrets) {
    if (secret.length > 0) {
      redacted = redacted.split(secret).join("[redacted]");
    }
  }
  const scrubbed = redacted
    .replace(/\p{Cc}/gu, " ")
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]")
    .replace(/(https?:\/\/[^\s"'<>]*?)[?#][^\s"'<>]*/g, "$1[query]")
    .replace(
      /(\b\w*(?:password|passwd|token|secret|cookie|authorization|session|code|key)\w*\s*[=:]\s*)[^\s,;&"'<>]+/gi,
      "$1[redacted]",
    )
    .replace(/[A-Za-z0-9_\-+=]{24,}/g, "[token]");
  return Array.from(scrubbed).slice(0, MAXIMUM_LENGTH).join("");
}
