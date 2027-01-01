import { Button } from "@/components/ui/button";

import { FormField } from "../../../shared/adapter/presentation/FormField";
import { FormStatus } from "../../../shared/adapter/presentation/FormStatus";
import {
  formSubmitHandler,
  formText,
} from "../../../shared/adapter/presentation/formValues";
import type { FormFailure } from "../../../shared/domain/types";

export type UserInvitationView = {
  email: string;
  name: string;
  tenantName: string;
};

export function UserInvitationAcceptForm({
  invitation,
  pending,
  failure,
  onSubmit,
}: {
  invitation: UserInvitationView;
  pending: boolean;
  failure: FormFailure | null;
  onSubmit: (input: {
    name: string;
    password: string;
    agreedToPrivacyPolicy: boolean;
  }) => void;
}) {
  return (
    <form
      className="grid gap-4"
      onSubmit={formSubmitHandler((data) =>
        onSubmit({
          name: formText(data, "name"),
          password: formText(data, "password"),
          agreedToPrivacyPolicy: data.get("agreed") === "on",
        }),
      )}
    >
      <dl className="grid gap-1 rounded-md bg-muted p-3 text-sm">
        <div className="flex flex-wrap gap-2">
          <dt className="shrink-0 text-muted-foreground">テナント</dt>
          <dd>{invitation.tenantName}</dd>
        </div>
        <div className="flex flex-wrap gap-2">
          <dt className="shrink-0 text-muted-foreground">メール</dt>
          <dd className="min-w-0 wrap-anywhere">{invitation.email}</dd>
        </div>
      </dl>
      <FormField
        label="氏名"
        name="name"
        defaultValue={invitation.name}
        maxLength={200}
      />
      <FormField
        label="パスワード（8 文字以上）"
        name="password"
        type="password"
        autoComplete="new-password"
        minLength={8}
      />
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          name="agreed"
          required
          className="mt-0.5 size-4 accent-primary"
        />
        <span>
          <a
            href="/privacy"
            target="_blank"
            className="underline"
            rel="noopener"
          >
            個人情報の取り扱い
          </a>
          に同意する
        </span>
      </label>
      <FormStatus failure={failure} />
      <Button type="submit" disabled={pending}>
        アカウントを登録
      </Button>
    </form>
  );
}
