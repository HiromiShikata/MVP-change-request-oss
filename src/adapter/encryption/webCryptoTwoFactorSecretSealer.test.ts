import { describe, expect, it } from "vitest";

import { WebCryptoAes256GcmCipher } from "./webCryptoAes256GcmCipher";
import { WebCryptoTwoFactorSecretSealer } from "./webCryptoTwoFactorSecretSealer";

const keyOne = btoa("0123456789abcdef0123456789abcdef");
const keyTwo = btoa("fedcba9876543210fedcba9876543210");

function sealerWith(
  keysBase64ByVersion: Record<string, string>,
): WebCryptoTwoFactorSecretSealer {
  return new WebCryptoTwoFactorSecretSealer(
    new WebCryptoAes256GcmCipher({
      activeKeyVersion: "1",
      keysBase64ByVersion,
    }),
  );
}

describe("WebCryptoTwoFactorSecretSealer", () => {
  it("round-trips a base32 secret and never stores it in plaintext", async () => {
    const sealer = sealerWith({ "1": keyOne });
    const sealed = await sealer.seal("JBSWY3DPEHPK3PXP");

    expect(sealed.ciphertext).not.toContain("JBSWY3DPEHPK3PXP");
    expect(await sealer.open(sealed)).toBe("JBSWY3DPEHPK3PXP");
  });

  it.each([
    [
      "changed ciphertext",
      (ciphertext: string) => `${ciphertext.slice(0, -2)}AA`,
    ],
    ["malformed value", () => "not-a-sealed-value"],
    ["empty value", () => ""],
  ])("rejects a %s", async (_label, change) => {
    const sealer = sealerWith({ "1": keyOne });
    const sealed = await sealer.seal("JBSWY3DPEHPK3PXP");
    await expect(
      sealer.open({ ciphertext: change(sealed.ciphertext) }),
    ).rejects.toThrow();
  });

  it("rejects a value opened with the wrong key", async () => {
    const sealed = await sealerWith({ "1": keyOne }).seal("JBSWY3DPEHPK3PXP");
    await expect(sealerWith({ "1": keyTwo }).open(sealed)).rejects.toThrow(
      "sealed value could not be opened",
    );
  });
});
