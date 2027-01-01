import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it } from "vitest";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/",
});
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  Node: dom.window.Node,
  Event: dom.window.Event,
  FormData: dom.window.FormData,
});
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: dom.window.navigator,
});
const { fireEvent, render, screen, cleanup } = await import(
  "@testing-library/react"
);
const { FormField } = await import(
  "@/web/shared/adapter/presentation/FormField"
);

afterEach(() => cleanup());

describe("screen input length counts characters, not UTF-16 units", () => {
  it.each([
    ["200 basic characters", "a".repeat(200), true],
    ["201 basic characters", "a".repeat(201), false],
    ["200 astral characters", "😀".repeat(200), true],
    ["201 astral characters", "😀".repeat(201), false],
  ])("%s validity", (_label, value, valid) => {
    render(<FormField label="名前" name="name" maxLength={200} />);
    const input = screen.getByLabelText("名前") as HTMLInputElement;
    input.value = value;
    fireEvent.input(input);
    expect(input.validity.valid).toBe(valid);
  });

  it("allows 200 astral characters through the browser length attribute", () => {
    render(<FormField label="名前" name="name" maxLength={200} />);
    const input = screen.getByLabelText("名前") as HTMLInputElement;
    expect(input.maxLength).toBe(400);
  });
});
