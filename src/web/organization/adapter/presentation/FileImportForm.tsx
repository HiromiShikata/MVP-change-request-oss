import { Upload } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

import { FormField } from "../../../shared/adapter/presentation/FormField";
import { FormStatus } from "../../../shared/adapter/presentation/FormStatus";
import { formSubmitHandler } from "../../../shared/adapter/presentation/formValues";
import type { FormFailure } from "../../../shared/domain/types";

export function FileImportForm({
  title,
  columns,
  pending,
  failure,
  message,
  onSubmit,
}: {
  title: string;
  columns: string;
  pending: boolean;
  failure: FormFailure | null;
  message: string | null;
  onSubmit: (file: FormData) => void;
}) {
  return (
    <Card className="p-4">
      <form className="grid gap-3" onSubmit={formSubmitHandler(onSubmit)}>
        <h2 className="font-semibold">{title}</h2>
        <code className="rounded-md bg-muted px-3 py-2 text-xs break-all">
          {columns}
        </code>
        <FormField
          label="CSV ファイル（UTF-8）"
          name="file"
          type="file"
          accept=".csv,text/csv"
        />
        <FormStatus failure={failure} message={message} />
        <Button type="submit" disabled={pending} className="justify-self-start">
          <Upload />
          取り込む
        </Button>
      </form>
    </Card>
  );
}
