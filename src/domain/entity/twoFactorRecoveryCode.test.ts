import { describe, expect, it } from "vitest";

import {
  TWO_FACTOR_RECOVERY_CODE_COUNT,
  twoFactorRecoveryCodeHash,
  twoFactorRecoveryCodeNormalize,
  twoFactorRecoveryCodesGenerate,
} from "@/domain/entity/twoFactorRecoveryCode";

describe("twoFactorRecoveryCodesGenerate", () => {
  it("generates distinct codes in the XXXXX-XXXXX form from an unambiguous alphabet", () => {
    const codes = twoFactorRecoveryCodesGenerate();

    expect(codes).toHaveLength(TWO_FACTOR_RECOVERY_CODE_COUNT);
    expect(TWO_FACTOR_RECOVERY_CODE_COUNT).toBe(10);
    for (const code of codes) {
      expect(code).toMatch(
        /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{5}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{5}$/,
      );
    }
    expect(new Set(codes).size).toBe(codes.length);
  });
});

describe("twoFactorRecoveryCodeNormalize and twoFactorRecoveryCodeHash", () => {
  it.each([
    { input: "abcde-fghjk", normalized: "ABCDEFGHJK" },
    { input: " ABCDE FGHJK ", normalized: "ABCDEFGHJK" },
    { input: "ABCDEFGHJK", normalized: "ABCDEFGHJK" },
  ])("normalizes $input to $normalized", ({ input, normalized }) => {
    expect(twoFactorRecoveryCodeNormalize(input)).toBe(normalized);
  });

  it("hashes the normalized code, so every spelling of one code gives the same hash that is not the code", async () => {
    const hashOfDashed = await twoFactorRecoveryCodeHash("ABCDE-FGHJK");
    const hashOfLower = await twoFactorRecoveryCodeHash("abcde fghjk");

    expect(hashOfDashed).toMatch(/^[0-9a-f]{64}$/);
    expect(hashOfLower).toBe(hashOfDashed);
    expect(hashOfDashed).not.toContain("ABCDE");
    expect(await twoFactorRecoveryCodeHash("ABCDE-FGHJL")).not.toBe(
      hashOfDashed,
    );
  });
});
