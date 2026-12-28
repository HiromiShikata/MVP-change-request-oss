export const TOTP_DIGITS = 6;
export const TOTP_PERIOD_SECONDS = 30;
export const TOTP_DRIFT_STEPS = 1;

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const SECRET_BYTE_LENGTH = 20;
const TWO_TO_THE_32 = 4294967296;
const TOTP_MODULUS = 1000000;

function base32Character(index: number): string {
  return BASE32_ALPHABET.charAt(index);
}

export function base32Encode(bytes: Uint8Array): string {
  let buffered = 0;
  let bitCount = 0;
  let output = "";
  for (const byte of bytes) {
    buffered = ((buffered << 8) | byte) & 0xffff;
    bitCount += 8;
    while (bitCount >= 5) {
      output += base32Character((buffered >>> (bitCount - 5)) & 31);
      bitCount -= 5;
    }
  }
  if (bitCount > 0) {
    output += base32Character((buffered << (5 - bitCount)) & 31);
  }
  return output;
}

export function base32Decode(text: string): Uint8Array {
  let buffered = 0;
  let bitCount = 0;
  const output: number[] = [];
  for (const character of text) {
    const index = BASE32_ALPHABET.indexOf(character);
    if (index < 0) {
      throw new Error(
        `base32 text has a character outside the alphabet: ${character}`,
      );
    }
    buffered = ((buffered << 5) | index) & 0xffff;
    bitCount += 5;
    if (bitCount >= 8) {
      output.push((buffered >>> (bitCount - 8)) & 0xff);
      bitCount -= 8;
    }
  }
  return Uint8Array.from(output);
}

export function totpSecretGenerate(): string {
  return base32Encode(
    crypto.getRandomValues(new Uint8Array(SECRET_BYTE_LENGTH)),
  );
}

export function totpTimeStepAt(now: Date): number {
  return Math.floor(now.getTime() / (TOTP_PERIOD_SECONDS * 1000));
}

export async function totpCodeAt(
  secretBase32: string,
  timeStep: number,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    base32Decode(secretBase32),
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"],
  );
  const counter = new Uint8Array(8);
  const view = new DataView(counter.buffer);
  view.setUint32(0, Math.floor(timeStep / TWO_TO_THE_32));
  view.setUint32(4, timeStep % TWO_TO_THE_32);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, counter));
  const offset = (mac[mac.length - 1] ?? 0) & 0x0f;
  const binary =
    (((mac[offset] ?? 0) & 0x7f) << 24) |
    (((mac[offset + 1] ?? 0) & 0xff) << 16) |
    (((mac[offset + 2] ?? 0) & 0xff) << 8) |
    ((mac[offset + 3] ?? 0) & 0xff);
  return String(binary % TOTP_MODULUS).padStart(TOTP_DIGITS, "0");
}

export async function totpMatchStep(
  secretBase32: string,
  code: string,
  currentTimeStep: number,
): Promise<number | null> {
  if (!/^[0-9]{6}$/.test(code)) {
    return null;
  }
  for (let drift = -TOTP_DRIFT_STEPS; drift <= TOTP_DRIFT_STEPS; drift += 1) {
    const timeStep = currentTimeStep + drift;
    if (timeStep < 0) {
      continue;
    }
    if ((await totpCodeAt(secretBase32, timeStep)) === code) {
      return timeStep;
    }
  }
  return null;
}

export function totpProvisioningUri(
  issuer: string,
  accountName: string,
  secretBase32: string,
): string {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(accountName)}`;
  return `otpauth://totp/${label}?secret=${secretBase32}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${TOTP_DIGITS}&period=${TOTP_PERIOD_SECONDS}`;
}
