import type { Mailer } from "../../domain/usecase/adapter-interface/mailer";
import type { SignUpMailSender } from "./signUpMailHandler";

export class UnavailableMailer implements Mailer, SignUpMailSender {
  isAvailable(): boolean {
    return false;
  }

  async sendSignUpConfirmation(): Promise<void> {
    throw new Error("mail delivery is not configured");
  }

  async sendSignUpAlreadyRegistered(): Promise<void> {
    throw new Error("mail delivery is not configured");
  }

  async sendUserInvitation(): Promise<void> {
    throw new Error("mail delivery is not configured");
  }

  async sendPasswordReset(): Promise<void> {
    throw new Error("mail delivery is not configured");
  }

  async sendDraftFailure(): Promise<void> {
    throw new Error("mail delivery is not configured");
  }
}
