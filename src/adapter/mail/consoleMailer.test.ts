import { afterEach, describe, expect, it, vi } from "vitest";

import { ConsoleMailer } from "./consoleMailer";

describe("ConsoleMailer sign-up mails", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("logs the confirmation URL for a sign-up confirmation", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);

    await new ConsoleMailer().sendSignUpConfirmation(
      "visitor@example.test",
      "https://example.test/sign-up/confirm/t",
    );

    expect(log.mock.calls).toEqual([
      [
        "[mail] to=visitor@example.test url=https://example.test/sign-up/confirm/t",
      ],
    ]);
  });

  it("logs both URLs for an already-registered mail", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);

    await new ConsoleMailer().sendSignUpAlreadyRegistered(
      "member@example.test",
      "https://example.test/login",
      "https://example.test/password-reset",
    );

    expect(log.mock.calls).toEqual([
      [
        "[mail] to=member@example.test signInUrl=https://example.test/login passwordResetUrl=https://example.test/password-reset",
      ],
    ]);
  });
});
