import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

import type { UserNotification } from "../../../shared/domain/types";

export function UserNotificationList({
  notifications,
  onRead,
}: {
  notifications: UserNotification[];
  onRead: (id: string) => void;
}) {
  return (
    <Card>
      <ul className="divide-y divide-border">
        {notifications.map((item) => (
          <li
            key={item.id}
            className="flex flex-wrap items-center justify-between gap-2 p-4"
          >
            <span className="min-w-0">
              <span
                className={cn("block text-sm", !item.readAt && "font-semibold")}
              >
                {item.message}
              </span>
              <span className="block text-xs text-muted-foreground">
                {new Date(item.createdAt).toLocaleString("ja-JP")}
              </span>
            </span>
            {item.readAt ? null : (
              <Button variant="outline" onClick={() => onRead(item.id)}>
                既読にする
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
