import type { SignUpMailer } from "../../domain/usecase/adapter-interface/signUpMailer";
import type { SignUpMailMessage } from "../../domain/usecase/signUpMailMessage";

export const SIGN_UP_MAIL_QUEUE_MESSAGE_KIND = "signUpMail";

export type SignUpMailQueueMessage = {
  kind: typeof SIGN_UP_MAIL_QUEUE_MESSAGE_KIND;
  mail: SignUpMailMessage;
};

export type SignUpMailQueueSender = {
  send(message: SignUpMailQueueMessage): Promise<unknown>;
};

export class QueueSignUpMailer implements SignUpMailer {
  constructor(private readonly queue: SignUpMailQueueSender) {}

  async enqueue(message: SignUpMailMessage): Promise<void> {
    await this.queue.send({
      kind: SIGN_UP_MAIL_QUEUE_MESSAGE_KIND,
      mail: message,
    });
  }
}

function recordOf(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

function signUpMailMessageParse(value: unknown): SignUpMailMessage | null {
  const record = recordOf(value);
  if (!record || typeof record.recipientEmail !== "string") {
    return null;
  }
  if (record.kind === "confirmation") {
    return typeof record.token === "string"
      ? {
          kind: "confirmation",
          recipientEmail: record.recipientEmail,
          token: record.token,
        }
      : null;
  }
  if (record.kind === "alreadyRegistered" || record.kind === "none") {
    return { kind: record.kind, recipientEmail: record.recipientEmail };
  }
  return null;
}

export function signUpMailQueueMessageParse(
  body: unknown,
): SignUpMailQueueMessage {
  const record = recordOf(body);
  const mail = record ? signUpMailMessageParse(record.mail) : null;
  if (!record || record.kind !== SIGN_UP_MAIL_QUEUE_MESSAGE_KIND || !mail) {
    throw new Error("Invalid sign-up mail queue message");
  }
  return { kind: SIGN_UP_MAIL_QUEUE_MESSAGE_KIND, mail };
}
