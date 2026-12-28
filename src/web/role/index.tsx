import { Button } from "@/components/ui/button";

import { AppLink } from "../shared/adapter/presentation/AppLink";
import { DataState } from "../shared/adapter/presentation/DataState";
import { navigate } from "../shared/adapter/presentation/navigation";
import { PageHeading } from "../shared/adapter/presentation/PageHeading";
import { apiRequest } from "../shared/adapter/repository/apiClient";
import { useMutation } from "../shared/adapter/repository/useMutation";
import { useResource } from "../shared/adapter/repository/useResource";
import type { Actor, PermissionScope, Role } from "../shared/domain/types";
import { RoleForm, type RoleFormInput } from "./adapter/presentation/RoleForm";
import { RoleList } from "./adapter/presentation/RoleList";

export function RoleListPage({ actor }: { actor: Actor }) {
  const roles = useResource<{ items: Role[] }>("/api/roles");
  const scopes = useResource<{ items: PermissionScope[] }>(
    "/api/permission-scopes",
  );
  return (
    <>
      <PageHeading title="ロールと権限">
        {actor.isOwner ? (
          <Button asChild>
            <AppLink href="/roles/new">ロールを作成</AppLink>
          </Button>
        ) : null}
      </PageHeading>
      <DataState
        loading={!roles.data || !scopes.data}
        error={roles.error ?? scopes.error}
        empty={roles.data?.items.length === 0}
        emptyText="ロールはありません"
      />
      {roles.data && scopes.data ? (
        <RoleList
          roles={roles.data.items}
          permissionScopes={scopes.data.items}
          editable={actor.isOwner}
        />
      ) : null}
    </>
  );
}

export function RoleFormPage({ roleId }: { roleId: string | null }) {
  const roles = useResource<{ items: Role[] }>("/api/roles");
  const scopes = useResource<{ items: PermissionScope[] }>(
    "/api/permission-scopes",
  );
  const customers = useResource<{ items: { id: string; name: string }[] }>(
    "/api/customers",
  );
  const save = useMutation<RoleFormInput | "delete">(async (input) => {
    if (input === "delete") {
      await apiRequest("DELETE", `/api/roles/${roleId}`);
    } else if (roleId) {
      await apiRequest("PUT", `/api/roles/${roleId}`, input);
    } else {
      await apiRequest("POST", "/api/roles", input);
    }
    navigate("/roles");
    return null;
  });
  const role = roles.data?.items.find((item) => item.id === roleId) ?? null;
  const ready = roles.data && scopes.data && customers.data;
  const missing = Boolean(ready && roleId && !role);
  return (
    <>
      <PageHeading title={roleId ? "ロールの編集" : "ロールの作成"} />
      <DataState
        loading={!ready}
        error={roles.error ?? scopes.error ?? customers.error}
        empty={missing}
        emptyText="ロールが見つかりません"
      />
      {ready && !missing ? (
        <RoleForm
          role={role}
          permissionScopes={scopes.data?.items ?? []}
          customers={customers.data?.items ?? []}
          pending={save.pending}
          failure={save.failure}
          onSubmit={save.submit}
          onDelete={
            role
              ? () => {
                  if (window.confirm(`${role.name} を削除しますか`)) {
                    void save.submit("delete");
                  }
                }
              : undefined
          }
        />
      ) : null}
    </>
  );
}
