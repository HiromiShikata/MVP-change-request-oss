import { redactErrorText } from "./redactErrorText";

export type OperatorErrorNotificationReservation = {
  opensWindow: boolean;
  previousWindowOccurrences: number;
  windowStartedAt: string;
};

export interface OperatorErrorNotificationStore {
  reserve(
    fingerprint: string,
    occurredAt: string,
    place: string,
    errorName: string,
  ): Promise<OperatorErrorNotificationReservation>;
  release(fingerprint: string, windowStartedAt: string): Promise<void>;
}

export interface OperatorErrorMailSender {
  send(to: string, subject: string, text: string): Promise<void>;
}

export type UnhandledErrorOccurrence = {
  place: string;
  error: unknown;
  occurredAt: Date;
};

export type OperatorErrorReporterDependencies = {
  operatorEmail: string;
  store: OperatorErrorNotificationStore;
  sender: OperatorErrorMailSender;
  secrets: readonly string[];
  newReportId: () => string;
};

export class OperatorErrorReporter {
  constructor(
    private readonly dependencies: OperatorErrorReporterDependencies,
  ) {}

  async report(occurrence: UnhandledErrorOccurrence): Promise<string> {
    const reportId = this.dependencies.newReportId();
    try {
      const { name, message } = errorNameAndMessage(occurrence.error);
      const place = occurrence.place;
      const redactedPlace = redactErrorText(
        occurrence.place,
        this.dependencies.secrets,
      );
      const errorName = redactErrorText(name, this.dependencies.secrets);
      const occurredAt = occurrence.occurredAt.toISOString();
      const fingerprint = `${redactedPlace} ${errorName}`;
      const reservation = await this.dependencies.store.reserve(
        fingerprint,
        occurredAt,
        redactedPlace,
        errorName,
      );
      if (reservation.opensWindow) {
        try {
          await this.dependencies.sender.send(
            this.dependencies.operatorEmail,
            `[改修依頼管理] 処理されなかったエラー: ${place}`,
            mailText({
              reportId,
              occurredAt,
              place,
              errorName,
              errorMessage: redactErrorText(message, this.dependencies.secrets),
              previousWindowOccurrences: reservation.previousWindowOccurrences,
            }),
          );
        } catch (error) {
          await this.dependencies.store.release(
            fingerprint,
            reservation.windowStartedAt,
          );
          throw error;
        }
      }
    } catch (error) {
      console.error("operator error report was not delivered", reportId, error);
    }
    return reportId;
  }
}

function errorNameAndMessage(error: unknown): {
  name: string;
  message: string;
} {
  if (error instanceof Error) {
    return { name: error.name, message: error.message };
  }
  return { name: "NonError", message: String(error) };
}

function mailText(input: {
  reportId: string;
  occurredAt: string;
  place: string;
  errorName: string;
  errorMessage: string;
  previousWindowOccurrences: number;
}): string {
  const lines = [
    `報告 ID: ${input.reportId}`,
    `発生時刻（UTC）: ${input.occurredAt}`,
    `場所: ${input.place}`,
    `エラーの種類: ${input.errorName}`,
    `エラーの内容: ${input.errorMessage}`,
  ];
  if (input.previousWindowOccurrences > 0) {
    lines.push(
      `直前の 24 時間に同じエラーが ${input.previousWindowOccurrences} 回ありました。同じエラーの通知は 24 時間に 1 通までです。`,
    );
  }
  return lines.join("\n");
}
