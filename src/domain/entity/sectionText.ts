export function isCitableQuote(sectionBody: string, quote: string): boolean {
  const normalize = (text: string) => text.replace(/\s+/gu, " ").trim();
  const normalizedQuote = normalize(quote);
  return (
    normalizedQuote.length >= 15 &&
    !quote.trim().startsWith("#") &&
    normalize(sectionBody).includes(normalizedQuote)
  );
}
