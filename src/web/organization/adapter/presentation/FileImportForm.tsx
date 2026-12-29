import { Upload } from "lucide-react";
import { useId } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

import { FileField } from "../../../shared/adapter/presentation/FileField";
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
  columns: { name: string; description: string; required: string }[];
  pending: boolean;
  failure: FormFailure | null;
  message: string | null;
  onSubmit: (file: FormData) => void;
}) {
  const fileId = useId();

  return (
    <Card className="p-4">
      <form className="grid gap-3" onSubmit={formSubmitHandler(onSubmit)}>
        <h2 className="font-semibold">{title}</h2>
        <table className="min-w-0 w-full table-auto text-sm">
          <thead>
            <tr className="border-b border-border text-left">
              <th className="w-1/4 p-2">列の名前</th>
              <th className="w-1/2 p-2">入れる内容</th>
              <th className="w-1/4 p-2">必須か</th>
            </tr>
          </thead>
          <tbody>
            {columns.map((column) => (
              <tr key={column.name} className="border-b border-border">
                <td className="whitespace-nowrap p-2 font-mono">
                  {column.name}
                </td>
                <td className="min-w-0 break-words p-2">
                  {column.description}
                </td>
                <td className="min-w-0 break-words p-2">{column.required}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <FileField
          id={`${fileId}-csv-file`}
          name="file"
          label="CSV ファイル（UTF-8）"
          accept=".csv,text/csv"
          required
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
