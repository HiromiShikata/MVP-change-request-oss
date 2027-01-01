import { describe, expect, it } from "vitest";

import {
  createSignUpMailHandler,
  type SignUpMailSender,
} from "./signUpMailHandler";

type SentMail =
  | { kind: "confirmation"; to: string; confirmationUrl: string }
  | {
      kind: "alreadyRegistered";
      to: string;
      signInUrl: string;
      passwordResetUrl: string;
    };

function recordingSender(): { sender: SignUpMailSender; sent: SentMail[] } {
  const sent: SentMail[] = [];
  return {
    sent,
    sender: {
      sendSignUpConfirmation: async (to, confirmationUrl) => {
        sent.push({ kind: "confirmation", to, confirmationUrl });
      },
      sendSignUpAlreadyRegistered: async (to, signInUrl, passwordResetUrl) => {
        sent.push({
          kind: "alreadyRegistered",
          to,
          signInUrl,
          passwordResetUrl,
        });
      },
    },
  };
}

const origin = "https://mvp-change-request.example.workers.dev";

describe("createSignUpMailHandler", () => {
  it.each([
    {
      name: "confirmation sends the confirmation URL built from the origin",
      body: {
        kind: "signUpMail",
        mail: {
          kind: "confirmation",
          recipientEmail: "visitor@example.com",
          token: "plain-token",
        },
      },
      expected: [
        {
          kind: "confirmation",
          to: "visitor@example.com",
          confirmationUrl: `${origin}/sign-up/confirm/plain-token`,
        },
      ],
    },
    {
      name: "alreadyRegistered sends the already-registered mail",
      body: {
        kind: "signUpMail",
        mail: {
          kind: "alreadyRegistered",
          recipientEmail: "member@example.com",
        },
      },
      expected: [
        {
          kind: "alreadyRegistered",
          to: "member@example.com",
          signInUrl: `${origin}/login`,
          passwordResetUrl: `${origin}/password-reset`,
        },
      ],
    },
    {
      name: "none sends nothing",
      body: {
        kind: "signUpMail",
        mail: { kind: "none", recipientEmail: "nobody@example.com" },
      },
      expected: [],
    },
  ])("$name", async ({ body, expected }) => {
    const { sender, sent } = recordingSender();
    const handle = createSignUpMailHandler({ sender, origin });

    await handle(body);

    expect(sent).toEqual(expected);
  });

  it("encodes a token so it cannot change the URL path", async () => {
    const { sender, sent } = recordingSender();
    const handle = createSignUpMailHandler({ sender, origin });

    await handle({
      kind: "signUpMail",
      mail: {
        kind: "confirmation",
        recipientEmail: "visitor@example.com",
        token: "a/b?c",
      },
    });

    expect(sent).toEqual([
      {
        kind: "confirmation",
        to: "visitor@example.com",
        confirmationUrl: `${origin}/sign-up/confirm/a%2Fb%3Fc`,
      },
    ]);
  });

  it("uses only the origin of a configured value that carries a trailing path", async () => {
    const { sender, sent } = recordingSender();
    const handle = createSignUpMailHandler({
      sender,
      origin: `${origin}/`,
    });

    await handle({
      kind: "signUpMail",
      mail: {
        kind: "confirmation",
        recipientEmail: "visitor@example.com",
        token: "t",
      },
    });

    expect(sent[0]).toMatchObject({
      confirmationUrl: `${origin}/sign-up/confirm/t`,
    });
  });

  it("throws for an origin that is not an absolute URL", () => {
    const { sender } = recordingSender();

    expect(() =>
      createSignUpMailHandler({ sender, origin: "not a url" }),
    ).toThrow();
  });

  it("propagates a sender failure so the queue retries the message", async () => {
    const handle = createSignUpMailHandler({
      sender: {
        sendSignUpConfirmation: async () => {
          throw new Error("mail provider rejected");
        },
        sendSignUpAlreadyRegistered: async () => undefined,
      },
      origin,
    });

    await expect(
      handle({
        kind: "signUpMail",
        mail: {
          kind: "confirmation",
          recipientEmail: "visitor@example.com",
          token: "t",
        },
      }),
    ).rejects.toThrow("mail provider rejected");
  });

  it("throws for a body that is not a sign-up mail message", async () => {
    const { sender, sent } = recordingSender();
    const handle = createSignUpMailHandler({ sender, origin });

    await expect(
      handle({ tenantId: "t", changeRequestId: "c" }),
    ).rejects.toThrow("Invalid sign-up mail queue message");
    expect(sent).toEqual([]);
  });
});
