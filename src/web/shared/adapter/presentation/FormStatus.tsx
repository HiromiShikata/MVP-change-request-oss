import type { FormFailure } from "../../domain/types";

export function FormStatus({
  failure,
  message,
}: {
  failure?: FormFailure | null | undefined;
  message?: string | null | undefined;
}) {
  return (
    <>
      {failure ? (
        <div
          role="alert"
          className="rounded-md border-2 border-foreground px-3 py-2 text-sm"
        >
          <p className="font-medium">{failure.message}</p>
          {failure.rows.length > 0 ? (
            <ul className="mt-1 list-disc pl-5">
              {failure.rows.map((row) => (
                <li key={`${row.line}-${row.message}`}>
                  {row.line} 行目: {row.message}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      {message ? (
        <p role="status" className="rounded-md bg-muted px-3 py-2 text-sm">
          {message}
        </p>
      ) : null}
    </>
  );
}
