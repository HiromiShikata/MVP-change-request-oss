import { Button } from "@/components/ui/button";

import { AppLink } from "../shared/adapter/presentation/AppLink";
import { DataState } from "../shared/adapter/presentation/DataState";
import { navigate } from "../shared/adapter/presentation/navigation";
import { PageHeading } from "../shared/adapter/presentation/PageHeading";
import { apiRequest } from "../shared/adapter/repository/apiClient";
import { useMutation } from "../shared/adapter/repository/useMutation";
import { useResource } from "../shared/adapter/repository/useResource";
import type { Organization, Role, UserSummary } from "../shared/domain/types";
import {
  UserEditForm,
  type UserEditInput,
} from "./adapter/presentation/UserEditForm";
import {
  UserInviteForm,
  type UserInviteInput,
} from "./adapter/presentation/UserInviteForm";
import { UserList } from "./adapter/presentation/UserList";

const PAGE_SIZE = 50;

export function UserListPage({ search }: { search: string }) {
  const offset = Number(new URLSearchParams(search).get("offset") ?? 0) || 0;
  const users = useResource<{ items: UserSummary[]; total: number }>(
    `/api/users?limit=${PAGE_SIZE}&offset=${offset}`,
  );
  return (
    <>
      <PageHeading title="ユーザー">
        <Button asChild>
          <AppLink href="/users/invite">アカウントを発行</AppLink>
        </Button>
      </PageHeading>
      <DataState
        loading={users.data === null}
        error={users.error}
        empty={users.data?.items.length === 0}
        emptyText="ユーザーはありません"
      />
      {users.data && users.data.items.length > 0 ? (
        <UserList users={users.data.items} />
      ) : null}
      {users.data && users.data.total > PAGE_SIZE ? (
        <div className="flex items-center justify-between text-sm">
          <Button
            variant="outline"
            disabled={offset === 0}
            onClick={() =>
              navigate(`/users?offset=${Math.max(0, offset - PAGE_SIZE)}`)
            }
          >
            前へ
          </Button>
          <span>
            {offset + 1}-{Math.min(offset + PAGE_SIZE, users.data.total)} /{" "}
            {users.data.total}
          </span>
          <Button
            variant="outline"
            disabled={offset + PAGE_SIZE >= users.data.total}
            onClick={() => navigate(`/users?offset=${offset + PAGE_SIZE}`)}
          >
            次へ
          </Button>
        </div>
      ) : null}
    </>
  );
}

export function UserInvitePage() {
  const roles = useResource<{ items: Role[] }>("/api/roles");
  const organizations = useResource<{ items: Organization[] }>(
    "/api/organizations",
  );
  const invite = useMutation<UserInviteInput>(async (input) => {
    await apiRequest("POST", "/api/users/invitations", input);
    navigate("/users");
    return null;
  });
  return (
    <>
      <PageHeading title="アカウント発行" />
      <DataState
        loading={!roles.data || !organizations.data}
        error={roles.error ?? organizations.error}
        empty={false}
        emptyText=""
      />
      {roles.data && organizations.data ? (
        <UserInviteForm
          roles={roles.data.items}
          organizations={organizations.data.items}
          pending={invite.pending}
          failure={invite.failure}
          onSubmit={invite.submit}
        />
      ) : null}
    </>
  );
}

export function UserEditPage({ userId }: { userId: string }) {
  const user = useResource<UserSummary>(`/api/users/${userId}`);
  const roles = useResource<{ items: Role[] }>("/api/roles");
  const organizations = useResource<{ items: Organization[] }>(
    "/api/organizations",
  );
  const save = useMutation<UserEditInput | "invite">(async (input) => {
    if (input === "invite") {
      await apiRequest("POST", `/api/users/${userId}/invitation`);
      await user.reload();
      return "招待を送りました";
    }
    await apiRequest("PUT", `/api/users/${userId}`, input);
    await user.reload();
    return "保存しました";
  });
  return (
    <>
      <PageHeading title={user.data?.name ?? "ユーザー"} />
      <DataState
        loading={!user.data || !roles.data || !organizations.data}
        error={user.error ?? roles.error ?? organizations.error}
        empty={false}
        emptyText=""
      />
      {user.data && roles.data && organizations.data ? (
        <UserEditForm
          key={`${user.data.id}-${user.data.status}`}
          user={user.data}
          roles={roles.data.items}
          organizations={organizations.data.items}
          pending={save.pending}
          failure={save.failure}
          message={save.message}
          onSubmit={save.submit}
          onInvite={() => save.submit("invite")}
        />
      ) : null}
    </>
  );
}
