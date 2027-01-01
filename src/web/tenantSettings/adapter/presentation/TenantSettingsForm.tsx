import { Button } from "@/components/ui/button";

import { FormField } from "../../../shared/adapter/presentation/FormField";
import { FormStatus } from "../../../shared/adapter/presentation/FormStatus";
import {
  formSubmitHandler,
  formText,
} from "../../../shared/adapter/presentation/formValues";
import type { FormFailure } from "../../../shared/domain/types";

export type TenantSettingsValues = {
  name: string;
  aiModel: string | null;
  monthlyUsageLimit: number | null;
};

export function TenantSettingsForm({
  settings,
  pending,
  failure,
  message,
  onSubmit,
}: {
  settings: TenantSettingsValues;
  pending: boolean;
  failure: FormFailure | null;
  message: string | null;
  onSubmit: (input: TenantSettingsValues) => void;
}) {
  return (
    <form
      className="grid gap-4"
      onSubmit={formSubmitHandler((data) => {
        const limit = formText(data, "monthlyUsageLimit");
        onSubmit({
          name: formText(data, "name"),
          aiModel: formText(data, "aiModel") || null,
          monthlyUsageLimit: limit === "" ? null : Number(limit),
        });
      })}
    >
      <FormField
        label="テナント名"
        name="name"
        defaultValue={settings.name}
        maxLength={200}
      />
      <FormField
        label="AI モデル"
        name="aiModel"
        defaultValue={settings.aiModel ?? ""}
        required={false}
        maxLength={200}
      />
      <p className="text-sm text-muted-foreground">
        標準の設定（Workers AI）: この欄は使わず、標準のモデルを使います
        <br />
        Anthropic の設定で空欄: 標準のモデルを使います
      </p>
      <FormField
        label="月間の利用上限（回）"
        name="monthlyUsageLimit"
        type="number"
        defaultValue={settings.monthlyUsageLimit?.toString() ?? ""}
        required={false}
      />
      <p className="text-sm text-muted-foreground">
        空欄・0: 上限なし
        <br />
        毎月1日 午前9時（日本時間）に数え直し
      </p>
      <FormStatus failure={failure} message={message} />
      <Button type="submit" disabled={pending} className="justify-self-start">
        保存
      </Button>
    </form>
  );
}
