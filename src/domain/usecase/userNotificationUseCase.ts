import type { Actor } from "../entity/actor";
import { DomainError } from "../entity/domainError";
import type { UserNotification } from "../entity/userNotification";
import type { Dependencies } from "./dependencies";

export async function userNotificationList(
  dependencies: Dependencies,
  actor: Actor,
): Promise<{ items: UserNotification[]; unread: number }> {
  const items = await dependencies.userNotifications.list(actor.id);
  return { items, unread: items.filter((item) => !item.readAt).length };
}

export async function userNotificationRead(
  dependencies: Dependencies,
  actor: Actor,
  id: string,
): Promise<void> {
  const found = await dependencies.userNotifications.markRead(
    actor.id,
    id,
    dependencies.now().toISOString(),
  );
  if (!found) {
    throw new DomainError("not_found", "通知が見つかりません");
  }
}
