import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

import { FormField } from "../../../shared/adapter/presentation/FormField";
import { FormStatus } from "../../../shared/adapter/presentation/FormStatus";
import {
  formSubmitHandler,
  formText,
} from "../../../shared/adapter/presentation/formValues";
import type { FormFailure } from "../../../shared/domain/types";

export function PasswordChangeForm({
  pending,
  failure,
  message,
  onSubmit,
}: {
  pending: boolean;
  failure: FormFailure | null;
  message: string | null;
  onSubmit: (input: { currentPassword: string; newPassword: string }) => void;
}) {
  return (
    <Card className="p-4">
      <form
        className="grid gap-4"
        onSubmit={formSubmitHandler((data) =>
          onSubmit({
            currentPassword: formText(data, "currentPassword"),
            newPassword: formText(data, "newPassword"),
          }),
        )}
      >
        <h2 className="font-semibold">パスワードの変更</h2>
        <FormField
          label="現在のパスワード"
          name="currentPassword"
          type="password"
          autoComplete="current-password"
        />
        <FormField
          label="新しいパスワード（8 文字以上）"
          name="newPassword"
          type="password"
          autoComplete="new-password"
          minLength={8}
        />
        <FormStatus failure={failure} message={message} />
        <Button type="submit" disabled={pending} className="justify-self-start">
          変更
        </Button>
      </form>
    </Card>
  );
}
