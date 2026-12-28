import { Lock } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";

import { AppLink } from "../../../shared/adapter/presentation/AppLink";
import type { PermissionScope, Role } from "../../../shared/domain/types";

export function RoleList({
  roles,
  permissionScopes,
  editable,
}: {
  roles: Role[];
  permissionScopes: PermissionScope[];
  editable: boolean;
}) {
  return (
    <Card>
      <ul className="divide-y divide-border">
        {roles.map((role) => {
          const content = (
            <>
              <span className="flex items-center gap-2 font-medium">
                {role.name}
                {role.fixed === 1 ? (
                  <Badge className="gap-1">
                    <Lock className="size-3" />
                    固定
                  </Badge>
                ) : null}
              </span>
              <span className="flex flex-wrap gap-1">
                {role.fixed === 1 ? (
                  <Badge>すべての権限</Badge>
                ) : (
                  permissionScopes
                    .filter((scope) =>
                      role.permissionCodes.includes(scope.code),
                    )
                    .map((scope) => (
                      <Badge key={scope.code}>{scope.name}</Badge>
                    ))
                )}
              </span>
            </>
          );
          return (
            <li key={role.id}>
              {editable && role.fixed !== 1 ? (
                <AppLink
                  href={`/roles/${role.id}`}
                  className="grid gap-2 p-4 hover:bg-muted"
                >
                  {content}
                </AppLink>
              ) : (
                <div className="grid gap-2 p-4">{content}</div>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
