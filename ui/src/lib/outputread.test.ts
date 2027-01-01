import { expect, it, vi } from "vitest";
import { outputRead, REPORT_BYTES } from "./outputread";

it("says nothing for a keystroke's echo, and the total once a report's worth is parsed", () => {
  const report = vi.fn(() => Promise.resolve());
  const read = outputRead(report);
  read.parse(5);
  expect(report).not.toHaveBeenCalled();
  read.parse(REPORT_BYTES);
  expect(report.mock.calls).toEqual([[REPORT_BYTES + 5]]);
});

it("says the whole total again when it is asked after a report was lost", async () => {
  const report = vi.fn((): Promise<void> => Promise.reject(new Error("lost")));
  const read = outputRead(report);
  read.parse(8 * REPORT_BYTES);
  await Promise.resolve();
  read.say();
  expect(report.mock.calls).toEqual([[8 * REPORT_BYTES], [8 * REPORT_BYTES]]);
});
