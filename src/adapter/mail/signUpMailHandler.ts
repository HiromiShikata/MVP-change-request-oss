import { signUpMailQueueMessageParse } from "./signUpMailQueue";

export type SignUpMailSender = {
  sendSignUpConfirmation(to: string, confirmationUrl: string): Promise<void>;
  sendSignUpAlreadyRegistered(
    to: string,
    signInUrl: string,
    passwordResetUrl: string,
  ): Promise<void>;
};

export type SignUpMailHandlerDependencies = {
  sender: SignUpMailSender;
  origin: string;
};

export function signUpConfirmationUrlBuild(
  origin: string,
  token: string,
): string {
  return `${origin}/sign-up/confirm/${encodeURIComponent(token)}`;
}

export function createSignUpMailHandler(
  dependencies: SignUpMailHandlerDependencies,
): (body: unknown) => Promise<void> {
  const origin = new URL(dependencies.origin).origin;
  return async (body) => {
    const { mail } = signUpMailQueueMessageParse(body);
    switch (mail.kind) {
      case "confirmation":
        await dependencies.sender.sendSignUpConfirmation(
          mail.recipientEmail,
          signUpConfirmationUrlBuild(origin, mail.token),
        );
        return;
      case "alreadyRegistered":
        await dependencies.sender.sendSignUpAlreadyRegistered(
          mail.recipientEmail,
          `${origin}/login`,
          `${origin}/password-reset`,
        );
        return;
      case "none":
        return;
    }
  };
}
