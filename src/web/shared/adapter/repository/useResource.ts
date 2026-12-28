import { useCallback, useEffect, useState } from "react";

import { apiRequest } from "./apiClient";

export type Resource<T> = {
  data: T | null;
  error: string | null;
  reload: () => Promise<void>;
};

export function useResource<T>(path: string | null): Resource<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    if (!path) {
      setData(null);
      setError(null);
      return;
    }
    try {
      setData(await apiRequest<T>("GET", path));
      setError(null);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  }, [path]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, error, reload };
}
