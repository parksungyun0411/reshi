import { describe, expect, it } from "vitest";
import { tripDatesError } from "../calendar-date";

describe("tripDatesError", () => {
  it.each([
    ["both dates empty", "", ""],
    ["only a start", "2026-05-03", ""],
    ["only an end", "", "2026-05-03"],
    ["a trip over new year", "2026-12-30", "2027-01-02"],
    ["a day trip", "2026-05-03", "2026-05-03"],
  ])("accepts %s", (_name, start, end) => {
    expect(tripDatesError(start, end)).toBeNull();
  });

  it("refuses a day that does not exist", () => {
    expect(tripDatesError("2026-02-30", "")).toContain("없는 날짜");
    expect(tripDatesError("", "2026-02-30")).toContain("없는 날짜");
  });

  it("refuses an end before the start", () => {
    expect(tripDatesError("2026-05-10", "2026-05-03")).toContain("종료일");
  });
});
