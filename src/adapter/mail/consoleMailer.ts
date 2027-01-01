import type { Mailer } from "../../domain/usecase/adapter-interface/mailer";
import type { SignUpMailSender } from "./signUpMailHandler";

export class ConsoleMailer implements Mailer, SignUpMailSender {
  isAvailable(): boolean {
    return true;
  }

  async sendSignUpConfirmation(
    to: string,
    confirmationUrl: string,
  ): Promise<void> {
    console.log(`[mail] to=${to} url=${confirmationUrl}`);
  }

  async sendSignUpAlreadyRegistered(
    to: string,
    signInUrl: string,
    passwordResetUrl: string,
  ): Promise<void> {
    console.log(
      `[mail] to=${to} signInUrl=${signInUrl} passwordResetUrl=${passwordResetUrl}`,
    );
  }

  async sendUserInvitation(to: string, url: string): Promise<void> {
    console.log(`[mail] to=${to} url=${url}`);
  }

  async sendPasswordReset(to: string, url: string): Promise<void> {
    console.log(`[mail] to=${to} url=${url}`);
  }

  async sendDraftFailure(
    to: string,
    input: { changeRequestId: string; url: string },
  ): Promise<void> {
    console.log(
      `[mail] to=${to} changeRequestId=${input.changeRequestId} url=${input.url}`,
    );
  }
}
