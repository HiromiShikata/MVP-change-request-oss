import { Button } from "@/components/ui/button";

import { AppLink } from "../shared/adapter/presentation/AppLink";
import { DataState } from "../shared/adapter/presentation/DataState";
import { FormStatus } from "../shared/adapter/presentation/FormStatus";
import { navigate } from "../shared/adapter/presentation/navigation";
import { PageHeading } from "../shared/adapter/presentation/PageHeading";
import { apiRequest } from "../shared/adapter/repository/apiClient";
import { useMutation } from "../shared/adapter/repository/useMutation";
import { useResource } from "../shared/adapter/repository/useResource";
import type { TenantSummary } from "../shared/domain/types";
import {
  TenantCreateForm,
  type TenantCreateInput,
} from "./adapter/presentation/TenantCreateForm";
import { TenantList } from "./adapter/presentation/TenantList";

export function TenantListPage() {
  const tenants = useResource<{ items: TenantSummary[] }>("/api/admin/tenants");
  const update = useMutation<TenantSummary>(async (tenant) => {
    await apiRequest("PUT", `/api/admin/tenants/${tenant.id}/status`, {
      status: tenant.status === "active" ? "suspended" : "active",
    });
    await tenants.reload();
    return null;
  });
  return (
    <>
      <PageHeading title="テナント">
        <Button asChild>
          <AppLink href="/admin/tenants/new">テナントを作成</AppLink>
        </Button>
      </PageHeading>
      <FormStatus failure={update.failure} />
      <DataState
        loading={!tenants.data}
        error={tenants.error}
        empty={tenants.data?.items.length === 0}
        emptyText="テナントはありません"
      />
      {tenants.data && tenants.data.items.length > 0 ? (
        <TenantList
          tenants={tenants.data.items}
          onStatusChange={(tenant) => {
            const action = tenant.status === "active" ? "停止" : "再開";
            if (window.confirm(`${tenant.name} を${action}しますか`)) {
              void update.submit(tenant);
            }
          }}
        />
      ) : null}
    </>
  );
}

export function TenantCreatePage() {
  const create = useMutation<TenantCreateInput>(async (input) => {
    await apiRequest("POST", "/api/admin/tenants", input);
    navigate("/admin/tenants");
    return null;
  });
  return (
    <>
      <PageHeading title="テナントの作成" />
      <TenantCreateForm
        pending={create.pending}
        failure={create.failure}
        onSubmit={create.submit}
      />
    </>
  );
}
