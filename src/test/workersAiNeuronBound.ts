const INPUT_NEURONS_PER_TOKEN = 31818 / 1_000_000;
const OUTPUT_NEURONS_PER_TOKEN = 68182 / 1_000_000;
const DEFAULT_OUTPUT_TOKENS = 4000;

export function nextCallNeuronBound(input: unknown): number {
  const outputTokens =
    typeof input === "object" &&
    input !== null &&
    "max_tokens" in input &&
    typeof input.max_tokens === "number"
      ? input.max_tokens
      : DEFAULT_OUTPUT_TOKENS;
  return (
    JSON.stringify(input).length * INPUT_NEURONS_PER_TOKEN +
    outputTokens * OUTPUT_NEURONS_PER_TOKEN
  );
}
