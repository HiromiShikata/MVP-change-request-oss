import { useState } from "react";
import { sectionTextExcerpt } from "../../../../domain/entity/sectionText";
import { AppLink } from "../../../shared/adapter/presentation/AppLink";
import { MarkdownText } from "../../../shared/adapter/presentation/MarkdownText";
import { sectionLocationText } from "../../../shared/adapter/presentation/sectionLocationText";

export type DocumentSectionCitationSection = {
  id: string;
  documentId: string;
  documentTitle: string;
  location: string;
  body: string;
  quote: string;
  sourceUrl: string | null;
};

export function DocumentSectionCitation({
  section,
}: {
  section: DocumentSectionCitationSection;
}) {
  const [expanded, setExpanded] = useState(false);
  const excerpt = section.quote || sectionTextExcerpt(section.body, 200);
  const hasOverflow = excerpt.length < section.body.length;
  const body = expanded ? section.body : excerpt;

  return (
    <div className="grid min-w-0 gap-2 rounded-md bg-muted p-3 text-sm">
      <AppLink
        className="min-w-0 break-words font-medium underline"
        href={`/documents/${section.documentId}#section-${section.id}`}
      >
        <span>{section.documentTitle}</span> /{" "}
        <span>{sectionLocationText(section.location)}</span>
      </AppLink>
      <MarkdownText source={body} />
      {hasOverflow ? (
        <button
          type="button"
          className="w-fit rounded-md border border-border px-2 py-1 text-sm"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? "閉じる" : "全文を表示"}
        </button>
      ) : null}
      {section.sourceUrl ? (
        <a className="break-all underline" href={section.sourceUrl}>
          出典
        </a>
      ) : null}
    </div>
  );
}
