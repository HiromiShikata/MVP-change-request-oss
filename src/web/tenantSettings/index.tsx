import { DataState } from "../shared/adapter/presentation/DataState";
import { PageHeading } from "../shared/adapter/presentation/PageHeading";
import { apiRequest } from "../shared/adapter/repository/apiClient";
import { useMutation } from "../shared/adapter/repository/useMutation";
import { useResource } from "../shared/adapter/repository/useResource";
import {
  TenantSettingsForm,
  type TenantSettingsInput,
  type TenantSettingsValues,
} from "./adapter/presentation/TenantSettingsForm";

export function TenantSettingsPage() {
  const settings = useResource<TenantSettingsValues>("/api/settings");
  const save = useMutation<TenantSettingsInput>(async (input) => {
    await apiRequest("PUT", "/api/settings", input);
    await settings.reload();
    return "保存しました";
  });
  return (
    <>
      <PageHeading title="テナント設定" />
      <DataState
        loading={!settings.data}
        error={settings.error}
        empty={false}
        emptyText=""
      />
      {settings.data ? (
        <TenantSettingsForm
          settings={settings.data}
          pending={save.pending}
          failure={save.failure}
          message={save.message}
          onSubmit={save.submit}
        />
      ) : null}
    </>
  );
}
