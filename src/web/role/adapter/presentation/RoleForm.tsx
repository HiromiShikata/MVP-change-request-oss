import { Trash2 } from "lucide-react";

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
  PermissionScope,
  Role,
} from "../../../shared/domain/types";

export type RoleFormInput = {
  name: string;
  permissionCodes: string[];
  customerIds: string[];
};

export function RoleForm({
  role,
  permissionScopes,
  customers,
  pending,
  failure,
  onSubmit,
  onDelete,
}: {
  role: Role | null;
  permissionScopes: PermissionScope[];
  customers: { id: string; name: string }[];
  pending: boolean;
  failure: FormFailure | null;
  onSubmit: (input: RoleFormInput) => void;
  onDelete?: (() => void) | undefined;
}) {
  return (
    <form
      className="grid gap-4"
      onSubmit={formSubmitHandler((data) =>
        onSubmit({
          name: formText(data, "name"),
          permissionCodes: formList(data, "permissionCodes"),
          customerIds: formList(data, "customerIds"),
        }),
      )}
    >
      <FormField
        label="ロール名"
        name="name"
        defaultValue={role?.name}
        maxLength={200}
      />
      <CheckboxGroup
        legend="権限範囲"
        name="permissionCodes"
        options={permissionScopes.map((scope) => ({
          value: scope.code,
          label: scope.name,
        }))}
        selected={role?.permissionCodes ?? []}
        empty="権限範囲はありません"
      />
      <CheckboxGroup
        legend="対象の顧客"
        name="customerIds"
        options={customers.map((customer) => ({
          value: customer.id,
          label: customer.name,
        }))}
        selected={role?.customerIds ?? []}
        empty="顧客はまだ登録されていません"
      />
      <FormStatus failure={failure} />
      <div className="flex flex-wrap justify-between gap-2">
        <Button type="submit" disabled={pending}>
          保存
        </Button>
        {onDelete ? (
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={onDelete}
          >
            <Trash2 />
            削除
          </Button>
        ) : null}
      </div>
    </form>
  );
}
