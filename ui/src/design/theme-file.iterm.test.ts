/**
 * @vitest-environment jsdom
 *
 * An iTerm2 `.itermcolors` file becomes a palette, or is refused with the key that stopped it
 * (#574).
 *
 * The fixture is `schemes/Dracula.itermcolors` from iTerm2-Color-Schemes
 * (https://github.com/mbadolato/iTerm2-Color-Schemes, MIT, `licenses/`), committed unedited
 * for the reason `theme-file.ghostty.test.ts` gives for its own. The same scheme as that
 * file's fixture, so the two readers are held to one set of colours. jsdom for `DOMParser`,
 * which the webview has.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readGhosttyTheme, readItermColors } from "./theme-file";
import { ANSI_REQUIRED } from "./themes";

// Through `fileURLToPath`: under jsdom `import.meta.url` is not a file URL's pathname.
const here = dirname(fileURLToPath(import.meta.url));
const DRACULA = readFileSync(join(here, "iterm-dracula.fixture.itermcolors"), "utf8");
const GHOSTTY = readFileSync(join(here, "ghostty-dracula.fixture.txt"), "utf8");

function problemOf(text: string): string {
  const read = readItermColors(text, "Dracula");
  if (!("problem" in read)) throw new Error("a file that should have been refused was read");
  return read.problem;
}

describe("an iTerm2 colour scheme", () => {
  it("gives_the_palette_the_ghostty_file_of_the_same_scheme_gives", () => {
    const read = readItermColors(DRACULA, "Dracula");
    if ("problem" in read) throw new Error(read.problem);
    const ghostty = readGhosttyTheme(GHOSTTY, "Dracula");
    if ("problem" in ghostty) throw new Error(ghostty.problem);

    expect(ANSI_REQUIRED.map((slot) => read.palette.ansi[slot])).toEqual(
      ANSI_REQUIRED.map((slot) => ghostty.palette.ansi[slot]),
    );
    expect(read.palette.foreground).toBe("#f8f8f2");
    expect(read.palette.cursor).toBe("#f8f8f2");
    expect(read.palette).toMatchObject({ id: "dracula", name: "Dracula", drawnFor: "dark" });
    expect(read.palette.note).toBe("Imported from an iTerm2 colour scheme drawn for #282a36.");
  });

  it("names_a_colour_space_it_read_as_srgb", () => {
    const read = readItermColors(DRACULA.replaceAll("<string>sRGB</string>", "<string>P3</string>"), "Dracula");
    if ("problem" in read) throw new Error(read.problem);
    expect(read.palette.note).toContain("given in P3 and read as sRGB");
  });

  it("says_what_it_could_not_keep_rather_than_changing_a_colour_quietly", () => {
    // Found by the review of #574: each of these produced a draft and said nothing.
    const noSpace = readItermColors(DRACULA.replaceAll(/\s*<key>Color Space<\/key>\s*<string>sRGB<\/string>/g, ""), "D");
    if ("problem" in noSpace) throw new Error(noSpace.problem);
    expect(noSpace.palette.note).toContain("given in Calibrated and read as sRGB");

    const clear = readItermColors(DRACULA.replace("<real>1</real>", "<real>0</real>"), "D");
    if ("problem" in clear) throw new Error(clear.problem);
    expect(clear.palette.note).toContain("Ansi 0 Color carried transparency");

    const twice = DRACULA.replace(
      "<key>Alpha Component</key>",
      "<key>Red Component</key><real>1</real><key>Alpha Component</key>",
    );
    expect(problemOf(twice)).toContain("its Red Component twice");
  });

  it("refuses_a_file_that_is_not_only_colours_by_the_key", () => {
    const prefs = DRACULA.replace("<dict>", "<dict><key>Normal Font</key><string>Menlo 12</string>");
    expect(problemOf(prefs)).toContain('"Normal Font"');
    expect(problemOf("-----BEGIN OPENSSH PRIVATE KEY-----")).toContain("not a property list");
    expect(problemOf(DRACULA.replace("<key>Ansi 7 Color</key>", "<key>Ansi 77 Color</key>"))).toBe(
      "That iTerm2 colour scheme has no Ansi 7 Color.",
    );
    expect(problemOf(DRACULA.replace("<key>Red Component</key>", "<key>Hue</key>"))).toContain(
      "between 0 and 1",
    );
  });
});
