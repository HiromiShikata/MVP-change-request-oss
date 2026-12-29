import { type ChangeEventHandler, useEffect, useRef, useState } from "react";

export function FileField({
  id,
  name,
  label,
  accept,
  required = false,
  disabled = false,
  onChange,
}: {
  id: string;
  name: string;
  label: string;
  accept?: string;
  required?: boolean;
  disabled?: boolean;
  onChange?: ChangeEventHandler<HTMLInputElement>;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");

  useEffect(() => {
    const form = inputRef.current?.form;
    if (!form) return;
    const reset = () => setFileName("");
    form.addEventListener("reset", reset);
    return () => form.removeEventListener("reset", reset);
  }, []);

  const handleChange: ChangeEventHandler<HTMLInputElement> = (event) => {
    setFileName(event.target.files?.[0]?.name ?? "");
    onChange?.(event);
  };

  return (
    <div className="grid gap-1.5">
      <label htmlFor={id}>{label}</label>
      <div className="relative flex min-w-0 flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          id={id}
          name={name}
          type="file"
          accept={accept}
          required={required}
          disabled={disabled}
          onChange={handleChange}
          aria-label={label}
          className="sr-only"
        />
        <button
          type="button"
          className="shrink-0 rounded-md border border-border px-3 py-2 text-sm"
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
        >
          ファイルを選択
        </button>
        <span className="min-w-0 max-w-full break-words text-sm text-muted-foreground">
          {fileName || "選択されていません"}
        </span>
      </div>
    </div>
  );
}
