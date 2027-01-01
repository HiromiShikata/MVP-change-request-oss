import { describe, expect, it } from "vitest";

import { todayInJapanDate } from "./todayInJapanDate";

describe("todayInJapanDate", () => {
  it.each([
    ["2026-12-31T14:59:59.999Z", "2026-12-31"],
    ["2026-12-31T15:00:00.000Z", "2027-01-01"],
    ["2027-01-01T00:00:00.000Z", "2027-01-01"],
    ["2027-01-01T10:05:00.000Z", "2027-01-01"],
    ["2027-02-28T15:30:00.000Z", "2027-03-01"],
  ])("returns the Japan date for %s as %s", (instant, expected) => {
    expect(todayInJapanDate(new Date(instant))).toBe(expected);
  });
});
