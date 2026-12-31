import { afterEach, describe, expect, it, vi } from "vitest";

import { ResendMailer } from "./resendMailer";

describe("ResendMailer sign-up mails", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    {
      name: "confirmation",
      send: (mailer: ResendMailer) =>
        mailer.sendSignUpConfirmation(
          "visitor@example.test",
          "https://example.test/sign-up/confirm/t",
        ),
      expectedBody: {
        from: "noreply@example.test",
        to: "visitor@example.test",
        subject: "改修依頼管理への申込みの確認",
        text: "改修依頼管理への申込みを受け付けました。次の URL を開いてメールアドレスを確認してください（1 日間有効）。\nhttps://example.test/sign-up/confirm/t",
      },
    },
    {
      name: "already registered",
      send: (mailer: ResendMailer) =>
        mailer.sendSignUpAlreadyRegistered(
          "member@example.test",
          "https://example.test/login",
          "https://example.test/password-reset",
        ),
      expectedBody: {
        from: "noreply@example.test",
        to: "member@example.test",
        subject: "改修依頼管理への申込みについてのお知らせ",
        text: "このメールアドレスは改修依頼管理に登録済みです。\nログインする場合は次の URL を開いてください。\nhttps://example.test/login\nパスワードを忘れた場合は、次の URL からパスワードを再設定してください。\nhttps://example.test/password-reset",
      },
    },
  ])(
    "posts one Resend request with plain text only for the $name mail",
    async ({ send, expectedBody }) => {
      const fetchMock = vi.fn(async () => new Response(null, { status: 200 }));
      vi.stubGlobal("fetch", fetchMock);
      const mailer = new ResendMailer("api-key", "noreply@example.test");

      await send(mailer);

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [endpoint, init] = fetchMock.mock.calls[0] as unknown as [
        string,
        RequestInit,
      ];
      expect(endpoint).toBe("https://api.resend.com/emails");
      expect(init.method).toBe("POST");
      expect(JSON.parse(String(init.body))).toEqual(expectedBody);
    },
  );

  it("throws when Resend rejects a sign-up mail", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 500 })),
    );
    const mailer = new ResendMailer("api-key", "noreply@example.test");

    await expect(
      mailer.sendSignUpConfirmation(
        "visitor@example.test",
        "https://example.test/sign-up/confirm/t",
      ),
    ).rejects.toThrow("Resend send failed with status 500");
  });
});
