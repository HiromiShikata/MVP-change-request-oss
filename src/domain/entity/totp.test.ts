import { describe, expect, it } from "vitest";

import {
  base32Decode,
  base32Encode,
  TOTP_PERIOD_SECONDS,
  totpCodeAt,
  totpMatchStep,
  totpProvisioningUri,
  totpSecretGenerate,
  totpTimeStepAt,
} from "@/domain/entity/totp";

const RFC6238_SECRET_ASCII = "12345678901234567890";
const RFC6238_SECRET_BASE32 = base32Encode(
  new TextEncoder().encode(RFC6238_SECRET_ASCII),
);
const RFC6238_VECTORS: { unixSeconds: number; code: string }[] = [
  { unixSeconds: 59, code: "287082" },
  { unixSeconds: 1111111109, code: "081804" },
  { unixSeconds: 1111111111, code: "050471" },
  { unixSeconds: 1234567890, code: "005924" },
  { unixSeconds: 2000000000, code: "279037" },
  { unixSeconds: 20000000000, code: "353130" },
];

describe("TOTP (RFC 6238)", () => {
  it.each(RFC6238_VECTORS)(
    "produces the RFC 6238 SHA-1 code for time $unixSeconds",
    async ({ unixSeconds, code }) => {
      const timeStep = totpTimeStepAt(new Date(unixSeconds * 1000));

      expect(await totpCodeAt(RFC6238_SECRET_BASE32, timeStep)).toBe(code);
    },
  );

  it("uses a 30 second time step counted from the Unix epoch in UTC", () => {
    expect(TOTP_PERIOD_SECONDS).toBe(30);
    const table: { isoUtc: string; step: number }[] = [
      { isoUtc: "1970-01-01T00:00:00.000Z", step: 0 },
      { isoUtc: "1970-01-01T00:00:29.999Z", step: 0 },
      { isoUtc: "1970-01-01T00:00:30.000Z", step: 1 },
      { isoUtc: "1970-01-01T00:01:00.000Z", step: 2 },
    ];
    for (const row of table) {
      expect(totpTimeStepAt(new Date(row.isoUtc))).toBe(row.step);
    }
  });

  it("accepts the code of the current step and one step of drift either way only", async () => {
    const currentStep = totpTimeStepAt(new Date(1111111111 * 1000));
    const codeAt = async (step: number) =>
      totpCodeAt(RFC6238_SECRET_BASE32, step);
    const table: { step: number; code: string; expected: number | null }[] = [
      {
        step: currentStep - 1,
        code: await codeAt(currentStep - 1),
        expected: currentStep - 1,
      },
      {
        step: currentStep,
        code: await codeAt(currentStep),
        expected: currentStep,
      },
      {
        step: currentStep + 1,
        code: await codeAt(currentStep + 1),
        expected: currentStep + 1,
      },
      {
        step: currentStep + 2,
        code: await codeAt(currentStep + 2),
        expected: null,
      },
      {
        step: currentStep - 2,
        code: await codeAt(currentStep - 2),
        expected: null,
      },
      { step: currentStep, code: "000000", expected: null },
    ];
    for (const row of table) {
      expect(
        await totpMatchStep(RFC6238_SECRET_BASE32, row.code, currentStep),
      ).toBe(row.expected);
    }
  });
});

describe("base32", () => {
  it.each([
    {
      bytesText: "12345678901234567890",
      base32: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ",
    },
    { bytesText: "f", base32: "MY" },
    { bytesText: "fo", base32: "MZXQ" },
    { bytesText: "foo", base32: "MZXW6" },
  ])(
    "encodes $bytesText as RFC 4648 base32 without padding",
    ({ bytesText, base32 }) => {
      const bytes = new TextEncoder().encode(bytesText);

      expect(base32Encode(bytes)).toBe(base32);
      expect(Array.from(base32Decode(base32))).toEqual(Array.from(bytes));
    },
  );

  it("rejects characters outside the base32 alphabet", () => {
    expect(() => base32Decode("GEZ1")).toThrow();
  });
});

describe("totpSecretGenerate", () => {
  it("returns a 160-bit base32 secret and a different secret each time", () => {
    const first = totpSecretGenerate();
    const second = totpSecretGenerate();

    expect(first).toMatch(/^[A-Z2-7]{32}$/);
    expect(Array.from(base32Decode(first))).toHaveLength(20);
    expect(second).not.toBe(first);
  });
});

describe("totpProvisioningUri", () => {
  it("builds an otpauth URI with SHA1, 6 digits and a 30 second period", () => {
    const uri = totpProvisioningUri(
      "example-app",
      "user@example.com",
      RFC6238_SECRET_BASE32,
    );

    expect(uri).toBe(
      `otpauth://totp/example-app:user%40example.com?secret=${RFC6238_SECRET_BASE32}&issuer=example-app&algorithm=SHA1&digits=6&period=30`,
    );
  });
});
