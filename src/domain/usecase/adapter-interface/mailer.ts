export interface Mailer {
  isAvailable(): boolean;
  sendUserInvitation(to: string, url: string): Promise<void>;
  sendPasswordReset(to: string, url: string): Promise<void>;
  sendDraftFailure(
    to: string,
    input: { changeRequestId: string; url: string },
  ): Promise<void>;
}
