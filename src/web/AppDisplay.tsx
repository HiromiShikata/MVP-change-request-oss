import type { ReactNode } from "react";
import { DataState } from "./shared/adapter/presentation/DataState";

export function AppDisplay({
  loading,
  error,
  children,
}: {
  loading: boolean;
  error: string | null;
  children: ReactNode;
}) {
  if (loading || error) {
    return (
      <div className="p-6">
        <DataState loading={loading} error={error} empty={false} emptyText="" />
      </div>
    );
  }
  return children;
}
