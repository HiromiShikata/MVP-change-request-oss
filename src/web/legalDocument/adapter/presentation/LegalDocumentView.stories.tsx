import type { Meta, StoryObj } from "@storybook/react-vite";

import { legalDocumentFieldsOf } from "../../domain/legalDocumentFieldValues";
import {
  fillLegalDocumentLines,
  LEGAL_DOCUMENT_APPROVED_TEXTS,
} from "../../domain/legalDocumentLines";
import { LegalDocumentView } from "./LegalDocumentView";

const meta = {
  title: "LegalDocumentView",
  component: LegalDocumentView,
} satisfies Meta<typeof LegalDocumentView>;
export default meta;
type Story = StoryObj<typeof meta>;

const privacyLines = fillLegalDocumentLines(
  LEGAL_DOCUMENT_APPROVED_TEXTS.privacyPolicy,
  legalDocumentFieldsOf({ status: "set", date: "2027-04-01" }),
);

export const Default: Story = {
  args: {
    title: privacyLines[0]?.text ?? "",
    notice: null,
    lines: privacyLines.slice(1),
  },
};

export const NotInForce: Story = {
  args: {
    title: privacyLines[0]?.text ?? "",
    notice:
      "この文書はまだ施行されていません。施行日が設定されるまで、利用の申込みは受け付けられません。",
    lines: fillLegalDocumentLines(
      LEGAL_DOCUMENT_APPROVED_TEXTS.privacyPolicy,
      legalDocumentFieldsOf({ status: "unset" }),
    ).slice(1),
  },
};
