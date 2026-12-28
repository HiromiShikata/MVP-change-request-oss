export type TenantDataExportFile = {
  fileName: string;
  mediaType: "application/zip";
  body: Uint8Array;
};

export interface TenantDataExporter {
  exportAllTenantData(tenantId: string): Promise<TenantDataExportFile>;
}
