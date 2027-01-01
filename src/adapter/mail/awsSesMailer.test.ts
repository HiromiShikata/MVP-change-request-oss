import { describe, expect, it, vi } from "vitest";

const sesFetch = vi.fn(async () => new Response(null, { status: 200 }));

vi.mock("aws4fetch", () => ({
  AwsClient: class {
    fetch = sesFetch;
  },
}));

import { AwsSesMailer } from "./awsSesMailer";

describe("AwsSesMailer", () => {
  it.each([
    [
      "invitation",
      "sendUserInvitation",
      "招待ユーザー",
      "https://example.test/invitations/token",
      "改修依頼管理への招待",
      "次の URL からアカウントを登録してください（7 日間有効）。\nhttps://example.test/invitations/token",
    ],
    [
      "password reset",
      "sendPasswordReset",
      "user@example.test",
      "https://example.test/password-reset/token",
      "パスワードの再設定",
      "次の URL からパスワードを再設定してください（1 時間有効）。\nhttps://example.test/password-reset/token",
    ],
  ] as const)(
    "sends one SES email for a %s mail with From, To, Subject and Body",
    async (_name, method, to, url, subject, text) => {
      sesFetch.mockClear();
      const mailer = new AwsSesMailer(
        "ap-northeast-1",
        "access-key",
        "secret-key",
        "noreply@example.test",
      );

      await mailer[method](to, url);

      expect(sesFetch).toHaveBeenCalledTimes(1);
      const [endpoint, init] = sesFetch.mock.calls[0];
      expect(endpoint).toBe(
        "https://email.ap-northeast-1.amazonaws.com/v2/email/outbound-emails",
      );
      expect(init).toMatchObject({ method: "POST" });
      expect(JSON.parse(String(init?.body))).toEqual({
        FromEmailAddress: "noreply@example.test",
        Destination: { ToAddresses: [to] },
        Content: {
          Simple: {
            Subject: { Data: subject },
            Body: { Text: { Data: text } },
          },
        },
      });
    },
  );
});

describe("AwsSesMailer sign-up mails", () => {
  it.each([
    {
      name: "confirmation",
      send: (mailer: AwsSesMailer) =>
        mailer.sendSignUpConfirmation(
          "visitor@example.test",
          "https://example.test/sign-up/confirm/t",
        ),
      to: "visitor@example.test",
      expectedSubject: "改修依頼管理への申込みの確認",
      expectedText:
        "改修依頼管理への申込みを受け付けました。次の URL を開いてメールアドレスを確認してください（1 日間有効）。\nhttps://example.test/sign-up/confirm/t",
    },
    {
      name: "already registered",
      send: (mailer: AwsSesMailer) =>
        mailer.sendSignUpAlreadyRegistered(
          "member@example.test",
          "https://example.test/login",
          "https://example.test/password-reset",
        ),
      to: "member@example.test",
      expectedSubject: "改修依頼管理への申込みについてのお知らせ",
      expectedText:
        "このメールアドレスは改修依頼管理に登録済みです。\nログインする場合は次の URL を開いてください。\nhttps://example.test/login\nパスワードを忘れた場合は、次の URL からパスワードを再設定してください。\nhttps://example.test/password-reset",
    },
  ])(
    "sends one plain-text SES email for the $name mail",
    async ({ send, to, expectedSubject, expectedText }) => {
      sesFetch.mockClear();
      const mailer = new AwsSesMailer(
        "ap-northeast-1",
        "access-key",
        "secret-key",
        "noreply@example.test",
      );

      await send(mailer);

      expect(sesFetch).toHaveBeenCalledTimes(1);
      const [, init] = sesFetch.mock.calls[0];
      expect(JSON.parse(String(init?.body))).toEqual({
        FromEmailAddress: "noreply@example.test",
        Destination: { ToAddresses: [to] },
        Content: {
          Simple: {
            Subject: { Data: expectedSubject },
            Body: { Text: { Data: expectedText } },
          },
        },
      });
    },
  );
});

describe("Worker mailer factory", () => {
  it("selects the SES adapter when SES configuration is present instead of Resend", async () => {
    const { dependenciesOf } = await import("../../worker/index");
    const dependencies = dependenciesOf(
      {
        DB: {} as D1Database,
        FILES: {} as R2Bucket,
        DRAFT_QUEUE: {} as Queue,
        AWS_SES_REGION: "ap-northeast-1",
        AWS_ACCESS_KEY_ID: "access-key",
        AWS_SECRET_ACCESS_KEY: "secret-key",
        MAIL_FROM: "noreply@example.test",
      } as never,
      "http://localhost",
    );

    expect(dependencies.mailer.constructor.name).toBe("AwsSesMailer");
  });
});
