/**
 * The well measurement's instrument, tested without a window.
 *
 * `well.e2e.ts` needs a built application, a WebDriver session and about five minutes;
 * this is everything the published section rests on that does not. The split is
 * `renderer-comparison.ts`'s, and it exists for the same reason: the arithmetic under a
 * table is the part that can be wrong for a long time without anybody noticing.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

import {
  FRAME_BUDGET_MS,
  WELL_PICTURE_DIR,
  appendWellRun,
  deltasFrom,
  deviceRectFrom,
  frameStats,
  headCommit,
  hexOf,
  methodLine,
  notTaken,
  pixelAt,
  rangeOf,
  readWellRuns,
  screenIsLocked,
  spread,
  taken,
  wellPicture,
  writeWellPicture,
  xtermVersion,
} from "./well";

// A throwaway directory, so running these neither overwrites a run's collected readings
// nor commits a picture to the repository.
const out = fs.mkdtempSync(path.join(os.tmpdir(), "tervin-well-"));

// From this file rather than from the working directory: vitest's root is `ui/` and its
// process is started at the repository root, so `process.cwd()` answers differently
// depending on which of the two a reader assumes.
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

afterAll(() => {
  fs.rmSync(out, { recursive: true, force: true });
});

describe("the frame budget every row is read against", () => {
  it("is one sixtieth of a second, which the section rounds to 16.7 ms", () => {
    expect(FRAME_BUDGET_MS).toBe(1000 / 60);
    // The document prints one decimal place. The arithmetic uses the exact sixtieth, and
    // this is the line that says the two are the same budget.
    expect(FRAME_BUDGET_MS.toFixed(1)).toBe("16.7");
  });
});

describe("the gaps between frames", () => {
  it("are the differences between timestamps, in the order they arrived", () => {
    expect(deltasFrom([0, 16, 33, 50])).toEqual([16, 17, 17]);
  });

  it("drops a repeated timestamp rather than reading it as a frame that took no time", () => {
    // Two identical `requestAnimationFrame` stamps are one frame reported twice. A zero
    // here divides into an infinite frame rate and is under every budget there is.
    expect(deltasFrom([0, 16, 16, 32])).toEqual([16, 16]);
    expect(deltasFrom([0, 16, 8, 24])).toEqual([16, 16]);
  });

  it("has nothing to say about a single timestamp", () => {
    expect(deltasFrom([12])).toEqual([]);
    expect(deltasFrom([])).toEqual([]);
  });
});

describe("what a sampling run reports", () => {
  it("counts the frames under budget rather than averaging the gaps", () => {
    // A mean would call this run 20 ms a frame and say nothing about the two stalls,
    // which are the whole question row 6 asks about twelve panes of `yes`.
    const stats = frameStats([16, 16, 16, 16, 40, 60]);
    expect(stats.frames).toBe(6);
    expect(stats.underBudget).toBe(4);
    expect(stats.fractionUnderBudget).toBeCloseTo(4 / 6, 6);
    expect(stats.maxMs).toBe(60);
    expect(stats.minMs).toBe(16);
  });

  it("takes a median, so one stall is not the number", () => {
    expect(frameStats([16, 17, 900]).medianMs).toBe(17);
  });

  it("refuses to describe a run that recorded no frames", () => {
    expect(() => frameStats([])).toThrow(/no frames/);
    expect(() => rangeOf([])).toThrow(/no values/);
  });

  it("publishes a range beside the median", () => {
    expect(rangeOf([2.4, 3.2, 2.8])).toEqual([2.4, 3.2]);
  });

  it("summarises a list of timings the one way the whole section publishes them", () => {
    // Form B's four rows published fourteen of these between them before that prototype was
    // deleted. One helper is what stops a median taken one way in one row and another way in
    // the next.
    expect(spread([2.4, 3.2, 2.8])).toEqual({ runs: 3, median: 2.8, range: [2.4, 3.2] });
  });

  it("refuses to summarise nothing, because a median of nothing reads as a measurement", () => {
    expect(() => spread([])).toThrow(/no values/);
  });
});

describe("a measurement that could not be taken", () => {
  it("has to say why, because a blank reason is the same as leaving the row out", () => {
    expect(() => notTaken("   ")).toThrow(/has to say why/);
    expect(notTaken("  the panel is not built  ")).toEqual({
      taken: false,
      reason: "the panel is not built",
    });
  });

  it("is a different shape from a reading, so neither can be read as the other", () => {
    const read = taken({ medianMs: 4 });
    expect(read.taken).toBe(true);
    expect(notTaken("no glass to time").taken).toBe(false);
  });

  it("may carry what was seen while failing, and is still not taken", () => {
    // The case row 6 is: the question was not answered, and something was watched anyway.
    // What must not happen is that carrying the observation turns the row into a reading.
    const refused = notTaken("this window paints no frames", { worstFrameMs: 32 });
    expect(refused.taken).toBe(false);
    expect(refused).toEqual({
      taken: false,
      reason: "this window paints no frames",
      observed: { worstFrameMs: 32 },
    });
  });

  it("carries no observation field at all when there was nothing to carry", () => {
    // `undefined` would serialise out of the artefact anyway; the point is that a reader
    // of `well.json` cannot tell an absent observation from one that was recorded as
    // nothing, so the key is absent rather than null.
    expect(Object.hasOwn(notTaken("no panel to time"), "observed")).toBe(false);
  });
});

describe("the sentence every number is qualified by", () => {
  it("names the machine, the commit, the xterm and the renderer", () => {
    const line = methodLine({
      machine: "Apple Silicon, macOS 26.6.2",
      commit: "d50f577",
      xterm: "6.0.0",
      renderer: "webgl",
    });
    expect(line).toContain("Apple Silicon, macOS 26.6.2");
    expect(line).toContain("commit d50f577");
    expect(line).toContain("@xterm/xterm 6.0.0");
    expect(line).toContain("webgl renderer");
  });

  it("refuses a field it was not given, rather than printing a sentence with a hole in it", () => {
    expect(() =>
      methodLine({ machine: "", commit: "d50f577", xterm: "6.0.0", renderer: "webgl" }),
    ).toThrow(/cannot omit machine/);
    expect(() =>
      methodLine({ machine: "a laptop", commit: "d50f577", xterm: " ", renderer: "webgl" }),
    ).toThrow(/cannot omit xterm/);
  });

  it("carries an instrument note when there is one and says nothing when there is not", () => {
    const bare = methodLine({
      machine: "a laptop",
      commit: "d50f577",
      xterm: "6.0.0",
      renderer: "webgl",
    });
    expect(bare.endsWith("webgl renderer.")).toBe(true);
    const noted = methodLine({
      machine: "a laptop",
      commit: "d50f577",
      xterm: "6.0.0",
      renderer: "webgl",
      note: "a temporary page hook, reverted",
    });
    expect(noted).toContain("a temporary page hook, reverted");
  });
});

describe("the version the decorations were drawn by", () => {
  it("is read off the installed package rather than off the pin in package.json", () => {
    const installed = xtermVersion();
    expect(installed).toMatch(/^\d+\.\d+\.\d+/);
    const manifest = JSON.parse(
      fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"),
    ) as { dependencies: Record<string, string> };
    // They agree today. The point of reading the package is that the row would say so if
    // they ever stopped agreeing, rather than publishing the pin as the fact.
    expect(manifest.dependencies["@xterm/xterm"]).toBe(installed);
  });

  it("names the commit the build came from", () => {
    expect(headCommit()).toMatch(/^[0-9a-f]{7,}$/);
  });

  it("answers whether the screen is locked, or says it could not tell", () => {
    // Three answers rather than two, and the third is the point: a machine where `ioreg`
    // could not be run is not a machine whose screen is unlocked. Which of the three this
    // is depends on the machine, so what is asserted is the shape.
    const locked = screenIsLocked();
    expect(locked === true || locked === false || locked === null).toBe(true);
  });
});

describe("cropping a picture out of a screenshot", () => {
  it("is in device pixels, taken from the edges rather than from the size", () => {
    expect(deviceRectFrom({ left: 10.4, top: 20.6, width: 100.2, height: 50.5 }, 2)).toEqual({
      x: 21,
      y: 41,
      width: 200,
      height: 101,
    });
  });

  it("is the rectangle itself at a ratio of one", () => {
    expect(deviceRectFrom({ left: 4, top: 8, width: 16, height: 32 }, 1)).toEqual({
      x: 4,
      y: 8,
      width: 16,
      height: 32,
    });
  });
});

describe("reading one pixel out of a frame", () => {
  const frame = {
    width: 2,
    height: 2,
    // Four pixels, RGBA, in row order: red, green, blue, and a half-transparent grey.
    data: Buffer.from([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 18, 19, 26, 128]),
  };

  it("answers the four channels at a coordinate", () => {
    expect(pixelAt(frame, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(frame, 1, 1)).toEqual([18, 19, 26, 128]);
  });

  it("refuses a coordinate outside the frame rather than reading the next row", () => {
    // Off the right edge is the mistake this catches: the flat buffer would answer the
    // first pixel of the row below, which is a colour from somewhere else on screen.
    expect(() => pixelAt(frame, 2, 0)).toThrow(/outside a 2x2 frame/);
    expect(() => pixelAt(frame, 0, -1)).toThrow(/outside/);
  });

  it("writes a pixel the way a chrome writes a colour", () => {
    expect(hexOf([18, 19, 26, 255])).toBe("#12131A");
    expect(hexOf([13, 14, 20, 128])).toBe("#0D0E14");
  });
});

describe("where the evidence pictures go", () => {
  it("is one directory, named by a slug a reader can find in a listing", () => {
    expect(wellPicture("card-opaque")).toBe(path.join(WELL_PICTURE_DIR, "card-opaque.png"));
    expect(WELL_PICTURE_DIR.endsWith(path.join("baselines", "well"))).toBe(true);
  });

  it("refuses a name that would write outside that directory", () => {
    expect(() => wellPicture("../graphite/top-bar@1440")).toThrow(/not a picture name/);
    expect(() => wellPicture("Card Opaque")).toThrow(/not a picture name/);
  });

  it("writes a sidecar beside the picture, so a frame is never evidence on its own", () => {
    const png = Buffer.from("not really a png");
    const written = writeWellPicture("probe", png, {
      shows: "a probe",
      method: "a test",
      cssWidth: 1440,
      cssHeight: 900,
      devicePixelRatio: 2,
    });
    try {
      expect(fs.readFileSync(written.picture)).toEqual(png);
      const sidecar = JSON.parse(fs.readFileSync(written.sidecar, "utf8")) as {
        shows: string;
        devicePixelRatio: number;
      };
      expect(sidecar.shows).toBe("a probe");
      expect(sidecar.devicePixelRatio).toBe(2);
    } finally {
      fs.rmSync(written.picture, { force: true });
      fs.rmSync(written.sidecar, { force: true });
    }
  });
});

describe("the file a run leaves its readings in", () => {
  it("appends, so a second run cannot replace what the first measured", () => {
    const file = path.join(out, "well.json");
    const method = methodLine({
      machine: "a laptop",
      commit: "d50f577",
      xterm: "6.0.0",
      renderer: "webgl",
    });
    appendWellRun(
      {
        form: "a",
        measurement: 1,
        title: "the blur's frame cost",
        measured_at: new Date().toISOString(),
        method,
        reading: notTaken("no blur is drawn over the well"),
      },
      file,
    );
    appendWellRun(
      {
        form: "a",
        measurement: 2,
        title: "the refresh walk",
        measured_at: new Date().toISOString(),
        method,
        reading: taken({ walkMs: [4, 5, 4] }),
      },
      file,
    );
    const runs = readWellRuns(file);
    expect(runs.map((run) => run.measurement)).toEqual([1, 2]);
    expect(runs[0]!.reading).toEqual({
      taken: false,
      reason: "no blur is drawn over the well",
    });
  });

  it("keeps the two forms' rows apart, because both number their rows from one", () => {
    const file = path.join(out, "two-forms.json");
    const method = methodLine({
      machine: "a laptop",
      commit: "50df1f9",
      xterm: "6.0.0",
      renderer: "webgl",
    });
    for (const form of ["a", "b"] as const) {
      appendWellRun(
        {
          form,
          measurement: 2,
          title: form === "a" ? "the refresh walk" : "the per-instance mount cost",
          measured_at: new Date().toISOString(),
          method,
          reading: taken({ ms: form === "a" ? 0.67 : 4.2 }),
        },
        file,
      );
    }
    const runs = readWellRuns(file);
    // Two rows called 2, and the artefact says which section each belongs to. Without the
    // form field a reader of `well.json` would have to guess, and the two rows measure
    // entirely different things.
    expect(runs.map((run) => `${run.form}${run.measurement}`)).toEqual(["a2", "b2"]);
  });

  it("starts empty rather than throwing when nothing has been collected", () => {
    expect(readWellRuns(path.join(out, "nothing-here.json"))).toEqual([]);
    fs.writeFileSync(path.join(out, "rubbish.json"), "{ not json");
    expect(readWellRuns(path.join(out, "rubbish.json"))).toEqual([]);
  });
});
