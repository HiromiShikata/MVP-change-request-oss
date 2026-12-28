import type { UserNotification } from "../../../domain/entity/userNotification";
import type { UserNotificationRepository } from "../../../domain/usecase/adapter-interface/repository/userNotificationRepository";

export class D1UserNotificationRepository
  implements UserNotificationRepository
{
  constructor(private readonly database: D1Database) {}

  async list(userId: string): Promise<UserNotification[]> {
    const rows = await this.database
      .prepare(
        "SELECT id, message, read_at AS readAt, created_at AS createdAt FROM user_notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 100",
      )
      .bind(userId)
      .all<UserNotification>();
    return rows.results;
  }

  async create(
    id: string,
    userId: string,
    message: string,
    createdAt: string,
  ): Promise<void> {
    await this.database
      .prepare(
        "INSERT INTO user_notifications (id, user_id, message, read_at, created_at) VALUES (?, ?, ?, NULL, ?)",
      )
      .bind(id, userId, message, createdAt)
      .run();
  }

  async markRead(userId: string, id: string, readAt: string): Promise<boolean> {
    const result = await this.database
      .prepare(
        "UPDATE user_notifications SET read_at = COALESCE(read_at, ?) WHERE id = ? AND user_id = ?",
      )
      .bind(readAt, id, userId)
      .run();
    return result.meta.changes === 1;
  }
}
