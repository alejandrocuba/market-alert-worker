import { describe, expect, it } from "vitest";
import { countBusinessDaysBetween, getNewYorkParts, isUsMarketOpenWindow } from "../src/time";

describe("time helpers", () => {
  it("handles EST and EDT market open windows accurately", () => {
    // Winter (EST = UTC-5): 2026-01-12 is Monday. 14:30 UTC = 09:30 EST
    expect(isUsMarketOpenWindow(Date.parse("2026-01-12T14:29:00Z"))).toBe(false);
    expect(isUsMarketOpenWindow(Date.parse("2026-01-12T14:30:00Z"))).toBe(true);
    expect(isUsMarketOpenWindow(Date.parse("2026-01-12T21:00:00Z"))).toBe(true);
    expect(isUsMarketOpenWindow(Date.parse("2026-01-12T21:01:00Z"))).toBe(false);

    // Summer (EDT = UTC-4): 2026-07-13 is Monday. 13:30 UTC = 09:30 EDT, 20:00 UTC = 16:00 EDT
    expect(isUsMarketOpenWindow(Date.parse("2026-07-13T13:30:00Z"))).toBe(true);
    expect(isUsMarketOpenWindow(Date.parse("2026-07-13T20:00:00Z"))).toBe(true);
    expect(isUsMarketOpenWindow(Date.parse("2026-07-13T20:01:00Z"))).toBe(false);

    // Weekend
    expect(isUsMarketOpenWindow(Date.parse("2026-07-11T15:00:00Z"))).toBe(false);
  });

  it("formats New York date parts", () => {
    const parts = getNewYorkParts(Date.parse("2026-01-12T15:00:00Z"));
    expect(parts.dateStr).toBe("2026-01-12");
    expect(parts.weekday).toBe("Mon");
    expect(parts.hour).toBe(10);
  });

  it("counts business days between two dates", () => {
    // Mon Jan 5 to Fri Jan 16 = 9 business days; Mon Jan 19 = 10 business days
    expect(countBusinessDaysBetween("2026-01-05", "2026-01-16")).toBe(9);
    expect(countBusinessDaysBetween("2026-01-05", "2026-01-19")).toBe(10);
    expect(countBusinessDaysBetween("2026-01-05", "2026-01-05")).toBe(0);
  });
});
