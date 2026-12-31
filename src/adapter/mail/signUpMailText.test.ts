import { describe, expect, it } from "vitest";

import { signUpConfirmationUrlBuild } from "./signUpMailHandler";
import {
  renderSignUpAlreadyRegisteredMail,
  renderSignUpConfirmationMail,
} from "./signUpMailText";

describe("sign-up mail rendering", () => {
  it.each([
    {
      name: "confirmation mail states the URL and its one-day lifetime",
      render: () =>
        renderSignUpConfirmationMail("https://example.test/sign-up/confirm/t"),
      expected: {
        subject: "改修依頼管理への申込みの確認",
        text: "改修依頼管理への申込みを受け付けました。次の URL を開いてメールアドレスを確認してください（1 日間有効）。\nhttps://example.test/sign-up/confirm/t",
      },
    },
    {
      name: "already-registered mail points to sign-in and password reset without saying anyone applied",
      render: () =>
        renderSignUpAlreadyRegisteredMail(
          "https://example.test/login",
          "https://example.test/password-reset",
        ),
      expected: {
        subject: "改修依頼管理への申込みについてのお知らせ",
        text: "このメールアドレスは改修依頼管理に登録済みです。\nログインする場合は次の URL を開いてください。\nhttps://example.test/login\nパスワードを忘れた場合は、次の URL からパスワードを再設定してください。\nhttps://example.test/password-reset",
      },
    },
  ])("$name", ({ render, expected }) => {
    expect(render()).toEqual(expected);
  });

  it("renders a token carrying markup as an encoded URL, so the plain-text body holds no markup", () => {
    const url = signUpConfirmationUrlBuild(
      "https://example.test",
      '<img src=x onerror="alert(1)">',
    );
    const mail = renderSignUpConfirmationMail(url);

    expect(url).toBe(
      "https://example.test/sign-up/confirm/%3Cimg%20src%3Dx%20onerror%3D%22alert(1)%22%3E",
    );
    expect(mail.text.endsWith(url)).toBe(true);
    expect(mail.text).not.toMatch(/[<>"]/);
  });

  it("returns only subject and text, so no HTML body can be produced", () => {
    expect(
      Object.keys(
        renderSignUpAlreadyRegisteredMail(
          "https://example.test/login",
          "https://example.test/password-reset",
        ),
      ).sort(),
    ).toEqual(["subject", "text"]);
  });
});
