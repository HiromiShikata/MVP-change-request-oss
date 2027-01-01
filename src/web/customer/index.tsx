import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { codePointLimitInputProps } from "@/web/shared/adapter/presentation/codePointLimitInputProps";
import { AppLink } from "../shared/adapter/presentation/AppLink";
import { DataState } from "../shared/adapter/presentation/DataState";
import { FormStatus } from "../shared/adapter/presentation/FormStatus";
import {
  formSubmitHandler,
  formText,
} from "../shared/adapter/presentation/formValues";
import { PageHeading } from "../shared/adapter/presentation/PageHeading";
import { apiRequest } from "../shared/adapter/repository/apiClient";
import { useMutation } from "../shared/adapter/repository/useMutation";
import { useResource } from "../shared/adapter/repository/useResource";
import { actorCanAccess, routeMatch } from "../shared/domain/route";
import type { Actor } from "../shared/domain/types";

type System = {
  id: string;
  customerId: string;
  name: string;
  product: string | null;
  version: string | null;
};
type Customer = {
  id: string;
  name: string;
  status: "active" | "inactive";
  systems: System[];
};
type CustomerResponse = { items: Customer[] };

function CustomerForm({
  customer,
  onSaved,
}: {
  customer?: Customer;
  onSaved: () => void;
}) {
  const mutation = useMutation(
    async (data: { name: string; status: string }) => {
      await apiRequest(
        customer ? "PUT" : "POST",
        customer ? `/api/customers/${customer.id}` : "/api/customers",
        data,
      );
      onSaved();
      return "保存しました";
    },
  );
  return (
    <form
      className="grid max-w-xl gap-4"
      onSubmit={formSubmitHandler(
        (data) =>
          void mutation.submit({
            name: formText(data, "name"),
            status: formText(data, "status"),
          }),
      )}
    >
      <div className="grid gap-1.5">
        <Label htmlFor="customer-name">顧客名</Label>
        <Input
          id="customer-name"
          name="name"
          defaultValue={customer?.name}
          {...codePointLimitInputProps(200)}
          required
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="customer-status">状態</Label>
        <Select
          id="customer-status"
          name="status"
          defaultValue={customer?.status ?? "active"}
        >
          <option value="active">有効</option>
          <option value="inactive">停止</option>
        </Select>
      </div>
      <button
        type="submit"
        className="h-9 rounded-md bg-primary px-4 text-sm text-primary-foreground disabled:opacity-50"
        disabled={mutation.pending}
      >
        保存
      </button>
      <FormStatus failure={mutation.failure} message={mutation.message} />
    </form>
  );
}

export function SystemForm({
  customerId,
  system,
  onSaved,
}: {
  customerId: string;
  system?: System;
  onSaved: () => void;
}) {
  const mutation = useMutation(
    async (data: {
      name: string;
      product: string | null;
      version: string | null;
    }) => {
      await apiRequest(
        system ? "PUT" : "POST",
        system
          ? `/api/customers/${customerId}/systems/${system.id}`
          : `/api/customers/${customerId}/systems`,
        data,
      );
      onSaved();
      return "保存しました";
    },
  );
  return (
    <form
      className="grid gap-3 rounded-md border border-border p-3"
      onSubmit={formSubmitHandler(
        (data) =>
          void mutation.submit({
            name: formText(data, "name"),
            product: formText(data, "product") || null,
            version: formText(data, "version") || null,
          }),
      )}
    >
      <div className="grid gap-1.5">
        <Label htmlFor={`${system?.id ?? "new"}-name`}>システム名</Label>
        <textarea
          id={`${system?.id ?? "new"}-name`}
          name="name"
          defaultValue={system?.name}
          {...codePointLimitInputProps(200)}
          rows={3}
          className="min-h-10 w-full min-w-0 resize-y rounded-md border border-input bg-background px-3 py-2 text-sm whitespace-normal break-words outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          required
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${system?.id ?? "new"}-product`}>製品</Label>
        <Input
          id={`${system?.id ?? "new"}-product`}
          name="product"
          defaultValue={system?.product ?? ""}
          {...codePointLimitInputProps(200)}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${system?.id ?? "new"}-version`}>バージョン</Label>
        <Input
          id={`${system?.id ?? "new"}-version`}
          name="version"
          defaultValue={system?.version ?? ""}
          {...codePointLimitInputProps(200)}
        />
      </div>
      <button
        type="submit"
        className="h-9 rounded-md border border-border px-4 text-sm"
        disabled={mutation.pending}
      >
        保存
      </button>
      <FormStatus failure={mutation.failure} message={mutation.message} />
    </form>
  );
}

export function App({ actor }: { actor: Actor }) {
  const path = window.location.pathname;
  const match = routeMatch("/customers/*", path);
  const id = match?.[0] ?? null;
  const isNew = path === "/customers/new";
  const list = useResource<CustomerResponse>("/api/customers");
  const customer = list.data?.items.find((item) => item.id === id);
  const [newSystem, setNewSystem] = useState(false);
  const content = (
    <>
      <PageHeading title={isNew ? "顧客の追加" : id ? "顧客の編集" : "顧客"}>
        {!id && !isNew && actorCanAccess(actor, "customer_management") ? (
          <AppLink
            href="/customers/new"
            className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground"
          >
            顧客を追加
          </AppLink>
        ) : null}
      </PageHeading>
      <DataState
        loading={!list.data}
        error={list.error}
        empty={
          !id && !isNew && Boolean(list.data && list.data.items.length === 0)
        }
        emptyText="顧客はありません"
      />
      {isNew ? (
        <CustomerForm
          onSaved={() => {
            window.history.pushState(null, "", "/customers");
            void list.reload();
          }}
        />
      ) : id ? (
        customer ? (
          <section className="grid gap-6">
            <CustomerForm
              customer={customer}
              onSaved={() => void list.reload()}
            />
            <div className="grid gap-3">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold">導入システム</h2>
                <button
                  type="button"
                  className="rounded-md border border-border px-3 py-2 text-sm"
                  onClick={() => setNewSystem((value) => !value)}
                >
                  システムを追加
                </button>
              </div>
              {newSystem ? (
                <SystemForm
                  customerId={customer.id}
                  onSaved={() => {
                    setNewSystem(false);
                    void list.reload();
                  }}
                />
              ) : null}
              {customer.systems.map((system) => (
                <SystemForm
                  key={system.id}
                  customerId={customer.id}
                  system={system}
                  onSaved={() => void list.reload()}
                />
              ))}
            </div>
          </section>
        ) : (
          <p>顧客が見つかりません</p>
        )
      ) : (
        <ul className="grid gap-3">
          {list.data?.items.map((item) => (
            <li key={item.id} className="rounded-md border border-border p-4">
              <AppLink
                href={`/customers/${item.id}`}
                className="font-medium underline"
              >
                {item.name}
              </AppLink>
              <span className="ml-3 text-sm text-muted-foreground">
                {item.status === "active" ? "有効" : "停止"}
              </span>
              <div className="mt-2 text-sm text-muted-foreground">
                {item.systems.map((system) => system.name).join("、") ||
                  "システムなし"}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
  return actor.isSuperAdmin ||
    (isNew && !actorCanAccess(actor, "customer_management")) ? (
    <p className="p-8">権限がありません</p>
  ) : (
    content
  );
}
