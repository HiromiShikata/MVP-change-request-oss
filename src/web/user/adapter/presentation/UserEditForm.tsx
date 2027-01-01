import { useId } from "react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

import { CheckboxGroup } from "../../../shared/adapter/presentation/CheckboxGroup";
import { FormField } from "../../../shared/adapter/presentation/FormField";
import { FormStatus } from "../../../shared/adapter/presentation/FormStatus";
import {
  formList,
  formSubmitHandler,
  formText,
} from "../../../shared/adapter/presentation/formValues";
import type {
  FormFailure,
  Organization,
  Role,
  UserStatus,
  UserSummary,
} from "../../../shared/domain/types";
import { USER_STATUS_LABELS } from "./userStatusLabel";

export type UserEditInput = {
  name: string;
  status: UserStatus;
  roleIds: string[];
  organizationIds: string[];
  viewableOrganizationIds: string[];
};

export function UserEditForm({
  user,
  roles,
  organizations,
  pending,
  failure,
  message,
  onSubmit,
  onInvite,
}: {
  user: UserSummary;
  roles: Role[];
  organizations: Organization[];
  pending: boolean;
  failure: FormFailure | null;
  message: string | null;
  onSubmit: (input: UserEditInput) => void;
  onInvite: () => void;
}) {
  const statusId = useId();
  const statuses: UserStatus[] =
    user.status === "active" || user.status === "suspended"
      ? ["active", "suspended"]
      : [user.status, "suspended"];
  const organizationOptions = organizations.map((item) => ({
    value: item.id,
    label: item.name,
  }));
  return (
    <form
      className="grid gap-4"
      onSubmit={formSubmitHandler((data) =>
        onSubmit({
          name: formText(data, "name"),
          status: formText(data, "status") as UserStatus,
          roleIds: formList(data, "roleIds"),
          organizationIds: formList(data, "organizationIds"),
          viewableOrganizationIds: formList(data, "viewableOrganizationIds"),
        }),
      )}
    >
      <p className="text-sm break-all text-muted-foreground">{user.email}</p>
      <FormField
        label="氏名"
        name="name"
        defaultValue={user.name}
        maxLength={200}
      />
      <div className="grid gap-1.5">
        <Label htmlFor={statusId}>状態</Label>
        <select
          id={statusId}
          name="status"
          defaultValue={user.status}
          className="h-10 rounded-md border border-input bg-background px-3 text-sm"
        >
          {statuses.map((status) => (
            <option key={status} value={status}>
              {USER_STATUS_LABELS[status]}
            </option>
          ))}
        </select>
      </div>
      <CheckboxGroup
        legend="ロール"
        name="roleIds"
        options={roles.map((role) => ({ value: role.id, label: role.name }))}
        selected={user.roles.map((role) => role.id)}
        empty="ロールはありません"
      />
      <CheckboxGroup
        legend="所属組織"
        name="organizationIds"
        options={organizationOptions}
        selected={user.organizations.map((item) => item.id)}
        empty="組織はありません"
      />
      <CheckboxGroup
        legend="閲覧できる組織"
        name="viewableOrganizationIds"
        options={organizationOptions}
        selected={user.viewableOrganizations.map((item) => item.id)}
        empty="組織はありません"
      />
      <FormStatus failure={failure} message={message} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>
          保存
        </Button>
        {user.status === "uninvited" || user.status === "invited" ? (
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={onInvite}
          >
            {user.status === "invited" ? "招待を再送" : "招待を送る"}
          </Button>
        ) : null}
      </div>
    </form>
  );
}
