import type { LegalDocumentFields } from "./legalDocumentLines";

// Destinations the user's browser sends data to. Found by reading the
// front-end code (no third-party script, font, image or stylesheet host) and
// by recording the requests of the sign-in and privacy pages against the local
// app: every request went to the application's own origin, which is the only
// destination before the payment screen exists.
export const EXTERNAL_TRANSMISSION_LIST: readonly string[] = [
  "本サービス（利用者が開く本サービスの URL）: 画面の表示、ログイン、利用者が入力した情報（氏名、メールアドレス、パスワード、依頼の内容など）の送信。目的: 本サービスの提供と利用者の認証。",
  "Cloudflare, Inc.（本サービスの配信基盤）: 本サービスの画面と、上の送信の通信の配信。目的: 本サービスの配信。",
  "Stripe, Inc.（支払い画面）: クレジットカードでの支払いの時に、利用者のブラウザを Stripe Checkout の画面へ移動させる。カード情報は利用者が Stripe の画面に入力し、本サービスの画面には送られない。目的: 利用料金の支払い。",
];

export const OPERATING_ENVIRONMENT =
  "次のブラウザの、それぞれ記載の版以降（Cookie と JavaScript を有効にしてください）: Google Chrome 111 以降、Microsoft Edge 111 以降、Mozilla Firefox 128 以降、Safari 16.4 以降（iPhone と iPad の Safari を含む）";

export function legalDocumentFieldsOf(
  effectiveDate: LegalDocumentFields["effectiveDate"],
): LegalDocumentFields {
  return {
    effectiveDate,
    externalTransmissions: EXTERNAL_TRANSMISSION_LIST,
    operatingEnvironment: OPERATING_ENVIRONMENT,
  };
}
