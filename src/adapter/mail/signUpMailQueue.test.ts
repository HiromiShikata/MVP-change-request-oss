import { describe, expect, it } from "vitest";

import type { SignUpMailMessage } from "../../domain/usecase/signUpMailMessage";
import {
  QueueSignUpMailer,
  type SignUpMailQueueMessage,
  signUpMailQueueMessageParse,
} from "./signUpMailQueue";

const messages: { name: string; message: SignUpMailMessage }[] = [
  {
    name: "confirmation",
    message: {
      kind: "confirmation",
      recipientEmail: "visitor@example.com",
      token: "plain-token",
    },
  },
  {
    name: "alreadyRegistered",
    message: {
      kind: "alreadyRegistered",
      recipientEmail: "member@example.com",
    },
  },
  {
    name: "none",
    message: { kind: "none", recipientEmail: "nobody@example.com" },
  },
];

describe("QueueSignUpMailer", () => {
  it.each(messages)(
    "puts exactly one queue message for the $name kind",
    async ({ message }) => {
      const sent: unknown[] = [];
      const mailer = new QueueSignUpMailer({
        send: async (body) => {
          sent.push(body);
          return undefined;
        },
      });

      await mailer.enqueue(message);

      expect(sent).toEqual([{ kind: "signUpMail", mail: message }]);
    },
  );

  it("propagates a queue send failure instead of dropping the message", async () => {
    const mailer = new QueueSignUpMailer({
      send: async () => {
        throw new Error("queue unavailable");
      },
    });

    await expect(mailer.enqueue(messages[0].message)).rejects.toThrow(
      "queue unavailable",
    );
  });
});

describe("signUpMailQueueMessageParse", () => {
  it.each(messages)(
    "returns the $name message that the producer queued",
    ({ message }) => {
      const queued: SignUpMailQueueMessage = {
        kind: "signUpMail",
        mail: message,
      };

      expect(signUpMailQueueMessageParse(queued)).toEqual(queued);
    },
  );

  it.each([
    { name: "a draft message", body: { tenantId: "t", changeRequestId: "c" } },
    { name: "null", body: null },
    { name: "a string", body: "signUpMail" },
    {
      name: "an unknown mail kind",
      body: {
        kind: "signUpMail",
        mail: { kind: "other", recipientEmail: "a@example.com" },
      },
    },
    {
      name: "a confirmation without token",
      body: {
        kind: "signUpMail",
        mail: { kind: "confirmation", recipientEmail: "a@example.com" },
      },
    },
    {
      name: "a mail without recipient",
      body: { kind: "signUpMail", mail: { kind: "none" } },
    },
  ])("throws for $name", ({ body }) => {
    expect(() => signUpMailQueueMessageParse(body)).toThrow(
      "Invalid sign-up mail queue message",
    );
  });
});
