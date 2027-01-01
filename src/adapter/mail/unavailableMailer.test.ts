import { describe, expect, it } from "vitest";

import { UnavailableMailer } from "./unavailableMailer";

describe("UnavailableMailer sign-up mails", () => {
  it("rejects a sign-up confirmation because no mail delivery is configured", async () => {
    await expect(
      new UnavailableMailer().sendSignUpConfirmation(
        "visitor@example.test",
        "https://example.test/sign-up/confirm/t",
      ),
    ).rejects.toThrow("mail delivery is not configured");
  });

  it("rejects an already-registered mail because no mail delivery is configured", async () => {
    await expect(
      new UnavailableMailer().sendSignUpAlreadyRegistered(
        "member@example.test",
        "https://example.test/login",
        "https://example.test/password-reset",
      ),
    ).rejects.toThrow("mail delivery is not configured");
  });
});
