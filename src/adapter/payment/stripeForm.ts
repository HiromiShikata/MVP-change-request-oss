export type StripeFormValue =
  | string
  | number
  | boolean
  | undefined
  | StripeFormObject
  | readonly StripeFormValue[];

export type StripeFormObject = { readonly [key: string]: StripeFormValue };

export function encodeStripeForm(params: StripeFormObject): URLSearchParams {
  const encoded = new URLSearchParams();
  appendEntries(encoded, params, "");
  return encoded;
}

function appendEntries(
  encoded: URLSearchParams,
  params: StripeFormObject,
  prefix: string,
): void {
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    appendValue(encoded, prefix === "" ? key : `${prefix}[${key}]`, value);
  }
}

function appendValue(
  encoded: URLSearchParams,
  name: string,
  value: Exclude<StripeFormValue, undefined>,
): void {
  if (Array.isArray(value)) {
    value.forEach((item: StripeFormValue, index: number) => {
      if (item !== undefined) appendValue(encoded, `${name}[${index}]`, item);
    });
    return;
  }
  if (typeof value === "object") {
    appendEntries(encoded, value as StripeFormObject, name);
    return;
  }
  encoded.append(name, String(value));
}
