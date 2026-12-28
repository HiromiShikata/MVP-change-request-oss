import type { FormEvent } from "react";

export function formSubmitHandler(handle: (data: FormData) => void) {
  return (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    handle(new FormData(event.currentTarget));
  };
}

export function formText(data: FormData, name: string): string {
  const value = data.get(name);
  return typeof value === "string" ? value : "";
}

export function formList(data: FormData, name: string): string[] {
  return data.getAll(name).filter((value) => typeof value === "string");
}
