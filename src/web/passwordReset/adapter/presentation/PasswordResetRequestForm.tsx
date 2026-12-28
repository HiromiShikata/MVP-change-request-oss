import { Button } from "@/components/ui/button";

import { AppLink } from "../../../shared/adapter/presentation/AppLink";
import { FormField } from "../../../shared/adapter/presentation/FormField";
import { FormStatus } from "../../../shared/adapter/presentation/FormStatus";
import {
  formSubmitHandler,
  formText,
} from "../../../shared/adapter/presentation/formValues";
import type { FormFailure } from "../../../shared/domain/types";

export function PasswordResetRequestForm({
  pending,
  failure,
  message,
  onSubmit,
}: {
  pending: boolean;
  failure: FormFailure | null;
  message: string | null;
  onSubmit: (email: string) => void;
}) {
  return (
    <form
      className="grid gap-4"
      onSubmit={formSubmitHandler((data) => onSubmit(formText(data, "email")))}
    >
      <FormField
        label="メールアドレス"
        name="email"
        type="email"
        autoComplete="username"
      />
      <FormStatus failure={failure} message={message} />
      <Button type="submit" disabled={pending}>
        再設定メールを送る
      </Button>
      <AppLink href="/login" className="text-center text-sm underline">
        ログインへ戻る
      </AppLink>
    </form>
  );
}
