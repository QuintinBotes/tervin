import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { outputRead, REPORT_BYTES } from "./outputread";

const MIB = 1024 * 1024;

beforeEach(() => void vi.useFakeTimers({ toFake: ["performance"] }));
afterEach(() => void vi.useRealTimers());

describe("what a pane says it has parsed", () => {
  it("says nothing for a keystroke's echo, and the total once a report's worth is parsed", () => {
    const report = vi.fn(() => Promise.resolve());
    const read = outputRead(report);
    vi.advanceTimersByTime(60_000);
    read.arrive(5);
    read.parse(5);
    expect(report).not.toHaveBeenCalled();
    read.arrive(REPORT_BYTES);
    read.parse(REPORT_BYTES);
    expect(report).toHaveBeenLastCalledWith(REPORT_BYTES + 5);
  });

  it("says the same again when output arrives and a report was lost", async () => {
    const report = vi.fn(() => Promise.reject(new Error("lost")));
    const read = outputRead(report);
    read.arrive(8 * MIB);
    read.parse(8 * MIB);
    await vi.waitFor(() => expect(report).toHaveBeenCalledTimes(1));
    // Nothing more is parsed: the program is waiting, and the host lets a little through.
    report.mockImplementation(() => Promise.resolve());
    vi.advanceTimersByTime(5_000);
    read.arrive(1024);
    expect(report.mock.calls).toEqual([[8 * MIB], [8 * MIB]]);
  });

  it("answers output that arrives though xterm has parsed nothing, as in a hidden window", () => {
    const report = vi.fn(() => Promise.resolve());
    const read = outputRead(report);
    read.arrive(16 * MIB);
    expect(report).not.toHaveBeenCalled();
    vi.advanceTimersByTime(5_000);
    read.arrive(1024);
    expect(report.mock.calls).toEqual([[0]]);
  });
});
