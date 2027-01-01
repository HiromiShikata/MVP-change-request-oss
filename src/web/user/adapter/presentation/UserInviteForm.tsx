import { Button } from "@/components/ui/button";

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
} from "../../../shared/domain/types";

export type UserInviteInput = {
  name: string;
  email: string;
  roleIds: string[];
  organizationIds: string[];
};

export function UserInviteForm({
  roles,
  organizations,
  pending,
  failure,
  onSubmit,
}: {
  roles: Role[];
  organizations: Organization[];
  pending: boolean;
  failure: FormFailure | null;
  onSubmit: (input: UserInviteInput) => void;
}) {
  return (
    <form
      className="grid gap-4"
      onSubmit={formSubmitHandler((data) =>
        onSubmit({
          name: formText(data, "name"),
          email: formText(data, "email"),
          roleIds: formList(data, "roleIds"),
          organizationIds: formList(data, "organizationIds"),
        }),
      )}
    >
      <FormField label="氏名" name="name" maxLength={200} />
      <FormField
        label="メールアドレス"
        name="email"
        type="email"
        maxLength={200}
      />
      <CheckboxGroup
        legend="ロール"
        name="roleIds"
        options={roles.map((role) => ({ value: role.id, label: role.name }))}
        selected={[]}
        empty="ロールはありません"
      />
      <CheckboxGroup
        legend="所属組織"
        name="organizationIds"
        options={organizations.map((item) => ({
          value: item.id,
          label: item.name,
        }))}
        selected={[]}
        empty="組織はありません"
      />
      <FormStatus failure={failure} />
      <Button type="submit" disabled={pending} className="justify-self-start">
        招待を送る
      </Button>
    </form>
  );
}
