import type { Organization } from "../../../entity/organization";

export interface OrganizationRepository {
  list(tenantId: string): Promise<Organization[]>;
  findById(tenantId: string, id: string): Promise<Organization | null>;
  findByCode(tenantId: string, code: string): Promise<Organization | null>;
  create(
    tenantId: string,
    organization: Organization,
    createdAt: string,
  ): Promise<void>;
  update(organization: Organization): Promise<void>;
  delete(id: string): Promise<void>;
}
