export type CustomerSystemSummary = {
  id: string;
  customerId: string;
  customerName: string;
  name: string;
  product: string | null;
  version: string | null;
};
export type CustomerDetail = {
  id: string;
  name: string;
  status: "active" | "inactive";
  systems: Array<{
    id: string;
    customerId: string;
    name: string;
    product: string | null;
    version: string | null;
  }>;
};
export type CustomerPermissionScope =
  | "customer_management"
  | "document_management"
  | "change_request_intake"
  | "user_role_management";
export interface CustomerSystemRepository {
  listCustomers(
    tenantId: string,
    actorId: string,
    scopes: CustomerPermissionScope[],
  ): Promise<CustomerDetail[]>;
  getCustomer(
    tenantId: string,
    actorId: string,
    scopes: CustomerPermissionScope[],
    customerId: string,
  ): Promise<CustomerDetail | null>;
  createCustomer(
    tenantId: string,
    name: string,
    status: "active" | "inactive",
  ): Promise<CustomerDetail>;
  updateCustomer(
    tenantId: string,
    customerId: string,
    name: string,
    status: "active" | "inactive",
  ): Promise<CustomerDetail | null>;
  listSystems(
    tenantId: string,
    actorId: string,
    scopes: CustomerPermissionScope[],
  ): Promise<CustomerSystemSummary[]>;
  createSystem(
    tenantId: string,
    customerId: string,
    name: string,
    product: string | null,
    version: string | null,
  ): Promise<CustomerSystemSummary>;
  updateSystem(
    tenantId: string,
    systemId: string,
    name: string,
    product: string | null,
    version: string | null,
  ): Promise<CustomerSystemSummary | null>;
  unrestricted(
    tenantId: string,
    actorId: string,
    scopes: CustomerPermissionScope[],
  ): Promise<boolean>;
  customerAllowed(
    tenantId: string,
    actorId: string,
    referenceId: string,
    scopes: CustomerPermissionScope[],
  ): Promise<boolean>;
}
