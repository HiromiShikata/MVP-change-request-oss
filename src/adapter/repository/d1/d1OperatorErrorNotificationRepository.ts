import type {
  OperatorErrorNotificationReservation,
  OperatorErrorNotificationStore,
} from "../../error-report/operatorErrorReporter";

export const OPERATOR_ERROR_NOTIFICATION_WINDOW_MILLISECONDS =
  24 * 60 * 60 * 1000;

const CLOSED_WINDOW_STARTED_AT = "1970-01-01T00:00:00.000Z";

export type UnreportedOperatorErrorDigest = {
  fingerprint: string;
  place: string;
  errorName: string;
  occurrences: number;
  firstOccurredAt: string;
  lastOccurredAt: string;
};

export class D1OperatorErrorNotificationRepository
  implements OperatorErrorNotificationStore
{
  constructor(private readonly database: D1Database) {}

  async reserve(
    fingerprint: string,
    occurredAt: string,
    place?: string,
    errorName?: string,
  ): Promise<OperatorErrorNotificationReservation> {
    const fingerprintSeparator = fingerprint.lastIndexOf(" ");
    const storedPlace =
      place ?? fingerprint.slice(0, Math.max(fingerprintSeparator, 0));
    const storedErrorName =
      errorName ?? fingerprint.slice(fingerprintSeparator + 1);
    const windowStartedBefore = new Date(
      new Date(occurredAt).getTime() -
        OPERATOR_ERROR_NOTIFICATION_WINDOW_MILLISECONDS,
    ).toISOString();
    const row = await this.database
      .prepare(
        `INSERT INTO operator_error_notifications (fingerprint, place, error_name, window_started_at, occurrences, previous_window_occurrences, unreported_occurrences, unreported_first_at, unreported_last_at)
         VALUES (?1, ?4, ?5, ?2, 1, 0, 0, NULL, NULL)
         ON CONFLICT (fingerprint) DO UPDATE SET
           previous_window_occurrences = CASE WHEN operator_error_notifications.window_started_at <= ?3 THEN operator_error_notifications.occurrences ELSE operator_error_notifications.previous_window_occurrences END,
           window_started_at = CASE WHEN operator_error_notifications.window_started_at <= ?3 THEN ?2 ELSE operator_error_notifications.window_started_at END,
           occurrences = CASE WHEN operator_error_notifications.window_started_at <= ?3 THEN 1 ELSE operator_error_notifications.occurrences + 1 END,
           unreported_occurrences = CASE WHEN operator_error_notifications.window_started_at <= ?3 THEN operator_error_notifications.unreported_occurrences ELSE operator_error_notifications.unreported_occurrences + 1 END,
           unreported_first_at = CASE WHEN operator_error_notifications.window_started_at <= ?3 OR operator_error_notifications.unreported_occurrences > 0 THEN operator_error_notifications.unreported_first_at ELSE ?2 END,
           unreported_last_at = CASE WHEN operator_error_notifications.window_started_at <= ?3 THEN operator_error_notifications.unreported_last_at ELSE ?2 END
         RETURNING occurrences, previous_window_occurrences, window_started_at`,
      )
      .bind(
        fingerprint,
        occurredAt,
        windowStartedBefore,
        storedPlace,
        storedErrorName,
      )
      .first<{
        occurrences: number;
        previous_window_occurrences: number;
        window_started_at: string;
      }>();
    if (row === null) {
      throw new Error("operator error notification upsert returned no row");
    }
    return {
      opensWindow: row.occurrences === 1,
      previousWindowOccurrences: row.previous_window_occurrences,
      windowStartedAt: row.window_started_at,
    };
  }

  async release(fingerprint: string, windowStartedAt: string): Promise<void> {
    await this.database
      .prepare(
        "UPDATE operator_error_notifications SET window_started_at = ?2 WHERE fingerprint = ?1 AND window_started_at = ?3",
      )
      .bind(fingerprint, CLOSED_WINDOW_STARTED_AT, windowStartedAt)
      .run();
  }

  async listUnreported(): Promise<UnreportedOperatorErrorDigest[]> {
    const result = await this.database
      .prepare(
        "SELECT fingerprint, place, error_name, unreported_occurrences, unreported_first_at, unreported_last_at FROM operator_error_notifications WHERE unreported_occurrences > 0 AND unreported_first_at IS NOT NULL AND unreported_last_at IS NOT NULL ORDER BY fingerprint",
      )
      .all<{
        fingerprint: string;
        place: string;
        error_name: string;
        unreported_occurrences: number;
        unreported_first_at: string;
        unreported_last_at: string;
      }>();
    return result.results.map((row) => ({
      fingerprint: row.fingerprint,
      place: row.place,
      errorName: row.error_name,
      occurrences: row.unreported_occurrences,
      firstOccurredAt: row.unreported_first_at,
      lastOccurredAt: row.unreported_last_at,
    }));
  }

  async markReported(digest: UnreportedOperatorErrorDigest): Promise<void> {
    await this.database
      .prepare(
        "UPDATE operator_error_notifications SET unreported_occurrences = 0, unreported_first_at = NULL, unreported_last_at = NULL WHERE fingerprint = ?1 AND unreported_occurrences = ?2 AND unreported_first_at = ?3 AND unreported_last_at = ?4",
      )
      .bind(
        digest.fingerprint,
        digest.occurrences,
        digest.firstOccurredAt,
        digest.lastOccurredAt,
      )
      .run();
  }
}
