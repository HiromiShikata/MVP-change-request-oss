import type { UserNotification } from "../../../entity/userNotification";

export interface UserNotificationRepository {
  list(userId: string): Promise<UserNotification[]>;
  create(
    id: string,
    userId: string,
    message: string,
    createdAt: string,
  ): Promise<void>;
  markRead(userId: string, id: string, readAt: string): Promise<boolean>;
}
