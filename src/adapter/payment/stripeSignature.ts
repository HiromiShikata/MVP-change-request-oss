export const STRIPE_WEBHOOK_TOLERANCE_SECONDS = 300;

export type StripeSignatureCheckInput = {
  payload: string;
  signatureHeader: string;
  secret: string;
  nowSeconds: number;
  toleranceSeconds: number;
};

export async function computeStripeSignature(
  payload: string,
  secret: string,
  timestampSeconds: number,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(`${timestampSeconds}.${payload}`),
  );
  return Array.from(new Uint8Array(mac), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export async function isValidStripeSignature(
  input: StripeSignatureCheckInput,
): Promise<boolean> {
  const parsed = parseStripeSignatureHeader(input.signatureHeader);
  if (parsed === null) return false;
  if (
    Math.abs(input.nowSeconds - parsed.timestampSeconds) >
    input.toleranceSeconds
  )
    return false;
  const expected = await computeStripeSignature(
    input.payload,
    input.secret,
    parsed.timestampSeconds,
  );
  let matched = false;
  for (const candidate of parsed.v1Signatures) {
    if (timingSafeEqualHex(candidate, expected)) matched = true;
  }
  return matched;
}

export function parseStripeSignatureHeader(
  header: string,
): { timestampSeconds: number; v1Signatures: string[] } | null {
  let timestampSeconds: number | null = null;
  const v1Signatures: string[] = [];
  for (const part of header.split(",")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    const name = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    if (name === "t" && /^\d+$/.test(value)) timestampSeconds = Number(value);
    if (name === "v1" && /^[0-9a-f]+$/.test(value)) v1Signatures.push(value);
  }
  if (timestampSeconds === null || v1Signatures.length === 0) return null;
  return { timestampSeconds, v1Signatures };
}

function timingSafeEqualHex(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index++) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}
