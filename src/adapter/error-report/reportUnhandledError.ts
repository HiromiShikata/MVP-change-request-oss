import { sendAwsSesEmail } from "../mail/awsSesEmailSender";
import { D1OperatorErrorNotificationRepository } from "../repository/d1/d1OperatorErrorNotificationRepository";
import {
  type OperatorErrorMailSender,
  OperatorErrorReporter,
} from "./operatorErrorReporter";

export type ErrorReportEnv = {
  DB: D1Database;
  OPERATOR_EMAIL?: string;
  AWS_SES_REGION?: string;
  AWS_ACCESS_KEY_ID?: string;
  AWS_SECRET_ACCESS_KEY?: string;
  MAIL_FROM?: string;
  ANTHROPIC_API_KEY?: string;
};

export async function reportUnhandledError(
  env: ErrorReportEnv,
  place: string,
  error: unknown,
): Promise<string | null> {
  if (!env.OPERATOR_EMAIL) {
    return null;
  }
  const reporter = new OperatorErrorReporter({
    operatorEmail: env.OPERATOR_EMAIL,
    store: new D1OperatorErrorNotificationRepository(env.DB),
    sender: operatorMailSenderOf(env),
    secrets: [
      env.AWS_SECRET_ACCESS_KEY,
      env.AWS_ACCESS_KEY_ID,
      env.ANTHROPIC_API_KEY,
    ].filter((value): value is string => typeof value === "string"),
    newReportId: () => crypto.randomUUID(),
  });
  return reporter.report({ place, error, occurredAt: new Date() });
}

export function operatorMailSenderOf(
  env: ErrorReportEnv,
): OperatorErrorMailSender {
  if (
    env.AWS_SES_REGION &&
    env.AWS_ACCESS_KEY_ID &&
    env.AWS_SECRET_ACCESS_KEY &&
    env.MAIL_FROM
  ) {
    const credentials = {
      region: env.AWS_SES_REGION,
      accessKeyId: env.AWS_ACCESS_KEY_ID,
      secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
      from: env.MAIL_FROM,
    };
    return {
      send: (to, subject, text) =>
        sendAwsSesEmail(credentials, to, subject, text),
    };
  }
  return {
    send: async () => {
      throw new Error(
        "operator error mail is not configured: AWS_SES_REGION, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY and MAIL_FROM are required",
      );
    },
  };
}
