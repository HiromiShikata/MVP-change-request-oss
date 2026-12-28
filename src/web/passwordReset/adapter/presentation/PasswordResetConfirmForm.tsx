import { Button } from "@/components/ui/button";

import { AppLink } from "../../../shared/adapter/presentation/AppLink";
import { FormField } from "../../../shared/adapter/presentation/FormField";
import { FormStatus } from "../../../shared/adapter/presentation/FormStatus";
import {
  formSubmitHandler,
  formText,
} from "../../../shared/adapter/presentation/formValues";
import type { FormFailure } from "../../../shared/domain/types";

export function PasswordResetConfirmForm({
  pending,
  failure,
  message,
  onSubmit,
}: {
  pending: boolean;
  failure: FormFailure | null;
  message: string | null;
  onSubmit: (password: string) => void;
}) {
  return (
    <form
      className="grid gap-4"
      onSubmit={formSubmitHandler((data) =>
        onSubmit(formText(data, "password")),
      )}
    >
      <FormField
        label="新しいパスワード（8 文字以上）"
        name="password"
        type="password"
        autoComplete="new-password"
        minLength={8}
      />
      <FormStatus failure={failure} message={message} />
      <Button type="submit" disabled={pending}>
        パスワードを変更
      </Button>
      <AppLink href="/login" className="text-center text-sm underline">
        ログインへ戻る
      </AppLink>
    </form>
  );
}
