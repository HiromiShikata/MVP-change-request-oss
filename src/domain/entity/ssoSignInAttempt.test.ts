import { describe, expect, it } from "vitest";
import {
  pkceCodeChallengeS256,
  pkceCodeVerifierGenerate,
} from "@/domain/entity/ssoSignInAttempt";

describe("pkceCodeChallengeS256", () => {
  it("matches RFC 7636 Appendix B", async () => {
    await expect(
      pkceCodeChallengeS256("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
    ).resolves.toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });
});

describe("pkceCodeVerifierGenerate", () => {
  it("generates a verifier of RFC 7636 length from the unreserved set", () => {
    const verifier = pkceCodeVerifierGenerate();

    expect(verifier.length).toBeGreaterThanOrEqual(43);
    expect(verifier.length).toBeLessThanOrEqual(128);
    expect(verifier).toMatch(/^[A-Za-z0-9._~-]+$/);
  });

  it("generates different verifiers on two calls", () => {
    expect(pkceCodeVerifierGenerate()).not.toBe(pkceCodeVerifierGenerate());
  });
});
