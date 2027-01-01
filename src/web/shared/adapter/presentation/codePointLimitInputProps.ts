import type { FormEvent } from "react";

export function codePointLimitInputProps(maxLength: number) {
  return {
    maxLength: maxLength * 2,
    onInput: (event: FormEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const field = event.currentTarget;
      field.setCustomValidity(
        Array.from(field.value).length > maxLength
          ? `${maxLength}文字以内で入力してください`
          : "",
      );
    },
  };
}
