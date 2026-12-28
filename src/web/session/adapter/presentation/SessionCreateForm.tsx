import { Button } from "@/components/ui/button";

import { AppLink } from "../../../shared/adapter/presentation/AppLink";
import { FormField } from "../../../shared/adapter/presentation/FormField";
import { FormStatus } from "../../../shared/adapter/presentation/FormStatus";
import {
  formSubmitHandler,
  formText,
} from "../../../shared/adapter/presentation/formValues";
import type { FormFailure } from "../../../shared/domain/types";

export function SessionCreateForm({
  pending,
  failure,
  onSubmit,
}: {
  pending: boolean;
  failure: FormFailure | null;
  onSubmit: (input: { email: string; password: string }) => void;
}) {
  return (
    <form
      className="grid gap-4"
      onSubmit={formSubmitHandler((data) =>
        onSubmit({
          email: formText(data, "email"),
          password: formText(data, "password"),
        }),
      )}
    >
      <FormField
        label="メールアドレス"
        name="email"
        type="email"
        autoComplete="username"
      />
      <FormField
        label="パスワード"
        name="password"
        type="password"
        autoComplete="current-password"
      />
      <FormStatus failure={failure} />
      <Button type="submit" disabled={pending}>
        ログイン
      </Button>
      <AppLink href="/password-reset" className="text-center text-sm underline">
        パスワードの再設定
      </AppLink>
    </form>
  );
}
