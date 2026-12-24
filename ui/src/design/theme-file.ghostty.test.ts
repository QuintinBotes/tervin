/**
 * A Ghostty theme file becomes a palette, or is refused with the key that stopped it.
 *
 * The fixture is `ghostty/Dracula` from iTerm2-Color-Schemes
 * (https://github.com/mbadolato/iTerm2-Color-Schemes), which is MIT licensed; the theme
 * itself is Dracula (https://draculatheme.com), also MIT. It is committed unedited so the
 * reader is held to a file somebody actually publishes rather than one written to suit it.
 *
 * Pure functions and a node environment, like `theme-file.test.ts` beside it. What the
 * editor does with the result is asserted in `surfaces/settings/settings.themes.dom.test.tsx`.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { paletteFileText, readGhosttyTheme, readPaletteFile } from "./theme-file";
import { ANSI_REQUIRED, terminalSurface } from "./themes";
import { contrastRatio, weakestPair } from "./contrast";

/** Anchored to this file for the reason `theme-file.test.ts` anchors its fixture. */
const DRACULA = readFileSync(
  new URL("./ghostty-dracula.fixture.txt", import.meta.url).pathname,
  "utf8",
);

function paletteOf(text: string) {
  const read = readGhosttyTheme(text, "Dracula");
  if ("problem" in read) throw new Error(`the Ghostty file was refused: ${read.problem}`);
  return read.palette;
}

function problemOf(text: string): string {
  const read = readGhosttyTheme(text, "Dracula");
  if (!("problem" in read)) throw new Error("a file that should have been refused was read");
  return read.problem;
}

describe("a Ghostty theme file", () => {
  it("gives_a_palette_holding_exactly_the_colours_the_file_sets_with_its_contrast_measured", () => {
    const palette = paletteOf(DRACULA);

    // In slot order, 0 to 15, which is how Ghostty numbers them and how `ANSI_REQUIRED`
    // names them: a reader that shifted by one would fail every slot.
    expect(ANSI_REQUIRED.map((slot) => palette.ansi[slot])).toEqual([
      "#21222c",
      "#ff5555",
      "#50fa7b",
      "#f1fa8c",
      "#bd93f9",
      "#ff79c6",
      "#8be9fd",
      "#f8f8f2",
      "#6272a4",
      "#ff6e6e",
      "#69ff94",
      "#ffffa5",
      "#d6acff",
      "#ff92df",
      "#a4ffff",
      "#ffffff",
    ]);
    expect(palette.foreground).toBe("#f8f8f2");
    expect(palette.cursor).toBe("#f8f8f2");

    // The background is read, decides what the palette was drawn for, and is named in the
    // note; it is not a field, because a palette carries no background.
    expect(palette.drawnFor).toBe("dark");
    expect(palette.note).toContain("drawn for #282a36");
    expect(palette).not.toHaveProperty("background");

    // The same floor the editor and the picker print, taken on the dark terminal.
    const well = terminalSurface(true);
    expect(weakestPair(palette, well).ratio).toBe(contrastRatio("#6272a4", well.background));
  });

  it("says_a_palette_with_a_light_background_was_drawn_for_a_light_page", () => {
    const light = DRACULA.replace("background = #282a36", "background = #fdf6e3");
    expect(light).not.toBe(DRACULA);
    expect(paletteOf(light).drawnFor).toBe("light");
  });

  it("takes_the_cursor_from_the_cursor_and_not_from_the_foreground", () => {
    const other = DRACULA.replace("cursor-color = #f8f8f2", "cursor-color = #ff0000");
    expect(paletteOf(other).cursor).toBe("#ff0000");
  });

  it("survives_being_exported_as_a_tervin_palette_file_and_read_back", () => {
    const palette = paletteOf(DRACULA);
    const back = readPaletteFile(paletteFileText(palette));
    if ("problem" in back) throw new Error(`the export did not read back: ${back.problem}`);
    expect(back.palette).toEqual(palette);
  });
});

describe("a file that is not purely a Ghostty colour theme", () => {
  it("is_refused_naming_the_first_key_that_is_not_a_colour", () => {
    expect(problemOf(`${DRACULA}\nfont-size = 14\n`)).toContain("font-size");
    // Ghostty takes a setting with no value as on.
    expect(problemOf(`${DRACULA}\ncursor-style-blink\n`)).toContain("cursor-style-blink");
  });

  it("is_refused_naming_the_palette_slot_it_is_missing", () => {
    const without = DRACULA.split("\n")
      .filter((line) => !/^palette = 7=/.test(line))
      .join("\n");
    // The line was there to remove; otherwise this would pass on a fixture without it.
    expect(without).not.toBe(DRACULA);
    expect(problemOf(without)).toContain("palette 7");
  });

  it("is_refused_naming_a_colour_that_is_not_rrggbb", () => {
    const broken = DRACULA.replace("cursor-color = #f8f8f2", "cursor-color = #f8f8f");
    expect(broken).not.toBe(DRACULA);
    expect(problemOf(broken)).toContain("cursor-color");
  });

  it("is_refused_naming_a_key_that_is_set_twice", () => {
    expect(problemOf(`${DRACULA}\nforeground = #ffffff\n`)).toContain("foreground");
  });
});
