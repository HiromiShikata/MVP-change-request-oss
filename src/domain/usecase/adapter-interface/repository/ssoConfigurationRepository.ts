import type { SsoConfiguration } from "../../../entity/ssoConfiguration";
export interface SsoConfigurationRepository {
  findByTenantId(tenantId: string): Promise<SsoConfiguration | null>;
  save(configuration: SsoConfiguration): Promise<void>;
}
