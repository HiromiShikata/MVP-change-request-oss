import { DataState } from "../shared/adapter/presentation/DataState";
import { PageHeading } from "../shared/adapter/presentation/PageHeading";
import type { UserNotification } from "../shared/domain/types";
import { UserNotificationList } from "./adapter/presentation/UserNotificationList";

export function UserNotificationListPage({
  notifications,
  error,
  loading,
  onRead,
}: {
  notifications: UserNotification[];
  error: string | null;
  loading: boolean;
  onRead: (id: string) => void;
}) {
  return (
    <>
      <PageHeading title="通知" />
      <DataState
        loading={loading}
        error={error}
        empty={notifications.length === 0}
        emptyText="通知はありません"
      />
      {notifications.length > 0 ? (
        <UserNotificationList notifications={notifications} onRead={onRead} />
      ) : null}
    </>
  );
}
