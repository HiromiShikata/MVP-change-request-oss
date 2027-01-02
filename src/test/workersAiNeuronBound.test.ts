import { describe, expect, it } from "vitest";

import { nextCallNeuronBound } from "./workersAiNeuronBound";

describe("nextCallNeuronBound", () => {
  it("counts one input token per character and the full output allowance", () => {
    const input = { max_tokens: 8000 };

    expect(nextCallNeuronBound(input)).toBeCloseTo(
      JSON.stringify(input).length * 0.031818 + 8000 * 0.068182,
      6,
    );
  });

  it("assumes the drafting output limit when the input names none", () => {
    expect(nextCallNeuronBound({})).toBeCloseTo(2 * 0.031818 + 272.728, 6);
  });
});
