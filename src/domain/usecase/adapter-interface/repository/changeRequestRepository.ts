import type { ChangeRequestItemCategory, DocumentKind } from "../draftingModel";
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
  systems: CustomerSystemSummary[];
};
export type Section = {
  id: string;
  documentId: string;
  documentTitle: string;
  documentKind: DocumentKind;
  sourceUrl: string | null;
  location: string;
  body: string;
};
export type ChangeRequestItem = {
  id: string;
  category: ChangeRequestItemCategory;
  content: string;
  origin: "ai" | "manual";
  reviewStatus: "unreviewed" | "modified" | "confirmed";
  effortDays: number | null;
  sections: Section[];
};
export type ChangeRequestDetail = {
  id: string;
  title: string;
  body: string;
  receivedOn: string;
  status: string;
  customerSystemId: string | null;
  customerName: string | null;
  systemName: string | null;
  assignedUserId: string | null;
  assignedUserName: string | null;
  items: ChangeRequestItem[];
  histories: { action: string; userName: string | null; occurredAt: string }[];
  effortVisible: boolean;
};
export type ChangeRequestSummary = {
  id: string;
  title: string;
  receivedOn: string;
  status: string;
  customerSystemId: string | null;
  customerName: string | null;
  systemName: string | null;
  assignedUserId: string | null;
  assignedUserName: string | null;
};
export type ChangeRequestRecord = {
  id: string;
  tenantId: string;
  customerSystemId: string | null;
  assignedUserId: string | null;
  title: string;
  body: string;
  receivedOn: string;
  status: string;
  createdAt: string;
};
export type DraftQuotaReservation = {
  tenantId: string;
  actorId: string;
  monthStart: string;
  limit: number | null;
  occurredAt: string;
  draftRequestedHistoryId: string;
};
export type SearchSectionsQuery = {
  tenantId: string;
  customerSystemId: string | null;
};
export type ChangeRequestItemInput = {
  category: ChangeRequestItemCategory;
  content: string;
  sectionIds: string[];
  quotes: Record<string, string>;
  effortDays: number | null;
};
export type ManualChangeRequestItemInput = {
  category: "requirement" | "affected_scope" | "test_viewpoint";
  content: string;
};
export interface ChangeRequestRepository {
  customerList(tenantId: string, all: boolean): Promise<CustomerDetail[]>;
  customerGet(tenantId: string, id: string): Promise<CustomerDetail | null>;
  customerCreate(
    tenantId: string,
    name: string,
    status: "active" | "inactive",
  ): Promise<CustomerDetail>;
  customerUpdate(
    tenantId: string,
    id: string,
    name: string,
    status: "active" | "inactive",
  ): Promise<CustomerDetail>;
  systemCreate(
    tenantId: string,
    customerId: string,
    name: string,
    product: string | null,
    version: string | null,
  ): Promise<CustomerSystemSummary>;
  systemUpdate(
    tenantId: string,
    id: string,
    name: string,
    product: string | null,
    version: string | null,
  ): Promise<CustomerSystemSummary | null>;
  systems(tenantId: string): Promise<CustomerSystemSummary[]>;
  customerAllowed(
    tenantId: string,
    actorId: string,
    customerId: string,
  ): Promise<boolean>;
  documentList(tenantId: string, actorId: string): Promise<unknown[]>;
  documentGet(
    tenantId: string,
    actorId: string,
    id: string,
  ): Promise<unknown | null>;
  documentCreate(value: {
    id: string;
    tenantId: string;
    title: string;
    kind: DocumentKind;
    sourceUrl: string | null;
    sha256: string;
    ingestStatus: "succeeded" | "failed";
    ingestError: string | null;
    fileName: string;
    sections: { id: string; location: string; body: string }[];
    customerSystemIds: string[];
    createdAt: string;
  }): Promise<unknown>;
  documentByHash(tenantId: string, sha256: string): Promise<unknown | null>;
  documentRelink(
    tenantId: string,
    actorId: string,
    id: string,
    systemIds: string[],
  ): Promise<unknown>;
  sectionSearch(
    query: SearchSectionsQuery,
    queryText: string,
  ): Promise<Section[]>;
  changeRequestGet(
    tenantId: string,
    actorId: string,
    id: string,
  ): Promise<ChangeRequestDetail | null>;
  changeRequestList(
    tenantId: string,
    actorId: string,
  ): Promise<ChangeRequestSummary[]>;
  changeRequestCreate(value: ChangeRequestRecord): Promise<ChangeRequestRecord>;
  changeRequestUpdateStatus(
    tenantId: string,
    id: string,
    status: string,
  ): Promise<void>;
  changeRequestReplaceItems(
    tenantId: string,
    id: string,
    items: ChangeRequestItemInput[],
  ): Promise<void>;
  changeRequestAddItem(
    tenantId: string,
    id: string,
    item: ManualChangeRequestItemInput,
  ): Promise<ChangeRequestItem | null>;
  changeRequestAddHistory(
    tenantId: string,
    id: string,
    userId: string | null,
    action: string,
  ): Promise<void>;
  changeRequestMonthlyDraftRequests(
    tenantId: string,
    monthStart: string,
  ): Promise<number>;
  changeRequestCreateWithDraftQuota(
    value: ChangeRequestRecord,
    createdHistoryId: string,
    reservation: DraftQuotaReservation,
  ): Promise<boolean>;
  changeRequestRestartDraftWithinQuota(
    tenantId: string,
    id: string,
    reservation: DraftQuotaReservation,
  ): Promise<boolean>;
  changeRequestReleaseDraftQuota(
    tenantId: string,
    id: string,
    draftRequestedHistoryId: string,
  ): Promise<void>;
  changeRequestCustomerSystem(
    tenantId: string,
    id: string,
  ): Promise<string | null>;
  changeRequestVisible(
    tenantId: string,
    actorId: string,
    id: string,
  ): Promise<boolean>;
  changeRequestUpdateAssignee(
    tenantId: string,
    id: string,
    assignedUserId: string | null,
  ): Promise<boolean>;
  activeAssignees(tenantId: string): Promise<{ id: string; name: string }[]>;
  userCanBeAssignee(tenantId: string, userId: string): Promise<boolean>;
  changeRequestUpdateItemContent(
    tenantId: string,
    requestId: string,
    itemId: string,
    content: string,
  ): Promise<ChangeRequestItem | null>;
  changeRequestUpdateItemEffort(
    tenantId: string,
    requestId: string,
    itemId: string,
    effortDays: number | null,
  ): Promise<ChangeRequestItem | null>;
  changeRequestConfirmItem(
    tenantId: string,
    requestId: string,
    itemId: string,
  ): Promise<ChangeRequestItem | null>;
  changeRequestAllItemsConfirmed(
    tenantId: string,
    requestId: string,
  ): Promise<boolean>;
}
