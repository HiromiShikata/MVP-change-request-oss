const digit = "[0-9０-９]+";
const effortPattern = new RegExp(`${digit}(?:人日|人月|日間|日|時間)`, "g");
const calendarPrefixPattern = new RegExp(`(?:${digit}年)?${digit}月$`);

export function statesEffort(quote: string): boolean {
  for (const match of quote.matchAll(effortPattern)) {
    if (
      /日間?$/.test(match[0]) &&
      calendarPrefixPattern.test(quote.slice(0, match.index))
    )
      continue;
    return true;
  }
  return false;
}

export function withoutEffortStatement(content: string): string {
  if (!statesEffort(content)) return content;

  const withoutParenthesisedEffort = content.replace(
    /（[^（）]*）|\([^()]*\)/g,
    (part) => (statesEffort(part.slice(1, -1)) ? "" : part),
  );
  return withoutParenthesisedEffort
    .split("。")
    .filter((sentence) => sentence && !statesEffort(sentence))
    .map((sentence) => `${sentence}。`)
    .join("");
}
