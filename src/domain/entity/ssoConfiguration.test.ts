import { describe, expect, it } from "vitest";
import {
  ssoEmailDomainAllowed,
  ssoIssuerParse,
} from "@/domain/entity/ssoConfiguration";

describe("ssoIssuerParse", () => {
  it.each([
    ["https://idp.example.com", true],
    ["https://login.example.co.jp/tenant-a", true],
    ["http://idp.example.com", false],
    ["https://localhost", false],
    ["https://intranet", false],
    ["https://10.0.0.1", false],
    ["https://[::1]", false],
    ["https://idp.example.com:8443", false],
    ["https://user:pw@idp.example.com", false],
    ["https://idp.example.com/?x=1", false],
    ["https://idp.example.com/#frag", false],
    ["https://metadata.internal", false],
    ["https://host.local", false],
    ["not a url", false],
  ])("accepts or rejects issuer %s", (issuer, valid) => {
    if (valid) {
      expect(ssoIssuerParse(issuer)).toBe(issuer);
    } else {
      expect(() => ssoIssuerParse(issuer)).toThrow();
    }
  });
});

describe("ssoEmailDomainAllowed", () => {
  it.each([
    ["a@Example.com", ["example.com"], true],
    ["a@sub.example.com", ["example.com"], false],
    ["a@example.com.evil.net", ["example.com"], false],
    ["missing-at", ["example.com"], false],
  ])("checks email domain %s", (email, allowedDomains, expected) => {
    expect(ssoEmailDomainAllowed(email, allowedDomains)).toBe(expected);
  });
});
