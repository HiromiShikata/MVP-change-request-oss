import { useId } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function FormField({
  label,
  name,
  type = "text",
  defaultValue,
  autoComplete,
  required = true,
  minLength,
  accept,
}: {
  label: string;
  name: string;
  type?: string;
  defaultValue?: string | undefined;
  autoComplete?: string;
  required?: boolean;
  minLength?: number;
  accept?: string;
}) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        name={name}
        type={type}
        defaultValue={defaultValue}
        autoComplete={autoComplete}
        required={required}
        minLength={minLength}
        accept={accept}
        className={type === "file" ? "py-2" : undefined}
      />
    </div>
  );
}
