import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

import { FormField } from "../../../shared/adapter/presentation/FormField";
import { FormStatus } from "../../../shared/adapter/presentation/FormStatus";
import {
  formSubmitHandler,
  formText,
} from "../../../shared/adapter/presentation/formValues";
import type { FormFailure, Organization } from "../../../shared/domain/types";

export function OrganizationForm({
  organization,
  pending,
  failure,
  onSubmit,
  onCancel,
}: {
  organization: Organization | null;
  pending: boolean;
  failure: FormFailure | null;
  onSubmit: (input: { code: string; name: string }) => void;
  onCancel?: (() => void) | undefined;
}) {
  return (
    <Card className="p-4">
      <form
        className="grid gap-3 sm:grid-cols-[1fr_2fr_auto] sm:items-end"
        onSubmit={formSubmitHandler((data) =>
          onSubmit({
            code: formText(data, "code"),
            name: formText(data, "name"),
          }),
        )}
      >
        <FormField
          label="組織コード"
          name="code"
          defaultValue={organization?.code}
          maxLength={200}
        />
        <FormField
          label="組織名"
          name="name"
          defaultValue={organization?.name}
          maxLength={200}
        />
        <div className="flex gap-2">
          <Button type="submit" disabled={pending}>
            {organization ? "保存" : "追加"}
          </Button>
          {onCancel ? (
            <Button type="button" variant="outline" onClick={onCancel}>
              取消
            </Button>
          ) : null}
        </div>
        <div className="sm:col-span-3">
          <FormStatus failure={failure} />
        </div>
      </form>
    </Card>
  );
}
