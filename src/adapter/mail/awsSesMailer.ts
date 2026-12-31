import type { Mailer } from "../../domain/usecase/adapter-interface/mailer";
import { sendAwsSesEmail } from "./awsSesEmailSender";
import type { SignUpMailSender } from "./signUpMailHandler";
import {
  renderSignUpAlreadyRegisteredMail,
  renderSignUpConfirmationMail,
} from "./signUpMailText";

export class AwsSesMailer implements Mailer, SignUpMailSender {
  constructor(
    private readonly region: string,
    private readonly accessKeyId: string,
    private readonly secretAccessKey: string,
    private readonly from: string,
  ) {}

  isAvailable(): boolean {
    return true;
  }

  sendSignUpConfirmation(to: string, confirmationUrl: string): Promise<void> {
    const mail = renderSignUpConfirmationMail(confirmationUrl);
    return this.send(to, mail.subject, mail.text);
  }

  sendSignUpAlreadyRegistered(
    to: string,
    signInUrl: string,
    passwordResetUrl: string,
  ): Promise<void> {
    const mail = renderSignUpAlreadyRegisteredMail(signInUrl, passwordResetUrl);
    return this.send(to, mail.subject, mail.text);
  }

  sendUserInvitation(to: string, url: string): Promise<void> {
    return this.send(
      to,
      "改修依頼管理への招待",
      `次の URL からアカウントを登録してください（7 日間有効）。\n${url}`,
    );
  }

  sendPasswordReset(to: string, url: string): Promise<void> {
    return this.send(
      to,
      "パスワードの再設定",
      `次の URL からパスワードを再設定してください（1 時間有効）。\n${url}`,
    );
  }

  sendDraftFailure(
    to: string,
    input: { changeRequestId: string; url: string },
  ): Promise<void> {
    return this.send(
      to,
      "改修依頼の下書き作成に失敗しました",
      `${input.changeRequestId}\n${input.url}`,
    );
  }

  private send(to: string, subject: string, text: string): Promise<void> {
    return sendAwsSesEmail(
      {
        region: this.region,
        accessKeyId: this.accessKeyId,
        secretAccessKey: this.secretAccessKey,
        from: this.from,
      },
      to,
      subject,
      text,
    );
  }
}
