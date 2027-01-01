import { Button } from "@/components/ui/button";

import { FormField } from "../../../shared/adapter/presentation/FormField";
import { FormStatus } from "../../../shared/adapter/presentation/FormStatus";
import {
  formSubmitHandler,
  formText,
} from "../../../shared/adapter/presentation/formValues";
import type { FormFailure } from "../../../shared/domain/types";

export type TenantCreateInput = {
  name: string;
  ownerName: string;
  ownerEmail: string;
};

export function TenantCreateForm({
  pending,
  failure,
  onSubmit,
}: {
  pending: boolean;
  failure: FormFailure | null;
  onSubmit: (input: TenantCreateInput) => void;
}) {
  return (
    <form
      className="grid gap-4"
      onSubmit={formSubmitHandler((data) =>
        onSubmit({
          name: formText(data, "name"),
          ownerName: formText(data, "ownerName"),
          ownerEmail: formText(data, "ownerEmail"),
        }),
      )}
    >
      <FormField label="テナント名" name="name" maxLength={200} />
      <FormField label="Owner の氏名" name="ownerName" maxLength={200} />
      <FormField
        label="Owner のメールアドレス"
        name="ownerEmail"
        type="email"
        maxLength={200}
      />
      <FormStatus failure={failure} />
      <Button type="submit" disabled={pending} className="justify-self-start">
        作成して招待
      </Button>
    </form>
  );
}
