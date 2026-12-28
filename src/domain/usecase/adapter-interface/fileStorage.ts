export interface FileStorage {
  put(key: string, value: Uint8Array): Promise<unknown>;
}
