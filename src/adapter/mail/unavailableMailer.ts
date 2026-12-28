import type { Mailer } from "../../domain/usecase/adapter-interface/mailer";

export class UnavailableMailer implements Mailer {
  isAvailable(): boolean {
    return false;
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
