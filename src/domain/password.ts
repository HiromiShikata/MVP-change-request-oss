const ITERATIONS = 100000;
const encoder = new TextEncoder();
const encode = (value: Uint8Array): string =>
  btoa(String.fromCharCode(...value));
const decode = (value: string): Uint8Array =>
  Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: ITERATIONS, hash: "SHA-256" },
    key,
    256,
  );
  return `pbkdf2-sha256$${ITERATIONS}$${encode(salt)}$${encode(new Uint8Array(bits))}`;
}
export async function verifyPassword(
  password: string,
  storedHash: string,
): Promise<boolean> {
  try {
    const parts = storedHash.split("$");
    if (
      parts.length !== 4 ||
      parts[0] !== "pbkdf2-sha256" ||
      parts[1] !== String(ITERATIONS)
    )
      return false;
    const saltText = parts[2];
    const expectedText = parts[3];
    if (!saltText || !expectedText) return false;
    const salt = decode(saltText);
    const expected = decode(expectedText);
    if (salt.length !== 16 || expected.length !== 32) return false;
    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(password),
      "PBKDF2",
      false,
      ["deriveBits"],
    );
    const bits = new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: "PBKDF2", salt, iterations: ITERATIONS, hash: "SHA-256" },
        key,
        256,
      ),
    );
    let difference = bits.length ^ expected.length;
    for (let index = 0; index < bits.length; index += 1) {
      const bit = bits[index];
      const expectedBit = expected[index];
      if (bit === undefined || expectedBit === undefined) return false;
      difference |= bit ^ expectedBit;
    }
    return difference === 0;
  } catch {
    return false;
  }
}
