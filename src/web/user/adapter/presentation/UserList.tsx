import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";

import { AppLink } from "../../../shared/adapter/presentation/AppLink";
import type { UserSummary } from "../../../shared/domain/types";
import { USER_STATUS_LABELS } from "./userStatusLabel";

export function UserList({ users }: { users: UserSummary[] }) {
  return (
    <Card>
      <ul className="divide-y divide-border">
        {users.map((user) => (
          <li key={user.id}>
            <AppLink
              href={`/users/${user.id}`}
              className="grid gap-1 p-4 hover:bg-muted md:grid-cols-[1.4fr_1fr_1fr_auto] md:items-center md:gap-4"
            >
              <span className="min-w-0">
                <span className="block font-medium">{user.name}</span>
                <span className="block truncate text-sm text-muted-foreground">
                  {user.email}
                </span>
              </span>
              <span className="text-sm">
                {user.organizations.map((item) => item.name).join("、")}
              </span>
              <span className="flex flex-wrap gap-1">
                {user.roles.map((role) => (
                  <Badge key={role.id}>{role.name}</Badge>
                ))}
              </span>
              <span>
                <Badge
                  className={
                    user.status === "active"
                      ? "border-primary bg-primary text-primary-foreground"
                      : undefined
                  }
                >
                  {USER_STATUS_LABELS[user.status]}
                </Badge>
              </span>
            </AppLink>
          </li>
        ))}
      </ul>
    </Card>
  );
}
