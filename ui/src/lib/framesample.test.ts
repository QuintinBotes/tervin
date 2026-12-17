import { beforeEach, describe, expect, it } from "vitest";
import { noteFrame, readFrames, resetFrames } from "./framesample";

beforeEach(() => resetFrames());

describe("the frame sampler", () => {
  it("with_no_output_the_renderer_reads_idle_nothing_to_measure", () => {
    expect(readFrames()).toEqual({ frames: 0, late: 0 });
  });

  it("a_frame_gap_over_twice_the_first_seconds_baseline_counts_as_late", () => {
    // The first second at 60 frames a second is the baseline.
    let at = 0;
    for (let i = 0; i <= 61; i++) noteFrame((at = i * 16.7));
    expect(readFrames()).toEqual({ frames: 62, late: 0 });
    noteFrame((at += 16.7));
    noteFrame((at += 40)); // over twice 16.7
    noteFrame((at += 30)); // under
    expect(readFrames()).toEqual({ frames: 3, late: 1 });
    // A pause in the output is idle, not a late frame.
    noteFrame((at += 5000));
    expect(readFrames()).toEqual({ frames: 1, late: 0 });
  });
});
