export function DataState({
  loading,
  error,
  empty,
  emptyText,
}: {
  loading: boolean;
  error: string | null;
  empty: boolean;
  emptyText: string;
}) {
  if (error) {
    return (
      <p
        role="alert"
        className="rounded-md border-2 border-foreground px-3 py-2 text-sm"
      >
        {error}
      </p>
    );
  }
  if (loading) {
    return <p className="text-sm text-muted-foreground">読み込み中</p>;
  }
  if (empty) {
    return (
      <p className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
        {emptyText}
      </p>
    );
  }
  return null;
}
