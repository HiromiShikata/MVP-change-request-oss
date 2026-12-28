import { describe, expect, it } from "vitest";

import { hashPassword, verifyPassword } from "@/domain/password";

describe("password API", () => {
  it("hashes a password without returning the plaintext", async () => {
    const hash = await hashPassword("correct horse battery staple");

    expect(hash).not.toContain("correct horse battery staple");
    expect(await verifyPassword("correct horse battery staple", hash)).toBe(
      true,
    );
    expect(await verifyPassword("wrong password", hash)).toBe(false);
  });

  it("uses a distinct salted hash for repeated passwords", async () => {
    const firstHash = await hashPassword("same password");
    const secondHash = await hashPassword("same password");

    expect(secondHash).not.toBe(firstHash);
    expect(await verifyPassword("same password", firstHash)).toBe(true);
    expect(await verifyPassword("same password", secondHash)).toBe(true);
  });

  it("rejects malformed hashes", async () => {
    await expect(verifyPassword("password", "not-a-hash")).resolves.toBe(false);
  });
});
