import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

import { FormField } from "../../../shared/adapter/presentation/FormField";
import { FormStatus } from "../../../shared/adapter/presentation/FormStatus";
import {
  formSubmitHandler,
  formText,
} from "../../../shared/adapter/presentation/formValues";
import type { FormFailure } from "../../../shared/domain/types";

export function ProfileForm({
  name,
  email,
  pending,
  failure,
  message,
  onSubmit,
}: {
  name: string;
  email: string;
  pending: boolean;
  failure: FormFailure | null;
  message: string | null;
  onSubmit: (name: string) => void;
}) {
  return (
    <Card className="p-4">
      <form
        className="grid gap-4"
        onSubmit={formSubmitHandler((data) => onSubmit(formText(data, "name")))}
      >
        <p className="text-sm break-all text-muted-foreground">{email}</p>
        <FormField
          label="氏名"
          name="name"
          defaultValue={name}
          maxLength={200}
        />
        <FormStatus failure={failure} message={message} />
        <Button type="submit" disabled={pending} className="justify-self-start">
          保存
        </Button>
      </form>
    </Card>
  );
}
