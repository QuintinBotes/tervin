/**
 * A palette generated from an image passes the checks the shipped palettes pass.
 *
 * The claim is specific, because "passes contrast" means three different things in this
 * repository and the fifteen shipped palettes do not all pass the same ones — four are
 * drawn for a light page and sit on `contrast.test.ts`'s named below-AA-large list on
 * purpose. What a *generated* palette has to clear is the bar the good dark palettes
 * clear and the theme editor flags against: every slot a program can pick at or above
 * WCAG AA large on **both** chromes' wells, and `black` not identical to either well.
 * A generated colour is Tervin's proposal rather than the user's own tuned value, so a
 * proposal the `ContrastReport` would immediately flag is a defect, not a taste.
 *
 * Measured through the identical machinery — `contrastGroups` and `wcagLevel` from
 * `design/contrast.ts` — rather than a re-derived ratio, so this file and the shipped
 * palettes' floors in `contrast.test.ts` cannot drift onto different arithmetic.
 *
 * The input is the committed fixture PNG, decoded here by a reader in this file
 * (IHDR/IDAT, `node:zlib` inflate, the five standard row filters). jsdom has no canvas,
 * so the browser's decoder cannot run in this suite; what stands in for it is a real
 * decode of a real PNG file — the fixture is verified as one by macOS's own `file` and
 * `sips` — into exactly the RGBA layout `getImageData` hands the generator in the app.
 * The reader is scaffolding and the generator is the thing under test.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { join } from "node:path";
import { CHROMES, PALETTES, ANSI_REQUIRED, findChrome } from "./themes";
import type { TerminalPalette } from "./themes";
import { WCAG, contrastGroups, contrastRatio, isHexColor, wcagLevel } from "./contrast";
import { ansiFromImage, type ImagePixels } from "./theme-image";

const DESIGN = new URL("./", import.meta.url).pathname;

/* ------------------------------------------------------------- png reader */

/**
 * Decode an 8-bit truecolour PNG (RGB or RGBA, non-interlaced) into RGBA pixels.
 *
 * The five standard row filters are all implemented rather than only the one the
 * fixture happens to use today, so regenerating the fixture through an ordinary image
 * tool — which will pick filters per row — cannot quietly break the decode.
 */
function decodePng(file: string): ImagePixels {
  const buf = readFileSync(file);
  expect(buf.subarray(0, 8)).toEqual(
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  );

  let width = 0;
  let height = 0;
  let channels = 0;
  const idat: Buffer[] = [];
  let at = 8;
  while (at < buf.length) {
    const length = buf.readUInt32BE(at);
    const type = buf.toString("latin1", at + 4, at + 8);
    const data = buf.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      expect(data[8], "bit depth").toBe(8);
      expect([2, 6], "colour type: truecolour, alpha or not").toContain(data[9]);
      expect(data[12], "interlace").toBe(0);
      channels = data[9] === 6 ? 4 : 3;
    } else if (type === "IDAT") {
      idat.push(data);
    }
    at += 12 + length;
  }

  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = new Uint8ClampedArray(width * height * 4);
  const prior = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const left = i >= channels ? row[i - channels]! : 0;
      const up = prior[i]!;
      const upLeft = i >= channels ? prior[i - channels]! : 0;
      let value = row[i]!;
      if (filter === 1) value = (value + left) & 0xff;
      else if (filter === 2) value = (value + up) & 0xff;
      else if (filter === 3) value = (value + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) {
        // Paeth: the predictor closest to the linear estimate wins.
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        value = (value + (pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft)) & 0xff;
      } else expect(filter, "png row filter").toBe(0);
      row[i] = value;
    }
    row.copy(prior);
    for (let x = 0; x < width; x++) {
      const to = (y * width + x) * 4;
      const from = x * channels;
      out[to] = row[from]!;
      out[to + 1] = row[from + 1]!;
      out[to + 2] = row[from + 2]!;
      out[to + 3] = channels === 4 ? row[from + 3]! : 255;
    }
  }
  return { width, height, data: out };
}

/** A whole palette around the generated sixteen, so `contrastGroups` can measure it. */
function around(ansi: ReturnType<typeof ansiFromImage>): TerminalPalette {
  // The foreground and cursor are deliberately not generated — the editor keeps the
  // draft's — so the measured palette borrows a shipped palette's, exactly as the
  // editor's draft does.
  return { ...PALETTES[0]!, id: "generated", name: "Generated", ansi };
}

describe("a palette generated from the fixture image", () => {
  const image = decodePng(join(DESIGN, "theme-image.fixture.png"));
  const generated = ansiFromImage(image);

  it("fills_all_sixteen_slots_with_hex_colours_the_registry_would_accept", () => {
    for (const slot of ANSI_REQUIRED) {
      expect(isHexColor(generated[slot]), `${slot} is ${generated[slot]}`).toBe(true);
    }
  });

  it("every_program_pickable_slot_clears_aa_large_on_both_wells_like_the_shipped_dark_palettes", () => {
    // The identical machinery the fifteen shipped palettes are measured with in
    // contrast.test.ts, applied at the threshold the theme editor flags against. This
    // is the whole exit criterion: a generated palette raises none of the editor's
    // flags on either chrome.
    for (const chrome of CHROMES) {
      const groups = contrastGroups(around(generated), chrome);
      for (const pair of groups.palette) {
        expect(
          pair.ratio,
          `${pair.name} measures ${pair.ratio.toFixed(2)}:1 on the ${chrome.id} well`,
        ).toBeGreaterThanOrEqual(WCAG.aaLarge);
        expect(wcagLevel(pair.ratio)).not.toBe("below AA large");
      }
    }
  });

  it("black_is_a_fill_that_differs_from_both_wells_so_a_painted_block_is_visible", () => {
    for (const chrome of CHROMES) {
      expect(generated.black.toLowerCase()).not.toBe(chrome.tokens.well.toLowerCase());
    }
    // And it stays a dark fill rather than being raised through the text floor: black
    // above AA large would mean the generator stopped treating it as a background.
    const onGraphite = contrastGroups(around(generated), findChrome("graphite")).background;
    expect(onGraphite.ratio).toBeLessThan(WCAG.aaLarge);
  });

  it("bright_variants_read_at_least_as_strongly_as_their_normals_which_is_what_the_row_means", () => {
    const well = findChrome("graphite").tokens.well;
    for (const slot of ["red", "green", "yellow", "blue", "magenta", "cyan"] as const) {
      const bright = `bright${slot[0]!.toUpperCase()}${slot.slice(1)}` as keyof typeof generated;
      expect(
        contrastRatio(generated[bright], well),
        `${String(bright)} should read at least as strongly as ${slot}`,
      ).toBeGreaterThanOrEqual(contrastRatio(generated[slot], well) - 0.01);
    }
  });

  it("the_same_image_generates_the_same_palette_because_a_draft_must_be_reproducible", () => {
    expect(ansiFromImage(image)).toEqual(generated);
  });
});

describe("an image with no usable chroma still yields a legible palette", () => {
  it("an_all_grey_image_falls_back_to_the_role_hues_rather_than_sixteen_greys", () => {
    // 64 flat grey pixels: every band is empty, so every chromatic slot takes its
    // role's canonical hue — the stated fallback — and still clears the floor.
    const data = new Uint8ClampedArray(64 * 4);
    for (let i = 0; i < 64; i++) data.set([128, 128, 128, 255], i * 4);
    const generated = ansiFromImage({ width: 8, height: 8, data });

    for (const chrome of CHROMES) {
      for (const pair of contrastGroups(around(generated), chrome).palette) {
        expect(
          pair.ratio,
          `${pair.name} on the ${chrome.id} well`,
        ).toBeGreaterThanOrEqual(WCAG.aaLarge);
      }
    }
    // Red and green must still be tellable apart — a prompt draws pass and fail with
    // them. Identical hex here would mean the fallback collapsed the roles.
    expect(generated.red).not.toBe(generated.green);
  });
});
