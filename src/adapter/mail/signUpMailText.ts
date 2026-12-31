export type SignUpMailText = {
  subject: string;
  text: string;
};

export function renderSignUpConfirmationMail(
  confirmationUrl: string,
): SignUpMailText {
  return {
    subject: "改修依頼管理への申込みの確認",
    text: `改修依頼管理への申込みを受け付けました。次の URL を開いてメールアドレスを確認してください（1 日間有効）。\n${confirmationUrl}`,
  };
}

export function renderSignUpAlreadyRegisteredMail(
  signInUrl: string,
  passwordResetUrl: string,
): SignUpMailText {
  return {
    subject: "改修依頼管理への申込みについてのお知らせ",
    text: `このメールアドレスは改修依頼管理に登録済みです。\nログインする場合は次の URL を開いてください。\n${signInUrl}\nパスワードを忘れた場合は、次の URL からパスワードを再設定してください。\n${passwordResetUrl}`,
  };
}
