import { DomainError } from "./domainError";

export type SubscriptionReturnUrls = {
  checkoutSuccessUrl: string;
  checkoutCancelUrl: string;
  billingPortalReturnUrl: string;
};

export function subscriptionReturnUrlsBuild(
  publicOrigin: string,
): SubscriptionReturnUrls {
  const origin = subscriptionPublicOriginParse(publicOrigin);
  return {
    checkoutSuccessUrl: `${origin}/billing/checkout/return`,
    checkoutCancelUrl: `${origin}/billing`,
    billingPortalReturnUrl: `${origin}/billing`,
  };
}

function subscriptionPublicOriginParse(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new DomainError("invalid", "公開のオリジンが URL ではありません");
  }
  const isHttpsOrLocalHttp =
    url.protocol === "https:" ||
    (url.protocol === "http:" && url.hostname === "localhost");
  if (!isHttpsOrLocalHttp || url.origin !== value)
    throw new DomainError(
      "invalid",
      "公開のオリジンは https のオリジンだけです（パス、クエリ、末尾の / は含めません）",
    );
  return url.origin;
}
