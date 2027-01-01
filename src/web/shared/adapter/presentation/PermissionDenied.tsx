import { PageHeading } from "./PageHeading";

export function PermissionDenied() {
  return (
    <section className="grid gap-3 p-8">
      <PageHeading title="権限がありません" />
      <p className="text-sm text-muted-foreground">
        テナントの Owner に、この画面を使う権限の付与を依頼してください。
      </p>
    </section>
  );
}
