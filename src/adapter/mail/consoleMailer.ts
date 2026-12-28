import type { Mailer } from "../../domain/usecase/adapter-interface/mailer";

export class ConsoleMailer implements Mailer {
  isAvailable(): boolean {
    return true;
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
