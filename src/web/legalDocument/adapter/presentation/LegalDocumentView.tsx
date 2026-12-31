import type { LegalDocumentLine } from "../../domain/legalDocumentLines";

export type LegalDocumentViewProps = {
  title: string;
  notice: string | null;
  lines: readonly LegalDocumentLine[];
};

export function LegalDocumentView({
  title,
  notice,
  lines,
}: LegalDocumentViewProps) {
  return (
    <main className="mx-auto grid w-full max-w-3xl gap-4 p-6">
      <p className="text-sm text-muted-foreground">改修依頼管理</p>
      <h1 className="text-xl font-semibold">{title}</h1>
      {notice === null ? null : (
        <p role="status" className="rounded-md border p-3 text-sm">
          {notice}
        </p>
      )}
      <div className="grid gap-2 text-sm leading-7">
        {lines.map((line) =>
          line.text === "" ? (
            <div key={line.number} className="h-3" />
          ) : (
            <div key={line.number} className="grid gap-2">
              <p className="whitespace-pre-wrap break-words">{line.text}</p>
              {line.items.length === 0 ? null : (
                <ul className="grid list-disc gap-2 pl-6">
                  {line.items.map((item) => (
                    <li key={item} className="break-words">
                      {item}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ),
        )}
      </div>
    </main>
  );
}
