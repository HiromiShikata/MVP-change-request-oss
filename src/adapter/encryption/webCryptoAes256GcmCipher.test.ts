import { describe, expect, it } from "vitest";

import { WebCryptoAes256GcmCipher } from "./webCryptoAes256GcmCipher";

const keyOne = btoa("0123456789abcdef0123456789abcdef");
const keyTwo = btoa("fedcba9876543210fedcba9876543210");

function cipherWith(
  activeKeyVersion: string,
  keysBase64ByVersion: Record<string, string>,
): WebCryptoAes256GcmCipher {
  return new WebCryptoAes256GcmCipher({
    activeKeyVersion,
    keysBase64ByVersion,
  });
}

function replaceCharacterAt(text: string, index: number): string {
  const replacement = text[index] === "A" ? "B" : "A";
  return text.slice(0, index) + replacement + text.slice(index + 1);
}

describe("WebCryptoAes256GcmCipher", () => {
  it("opens the value it sealed and produces a different value for each seal", async () => {
    const cipher = cipherWith("1", { "1": keyOne });
    const first = await cipher.seal("JBSWY3DPEHPK3PXP");
    const second = await cipher.seal("JBSWY3DPEHPK3PXP");

    expect(first).not.toEqual(second);
    expect(first.startsWith("1.")).toBe(true);
    expect(await cipher.open(first)).toBe("JBSWY3DPEHPK3PXP");
    expect(await cipher.open(second)).toBe("JBSWY3DPEHPK3PXP");
  });

  it("rejects a value whose ciphertext, nonce or key version was changed", async () => {
    const cipher = cipherWith("1", { "1": keyOne });
    const sealed = await cipher.seal("secret-value");
    const [version, nonce, ciphertext] = sealed.split(".") as [
      string,
      string,
      string,
    ];

    await expect(
      cipher.open(
        [version, nonce, replaceCharacterAt(ciphertext, 4)].join("."),
      ),
    ).rejects.toThrow("sealed value could not be opened");
    await expect(
      cipher.open(
        [version, replaceCharacterAt(nonce, 3), ciphertext].join("."),
      ),
    ).rejects.toThrow("sealed value could not be opened");
    await expect(
      cipher.open(["2", nonce, ciphertext].join(".")),
    ).rejects.toThrow("unknown encryption key version");
  });

  it("rejects a value sealed with another key of the same version", async () => {
    const sealed = await cipherWith("1", { "1": keyOne }).seal("secret-value");
    await expect(cipherWith("1", { "1": keyTwo }).open(sealed)).rejects.toThrow(
      "sealed value could not be opened",
    );
  });

  it("opens a value sealed under an older key version after the active key is replaced", async () => {
    const sealedWithVersionOne = await cipherWith("1", { "1": keyOne }).seal(
      "abc",
    );
    const rotated = cipherWith("2", { "1": keyOne, "2": keyTwo });

    expect(await rotated.open(sealedWithVersionOne)).toBe("abc");
    expect((await rotated.seal("abc")).startsWith("2.")).toBe(true);
  });

  it.each([
    ["no separators", "abc"],
    ["two parts", "1.AAAAAAAAAAAAAAAA"],
    ["four parts", "1.AAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA.AAAA"],
    [
      "non base64url nonce",
      "1.!!!!!!!!!!!!!!!!.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    ],
    ["nonce of the wrong length", "1.AAAA.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"],
    ["ciphertext shorter than the tag", "1.AAAAAAAAAAAAAAAA.AAAA"],
    [
      "key version with a separator character",
      "1+x.AAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    ],
  ])("rejects a malformed value (%s)", async (_label, malformed) => {
    const cipher = cipherWith("1", { "1": keyOne });
    await expect(cipher.open(malformed)).rejects.toThrow();
  });

  it.each([
    ["key that is not base64", "!!!", "1"],
    ["key of the wrong length", btoa("short"), "1"],
    ["key version with a dot", keyOne, "1.2"],
    ["active version without a key", keyOne, "2"],
  ])(
    "rejects a constructor argument (%s)",
    (_label, keyBase64, activeKeyVersion) => {
      expect(() => cipherWith(activeKeyVersion, { "1": keyBase64 })).toThrow();
    },
  );
});
