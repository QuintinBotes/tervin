/**
 * What the comparison primitive says about real PNG bytes.
 *
 * Nothing here is mocked, because the decode-and-compare path is the thing under
 * test. Every frame in this file is encoded to PNG bytes and decoded back before any
 * claim is made about it, the diff image is written to a real file and read in again,
 * and the one PNG that has to come from somewhere other than the encoder under test is
 * assembled here by hand out of `node:zlib` — 8-bit greyscale, which also exercises
 * the normalisation to RGBA that a screenshot would never reach.
 *
 * Two of these tests exist to keep a comment honest rather than to catch a bug.
 * `DEFAULT_COLOUR_THRESHOLD` claims a measured boundary and
 * `DEFAULT_MAX_DIFFERING_FRACTION` claims that a single pixel is a failure; a constant
 * whose stated reasoning has drifted from its behaviour is worse than one with no
 * comment at all.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_COLOUR_THRESHOLD,
  compare,
  crop,
  decode,
  encode,
  type DeviceRect,
  type Image,
} from "./image";

/** A frame of one colour, as a real encode/decode round trip rather than a literal. */
function solid(width: number, height: number, colour: readonly number[]): Image {
  const data = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = colour[0] ?? 0;
    data[i * 4 + 1] = colour[1] ?? 0;
    data[i * 4 + 2] = colour[2] ?? 0;
    data[i * 4 + 3] = colour[3] ?? 255;
  }
  return decode(encode({ width, height, data }));
}

/** The same frame with one rectangle repainted, again through PNG bytes. */
function repainted(base: Image, rect: DeviceRect, colour: readonly number[]): Image {
  const data = Buffer.from(base.data);
  for (let y = rect.y; y < rect.y + rect.height; y++) {
    for (let x = rect.x; x < rect.x + rect.width; x++) {
      const i = (y * base.width + x) * 4;
      data[i] = colour[0] ?? 0;
      data[i + 1] = colour[1] ?? 0;
      data[i + 2] = colour[2] ?? 0;
      data[i + 3] = colour[3] ?? 255;
    }
  }
  return decode(encode({ width: base.width, height: base.height, data }));
}

/** One pixel as four numbers, so a failure prints the colour rather than a buffer. */
function pixelAt(image: Image, x: number, y: number): number[] {
  const i = (y * image.width + x) * 4;
  return Array.from(image.data.subarray(i, i + 4));
}

const WHITE = [255, 255, 255, 255];
const PAPER = [242, 239, 232, 255];
/** `--tervin-surface` and `--tervin-ink` under Paper: what a glyph is drawn out of. */
const RAIL_FILL = [237, 233, 224];
const INK = [24, 26, 25];

/**
 * A rasterised glyph edge: a diagonal boundary between fill and ink, blended across four
 * pixels the way a text renderer blends one.
 *
 * Every surface this suite photographs is text on a fill, and that is the field pixelmatch
 * behaves differently on — its anti-aliasing detection reads a pixel's *neighbourhood*, so
 * it fires along an edge and cannot fire in the middle of a solid field. A claim about the
 * comparison made only on solid colour is a claim about the one condition none of the
 * twelve committed pictures meet.
 */
function glyphEdge(size = 32): Image {
  const data = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Coverage of the ink over this pixel: 0 well before the edge, 1 well after it,
      // ramped across four pixels in between.
      const covered = Math.min(1, Math.max(0, (x + y - 20) / 4));
      const at = (y * size + x) * 4;
      for (let channel = 0; channel < 3; channel++) {
        data[at + channel] = Math.round(
          RAIL_FILL[channel]! * (1 - covered) + INK[channel]! * covered,
        );
      }
      data[at + 3] = 255;
    }
  }
  return decode(encode({ width: size, height: size, data }));
}

/** Where the changed square sits in the 32x32 pair used by most of these claims. */
const CHANGED: DeviceRect = { x: 8, y: 8, width: 8, height: 8 };

function changedPair(): { before: Image; after: Image } {
  const before = solid(32, 32, WHITE);
  return { before, after: repainted(before, CHANGED, [200, 40, 40, 255]) };
}

const scratch: string[] = [];

afterEach(() => {
  while (scratch.length > 0) fs.rmSync(scratch.pop()!, { recursive: true, force: true });
});

/** Removed after the case that asked for it, so runs do not pile up in `$TMPDIR` (#400). */
function tempDir(name: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `tervin-image-${name}-`));
  scratch.push(dir);
  return dir;
}

describe("A PNG that goes through this module", () => {
  it("comes_back_from_an_encode_and_decode_round_trip_pixel_for_pixel", () => {
    // Every channel value that matters at once: the extremes, an odd mid-tone, and a
    // partly transparent pixel — the overlay scrim is translucent, so a round trip
    // that silently flattened alpha would lose exactly the surface this lane will
    // photograph most often.
    const width = 3;
    const height = 2;
    const pixels = [
      [0, 0, 0, 255],
      [255, 255, 255, 255],
      [242, 239, 232, 255],
      [20, 21, 20, 128],
      [37, 99, 148, 1],
      [255, 0, 0, 0],
    ];
    const data = Buffer.from(pixels.flat());

    const round = decode(encode({ width, height, data }));

    expect(round.width).toBe(width);
    expect(round.height).toBe(height);
    expect(Array.from(round.data)).toEqual(Array.from(data));
  });

  it("decodes_a_png_this_module_did_not_write_and_normalises_it_to_rgba", () => {
    // Assembled from node:zlib rather than from `encode`, so the decoder is read
    // against the format instead of against its own encoder. 8-bit greyscale is the
    // point: a decoder that handed back one byte per pixel would pass every other test
    // in this file and then hand pixelmatch a buffer a quarter the length it expects.
    const png = greyscalePng(4, 2, [
      [0, 64, 128, 255],
      [255, 128, 64, 0],
    ]);

    const image = decode(png);

    expect([image.width, image.height]).toEqual([4, 2]);
    expect(image.data.length).toBe(4 * 2 * 4);
    expect(pixelAt(image, 0, 0)).toEqual([0, 0, 0, 255]);
    expect(pixelAt(image, 2, 0)).toEqual([128, 128, 128, 255]);
    expect(pixelAt(image, 3, 1)).toEqual([0, 0, 0, 255]);
  });

  it("is_refused_when_its_buffer_is_not_the_length_its_dimensions_claim", () => {
    expect(() => encode({ width: 4, height: 4, data: Buffer.alloc(4 * 4 * 3) })).toThrow(
      /4x4 frame is 64 bytes of RGBA; this one has 48/,
    );
  });
});

describe("Two frames that differ in one square", () => {
  it("report_exactly_that_squares_pixels_and_nothing_around_it", () => {
    const { before, after } = changedPair();

    const result = compare(before, after);

    expect(result.differing).toBe(CHANGED.width * CHANGED.height);
    expect(result.total).toBe(32 * 32);
    expect(result.comparable).toBe(32 * 32);
    expect(result.withinTolerance).toBe(false);
  });

  it("produce_a_diff_png_that_marks_the_changed_square_and_leaves_the_rest_alone", () => {
    const { before, after } = changedPair();
    const dir = tempDir("diff");

    // Written and read back rather than asserted in memory: the diff's whole job is to
    // be a file a person opens after a red run, and an image that is only ever held in
    // a Buffer has not been shown to survive being one.
    const file = path.join(dir, "one-square.png");
    fs.writeFileSync(file, encode(compare(before, after).diff));
    const diff = decode(fs.readFileSync(file));

    expect([diff.width, diff.height]).toEqual([32, 32]);
    const marked: string[] = [];
    for (let y = 0; y < diff.height; y++) {
      for (let x = 0; x < diff.width; x++) {
        const [r, g, b] = pixelAt(diff, x, y);
        // pixelmatch paints a differing pixel in flat red and everything else as the
        // first frame faded towards white; on a white frame that is white.
        if (r === 255 && g === 0 && b === 0) marked.push(`${x},${y}`);
      }
    }

    const expected: string[] = [];
    for (let y = CHANGED.y; y < CHANGED.y + CHANGED.height; y++) {
      for (let x = CHANGED.x; x < CHANGED.x + CHANGED.width; x++) expected.push(`${x},${y}`);
    }
    expect(marked.sort()).toEqual(expected.sort());
    expect(pixelAt(diff, 0, 0)).toEqual(WHITE);
    expect(pixelAt(diff, CHANGED.x - 1, CHANGED.y)).toEqual(WHITE);
  });

  it("are_refused_with_both_sizes_named_when_the_window_was_not_the_same_size", () => {
    // The failure a real baseline run hits first, and pixelmatch's own message for it
    // ("Image sizes do not match") does not say which two sizes, which is the only
    // thing the reader needs.
    expect(() => compare(solid(32, 32, WHITE), solid(32, 33, WHITE))).toThrow(
      /Cannot compare a 32x32 frame with a 32x33 one/,
    );
  });
});

describe("An ignore rectangle", () => {
  it("brings_the_difference_under_it_to_zero", () => {
    const { before, after } = changedPair();

    const result = compare(before, after, { ignore: [CHANGED] });

    expect(result.differing).toBe(0);
    expect(result.ignored).toBe(CHANGED.width * CHANGED.height);
    expect(result.comparable).toBe(32 * 32 - CHANGED.width * CHANGED.height);
    expect(result.fraction).toBe(0);
    expect(result.withinTolerance).toBe(true);
  });

  it("renders_in_the_diff_exactly_like_any_other_unchanged_region_rather_than_as_a_hole", () => {
    // An ignored region that came back black, transparent or marked would make the
    // diff hardest to read exactly where a person is working out what they told it to
    // skip. Asserted against a pixel outside the rectangle rather than against a
    // literal colour, because pixelmatch fades the whole unchanged frame towards white
    // and the claim is that the ignored region went through the same treatment.
    const before = solid(32, 32, PAPER);
    const after = repainted(before, CHANGED, [200, 40, 40, 255]);

    const diff = decode(encode(compare(before, after, { ignore: [CHANGED] }).diff));

    const untouched = pixelAt(diff, 0, 0);
    expect(pixelAt(diff, CHANGED.x + 1, CHANGED.y + 1)).toEqual(untouched);
    expect(untouched[3]).toBe(255);
  });

  it("beside_the_change_does_not_hide_it", () => {
    // The mistake this catches is an ignore applied to the whole frame instead of to
    // its rectangle, which would make every comparison in the suite pass.
    const { before, after } = changedPair();

    const result = compare(before, after, { ignore: [{ x: 0, y: 0, width: 8, height: 8 }] });

    expect(result.differing).toBe(CHANGED.width * CHANGED.height);
    expect(result.ignored).toBe(64);
  });

  it("counts_its_pixels_once_where_two_rectangles_overlap", () => {
    // Two rects naming overlapping regions is what happens as a scenario accretes
    // reasons, and summing their areas would report more ignored pixels than the frame
    // has — which would then understate `comparable` and inflate every fraction.
    const before = solid(16, 16, WHITE);
    const after = repainted(before, { x: 12, y: 12, width: 4, height: 4 }, [0, 0, 0, 255]);

    const result = compare(before, after, {
      ignore: [
        { x: 0, y: 0, width: 8, height: 8 },
        { x: 4, y: 4, width: 8, height: 8 },
      ],
    });

    expect(result.ignored).toBe(64 + 64 - 16);
    expect(result.comparable).toBe(16 * 16 - result.ignored);
    expect(result.differing).toBe(16);
  });

  it("that_runs_past_the_frame_is_refused_rather_than_quietly_clamped", () => {
    const before = solid(16, 16, WHITE);

    expect(() => compare(before, before, { ignore: [{ x: 12, y: 0, width: 8, height: 4 }] })).toThrow(
      /An ignore rectangle of 8x4 at \(12, 0\) does not lie inside a 16x16 frame/,
    );
  });

  it("covering_the_whole_frame_reports_no_difference_rather_than_a_match", () => {
    // 0/0 is not 0. A scenario that ignored everything has been told nothing, and the
    // numbers beside `withinTolerance` are what say so.
    const { before, after } = changedPair();

    const result = compare(before, after, {
      ignore: [{ x: 0, y: 0, width: 32, height: 32 }],
    });

    expect(result.comparable).toBe(0);
    expect(result.ignored).toBe(32 * 32);
    expect(result.fraction).toBe(0);
  });
});

describe("The default bounds", () => {
  it("admit_a_five_unit_channel_drift_and_count_a_six_unit_one", () => {
    // The measurement `DEFAULT_COLOUR_THRESHOLD`'s comment quotes. If pixelmatch
    // changes its distance function, or somebody edits the constant, the number
    // written up there stops being true and this is what says so.
    const base = solid(8, 8, [128, 128, 128, 255]);
    const drifted = (units: number) =>
      solid(8, 8, [128 + units, 128 + units, 128 + units, 255]);

    expect(compare(base, drifted(5)).differing).toBe(0);
    expect(compare(base, drifted(6)).differing).toBe(8 * 8);
    expect(DEFAULT_COLOUR_THRESHOLD).toBe(0.02);
  });

  it("cannot_separate_two_palette_tokens_a_single_unit_apart_and_a_caller_that_must_says_so", () => {
    // Stated as a test because it is the cost of the threshold and the sort of thing a
    // reader assumes away. #171918 and #181A19 are both real surface tokens.
    const one = solid(8, 8, [23, 25, 24, 255]);
    const other = solid(8, 8, [24, 26, 25, 255]);

    expect(compare(one, other).differing).toBe(0);
    expect(compare(one, other, { colourThreshold: 0 }).differing).toBe(8 * 8);
  });

  it("treat_one_surviving_pixel_in_a_megapixel_frame_as_a_failure", () => {
    // The claim in `DEFAULT_MAX_DIFFERING_FRACTION`: noise is named in `ignore`, never
    // absorbed by a budget, because the regressions this lane exists to catch are this
    // small. A megapixel is the right order for a window — a real 1400x900 one captured
    // at 2x is five times this — and one pixel in it still has to be a failure.
    //
    // On a solid field, which is the easy half. The claim only holds where it is needed
    // once the test below it holds too: this frame is the one condition under which
    // pixelmatch's anti-aliasing detection cannot fire.
    const before = solid(1024, 1024, WHITE);
    const after = repainted(before, { x: 500, y: 500, width: 1, height: 1 }, [0, 0, 0, 255]);

    const result = compare(before, after);

    expect(result.differing).toBe(1);
    expect(result.withinTolerance).toBe(false);
    // And a caller that has a reason may still say so.
    expect(compare(before, after, { maxDifferingFraction: 1e-5 }).withinTolerance).toBe(true);
  });
});

describe("A pixel that changed on a glyph edge", () => {
  it("is_counted_rather_than_written_off_as_antialiasing", () => {
    // What `includeAA: true` buys, asserted as behaviour rather than as an option being
    // set. pixelmatch decides a changed pixel is anti-aliasing by looking at the pixels
    // around it, so this fires along an edge and never in a solid field — and every
    // surface this suite stores is text on a fill. Left at pixelmatch's default, this
    // comparison reports zero differing pixels for a real changed one.
    //
    // Both positions matter and the second is the surprising one: (14, 10) is a blended
    // edge pixel and (16, 8) is *solid ink* one step past the ramp, and the neighbourhood
    // test dismisses that one too. Measured on the committed frames it was found in:
    // brightening one ink pixel of baselines/paper/status-rail@1440.png by 40 units per
    // channel was reported as `0 of 149760 comparable pixels differ` for 128 of 400
    // evenly spaced ink pixels.
    const before = glyphEdge();

    for (const at of [
      { x: 14, y: 10 },
      { x: 16, y: 8 },
    ]) {
      const after = repainted(before, { ...at, width: 1, height: 1 }, [
        ...pixelAt(before, at.x, at.y).slice(0, 3).map((v) => v + 40),
        255,
      ]);

      const result = compare(before, after, { colourThreshold: 0 });

      expect(`(${at.x}, ${at.y}) changed and ${result.differing} pixel(s) differ`).toBe(
        `(${at.x}, ${at.y}) changed and 1 pixel(s) differ`,
      );
      expect(result.withinTolerance).toBe(false);
    }
  });

  it("is_marked_in_the_diff_in_the_same_red_as_any_other_so_the_box_covers_it", () => {
    // `describeDifference` in visual.ts draws its box from exactly-red pixels, and
    // `scripts/e2e-baseline.mjs` counts the same way. While anti-aliased pixels were
    // excluded they came out yellow, so a change spread along an edge reported a box a
    // few pixels across for a region twenty times that. This is what keeps the count and
    // the picture the same answer.
    const before = glyphEdge();
    const after = repainted(before, { x: 14, y: 10, width: 1, height: 1 }, [255, 0, 255, 255]);

    const diff = decode(encode(compare(before, after, { colourThreshold: 0 }).diff));

    expect(pixelAt(diff, 14, 10)).toEqual([255, 0, 0, 255]);
  });
});

describe("A crop", () => {
  it("returns_the_device_pixel_region_it_was_asked_for", () => {
    const base = solid(8, 8, WHITE);
    const framed = repainted(base, { x: 2, y: 3, width: 3, height: 2 }, [10, 20, 30, 255]);

    const region = crop(framed, { x: 2, y: 3, width: 3, height: 2 });

    expect([region.width, region.height]).toEqual([3, 2]);
    expect(region.data.length).toBe(3 * 2 * 4);
    for (let y = 0; y < 2; y++) {
      for (let x = 0; x < 3; x++) expect(pixelAt(region, x, y)).toEqual([10, 20, 30, 255]);
    }
  });

  it("takes_only_that_region_so_a_change_outside_it_is_not_compared", () => {
    // Why `crop` exists: a claim about one surface should not go red because a clock
    // two zones away ticked.
    const before = solid(16, 16, WHITE);
    const after = repainted(before, { x: 12, y: 12, width: 4, height: 4 }, [0, 0, 0, 255]);
    const region: DeviceRect = { x: 0, y: 0, width: 8, height: 8 };

    const result = compare(crop(before, region), crop(after, region));

    expect(result.total).toBe(64);
    expect(result.differing).toBe(0);
    expect(result.withinTolerance).toBe(true);
  });

  it("that_runs_past_the_frame_is_refused_rather_than_returning_a_short_buffer", () => {
    const image = solid(8, 8, WHITE);

    expect(() => crop(image, { x: 6, y: 0, width: 4, height: 4 })).toThrow(
      /A crop of 4x4 at \(6, 0\) does not lie inside a 8x8 frame/,
    );
    expect(() => crop(image, { x: 0, y: 0, width: 0, height: 4 })).toThrow(/does not lie inside/);
    expect(() => crop(image, { x: -1, y: 0, width: 4, height: 4 })).toThrow(/does not lie inside/);
    expect(() => crop(image, { x: 0, y: 0, width: 2.5, height: 4 })).toThrow(/does not lie inside/);
  });
});

/**
 * An 8-bit greyscale, non-interlaced PNG built from the format, not from `encode`.
 *
 * `rows` is one byte per pixel. Only what this file needs is implemented: no palette,
 * no interlacing, no filtering beyond filter type 0 — enough to hand the decoder bytes
 * whose provenance is not the encoder sitting beside it.
 */
function greyscalePng(width: number, height: number, rows: readonly (readonly number[])[]): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 0; // colour type 0: greyscale
  // Bytes 10-12 are compression, filter and interlace method; 0 is the only value the
  // format defines for the first two, and 0 here means non-interlaced.

  // Each scanline is prefixed with its filter type; 0 is "no filtering", which keeps
  // the bytes below readable as the pixels they are.
  const raw = Buffer.concat(rows.map((row) => Buffer.from([0, ...row])));

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", zlib.deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function pngChunk(type: string, body: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(body.length);
  const tagged = Buffer.concat([Buffer.from(type, "ascii"), body]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(tagged));
  return Buffer.concat([length, tagged, crc]);
}

/** The CRC-32 every PNG chunk carries; a wrong one makes the decoder reject the file. */
function crc32(buffer: Buffer): number {
  let remainder = 0xffffffff;
  for (const byte of buffer) {
    remainder ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      // 0xEDB88320 is the reversed CRC-32 polynomial the PNG specification names.
      remainder = remainder & 1 ? 0xedb88320 ^ (remainder >>> 1) : remainder >>> 1;
    }
  }
  return (remainder ^ 0xffffffff) >>> 0;
}
