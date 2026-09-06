import { afterEach, describe, expect, it, vi } from "vitest";
import { dayLabel, formatClock, formatDuration, formatElapsed } from "./time";

afterEach(() => vi.useRealTimers());

describe("an elapsed clock", () => {
  it("floors partial seconds and clamps a start ahead of the browser clock to zero", () => {
    expect(formatElapsed(-1)).toBe("0s");
    expect(formatElapsed(0)).toBe("0s");
    expect(formatElapsed(999)).toBe("0s");
    expect(formatElapsed(1000)).toBe("1s");
    expect(formatElapsed(2500)).toBe("2s");
  });

  it("carries seconds into minutes only after the full minute has elapsed", () => {
    expect(formatElapsed(59_999)).toBe("59s");
    expect(formatElapsed(60_000)).toBe("1m 00s");
    expect(formatElapsed(67_999)).toBe("1m 07s");
  });

  it("carries minutes into hours and keeps the minute remainder aligned", () => {
    expect(formatElapsed(3_599_999)).toBe("59m 59s");
    expect(formatElapsed(3_600_000)).toBe("1h 00m");
    expect(formatElapsed(3_780_000)).toBe("1h 03m");
  });

  it("keeps accumulating hours when elapsed work crosses a day", () => {
    expect(formatElapsed(86_399_999)).toBe("23h 59m");
    expect(formatElapsed(86_400_000)).toBe("24h 00m");
    expect(formatElapsed(90_180_000)).toBe("25h 03m");
  });
});

describe("a completed duration", () => {
  it("keeps measured tenths below ten seconds including measurements below a second", () => {
    expect(formatDuration(0)).toBe("0.0s");
    expect(formatDuration(400)).toBe("0.4s");
    expect(formatDuration(999)).toBe("1.0s");
    expect(formatDuration(1000)).toBe("1.0s");
    expect(formatDuration(2500)).toBe("2.5s");
    expect(formatDuration(9949)).toBe("9.9s");
    expect(formatDuration(9999)).toBe("10.0s");
  });

  it("drops tenths at ten seconds and rounds a completed measurement", () => {
    expect(formatDuration(10_000)).toBe("10s");
    expect(formatDuration(12_499)).toBe("12s");
    expect(formatDuration(12_500)).toBe("13s");
  });

  it("carries rounded seconds into minutes without ever displaying sixty seconds", () => {
    expect(formatDuration(59_499)).toBe("59s");
    expect(formatDuration(59_500)).toBe("1m 00s");
    expect(formatDuration(60_000)).toBe("1m 00s");
    expect(formatDuration(67_000)).toBe("1m 07s");
    expect(formatDuration(74_000)).toBe("1m 14s");
    expect(formatDuration(119_500)).toBe("2m 00s");
  });

  it("carries rounded minutes into hours", () => {
    expect(formatDuration(3_599_499)).toBe("59m 59s");
    expect(formatDuration(3_599_500)).toBe("1h 00m");
    expect(formatDuration(3_600_000)).toBe("1h 00m");
    expect(formatDuration(3_780_000)).toBe("1h 03m");
  });

  it("keeps completed measurements in hours when rounding crosses a day", () => {
    expect(formatDuration(86_399_499)).toBe("23h 59m");
    expect(formatDuration(86_399_500)).toBe("24h 00m");
    expect(formatDuration(86_400_000)).toBe("24h 00m");
    expect(formatDuration(90_180_000)).toBe("25h 03m");
  });
});

describe("History's clock", () => {
  it("uses local hours and minutes in a 24-hour clock without seconds", () => {
    expect(formatClock(new Date(2026, 8, 6, 8, 7, 59).toISOString())).toBe("08:07");
    expect(formatClock(new Date(2026, 8, 6, 20, 11, 1).toISOString())).toBe("20:11");
  });

  it("keeps the time visible for today's, yesterday's and older session ranges", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 6, 12));
    expect(formatClock(new Date(2026, 8, 6, 18, 1).toISOString())).toBe("18:01");
    expect(formatClock(new Date(2026, 8, 5, 18, 1).toISOString())).toBe("18:01");
    expect(formatClock(new Date(2025, 2, 3, 18, 1).toISOString())).toBe("18:01");
  });
});

describe("History's day label", () => {
  it("calls any timestamp on the current local calendar day Today", () => {
    const now = new Date(2026, 8, 6, 12).getTime();
    expect(dayLabel(new Date(2026, 8, 6, 0).toISOString(), now)).toBe("Today");
    expect(dayLabel(new Date(2026, 8, 6, 23, 59).toISOString(), now)).toBe("Today");
  });

  it("switches from Today to Yesterday at local midnight rather than after 24 hours", () => {
    const iso = new Date(2026, 8, 5, 23, 59).toISOString();
    expect(dayLabel(iso, new Date(2026, 8, 5, 23, 59, 59).getTime())).toBe("Today");
    expect(dayLabel(iso, new Date(2026, 8, 6, 0).getTime())).toBe("Yesterday");
  });

  it("recognises Yesterday across month and year boundaries", () => {
    expect(dayLabel(new Date(2026, 7, 31, 12).toISOString(), new Date(2026, 8, 1, 12).getTime()))
      .toBe("Yesterday");
    expect(dayLabel(new Date(2025, 11, 31, 12).toISOString(), new Date(2026, 0, 1, 12).getTime()))
      .toBe("Yesterday");
  });

  it("uses calendar subtraction for Yesterday across daylight-saving transitions", () => {
    // These local dates straddle Europe's spring and autumn transitions. They also
    // remain adjacent calendar days when the test runs in a zone without that transition.
    expect(dayLabel(new Date(2026, 2, 29, 12).toISOString(), new Date(2026, 2, 30, 0).getTime()))
      .toBe("Yesterday");
    expect(dayLabel(new Date(2026, 9, 24, 12).toISOString(), new Date(2026, 9, 25, 23).getTime()))
      .toBe("Yesterday");
  });

  it("uses a date without a year for older work in the current year", () => {
    const when = new Date(2026, 8, 4, 12);
    // Locale punctuation belongs to the browser; the formatter chooses which fields survive.
    const date = when.toLocaleDateString([], { month: "short", day: "numeric" });
    expect(dayLabel(when.toISOString(), new Date(2026, 8, 6, 12).getTime())).toBe(date);
  });

  it("includes the year when an older date belongs to a different year", () => {
    const when = new Date(2025, 2, 3, 12);
    const date = when.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
    expect(dayLabel(when.toISOString(), new Date(2026, 8, 6, 12).getTime())).toBe(date);
  });

  it("uses the current clock when a caller supplies no reference time", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 6, 12));
    expect(dayLabel(new Date(2026, 8, 6, 8).toISOString())).toBe("Today");
  });
});
