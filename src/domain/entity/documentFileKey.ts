export function documentFileKeyPrefix(tenantId: string): string {
  return `documents/${tenantId}/`;
}

export function documentFileKey(tenantId: string, documentId: string): string {
  return `${documentFileKeyPrefix(tenantId)}${documentId}`;
}
