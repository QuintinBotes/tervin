/**
 * A palette survives being written to a file and read back.
 *
 * The claim that matters is not "JSON round-trips" — it does, and a test of that would
 * be a test of `JSON.parse`. It is that the *selection* round-trips: `paletteFileText`
 * writes named fields in a fixed order rather than the object it was handed, so a colour
 * missing from that list is one the export silently drops. Sixteen ANSI slots plus a
 * foreground and a cursor is exactly the size of list where one goes missing and nobody
 * notices until a prompt renders wrong on the machine the file was carried to.
 *
 * Since spec 20.4 the file is a palette rather than a fused theme, and the second half
 * of this file is about what happens to the older shape: a theme file written before the
 * split still loads, brings its two text colours with it, loses its chrome, and says so.
 * That sentence is not decoration — a user who exported a theme with a terminal
 * background in it and finds no such field in the editor needs to be told where it went.
 *
 * Pure functions, node environment, no DOM: the editor's own behaviour is asserted in
 * `components/settings.themes.dom.test.tsx`, and the file format is worth checking
 * without a React tree in the way.
 */

import { describe, expect, it } from "vitest";
import { readFileSync, writeFileSync } from "node:fs";
import {
  MAX_THEME_ID,
  draftFrom,
  isThemeId,
  paletteFileText,
  paletteFromDraft,
  readPaletteFile,
  themeIdFromName,
} from "./theme-file";
import { ANSI_REQUIRED, PALETTE_REQUIRED, findPalette } from "./themes";
import type { TerminalPalette } from "./themes";

/**
 * A real exported palette, committed so the Rust import gate can be held to it.
 *
 * Relative to this file rather than to the working directory: vitest runs with `ui/` as
 * its root and `cargo test` runs with the crate as its own, so a path either could
 * resolve has to be anchored to the source that owns it.
 */
const FIXTURE = new URL("./exported-palette.fixture.json", import.meta.url).pathname;

/** What the editor holds after someone opens it on a shipped palette and renames it. */
function draftOfANewPalette() {
  const draft = draftFrom(findPalette("tervin-dark"), "midnight-lab", "Midnight Lab");
  draft.note = "Written by a test.";
  // Two edits, one in each part of the palette, so a serialiser that wrote the base
  // palette instead of the draft would fail rather than pass by resemblance.
  draft.text.cursor = "#7fd4c8";
  draft.ansi.brightMagenta = "#d9a4e0";
  return draft;
}

function paletteOf(draft: ReturnType<typeof draftOfANewPalette>): TerminalPalette {
  const built = paletteFromDraft(draft);
  if ("problem" in built) throw new Error(`the draft did not build: ${built.problem}`);
  return built.palette;
}

describe("a palette file", () => {
  it("comes back from a round trip as the palette that was written", () => {
    const palette = paletteOf(draftOfANewPalette());

    const text = paletteFileText(palette);
    const read = readPaletteFile(text);
    if ("problem" in read) throw new Error(`the file did not read back: ${read.problem}`);

    expect(read.palette).toEqual(palette);
    // Named separately because equality above would also hold if both sides were
    // missing the same field: these are the values that were typed, and they are the
    // ones that must be in the file.
    expect(read.palette.cursor).toBe("#7fd4c8");
    expect(read.palette.ansi.brightMagenta).toBe("#d9a4e0");
    expect(read.palette.name).toBe("Midnight Lab");
    // Nothing was carried forward, so nothing is reported.
    expect(read.carried).toBeUndefined();
  });

  it("carries every one of the sixteen ANSI colours", () => {
    const palette = paletteOf(draftOfANewPalette());
    const read = readPaletteFile(paletteFileText(palette));
    if ("problem" in read) throw new Error(read.problem);

    // Sixteen is the whole palette a prompt framework draws itself out of, so the count
    // is asserted as well as the values: a serialiser that wrote fifteen would still
    // satisfy a spot check on three of them.
    expect(ANSI_REQUIRED).toHaveLength(16);
    expect(Object.keys(read.palette.ansi)).toHaveLength(16);
    for (const slot of ANSI_REQUIRED) {
      expect(read.palette.ansi[slot], `ansi.${slot} did not survive the file`).toBe(
        palette.ansi[slot],
      );
    }
  });

  it("carries every colour the registry validates and no background at all", () => {
    const palette = paletteOf(draftOfANewPalette());
    const read = readPaletteFile(paletteFileText(palette));
    if ("problem" in read) throw new Error(read.problem);

    for (const key of PALETTE_REQUIRED) {
      expect(read.palette[key], `${key} did not survive the file`).toBe(palette[key]);
    }
    expect(read.palette.drawnFor).toBe(palette.drawnFor);
    // The absence, asserted. A palette file with a background in it would be a file
    // that can put a light rectangle in the middle of somebody else's workspace.
    expect(paletteFileText(palette)).not.toContain("terminalBg");
    expect(paletteFileText(palette)).not.toContain("surface");
  });

  it("is text a person can read and a repository can diff", () => {
    const text = paletteFileText(paletteOf(draftOfANewPalette()));

    expect(text.endsWith("\n"), "a text file ends with a newline").toBe(true);
    expect(text.split("\n").length).toBeGreaterThan(20);
    // The first key, so a file opened in an editor says what it is on line two.
    expect(text.split("\n")[1]).toContain('"id": "midnight-lab"');
  });

  it("is still the shape the host will let back in through theme_import", () => {
    // The half of the round trip this file could not see, and the one that broke.
    //
    // Export and import are one feature across two languages. `paletteFileText` writes
    // the file; `read_theme_file` in `crates/tervin-app/src/commands.rs` decides whether
    // the webview is allowed to see a file at all, because "read this path and hand it
    // over" is a much wider grant than importing a palette needs. Every test above this
    // one calls `readPaletteFile` directly and so never crosses that gate — which is how
    // spec 20.4 dropped `appearance` and `surface` from this writer while the gate still
    // required both, and every palette this build exported was refused on the way back
    // in with "is JSON, but not a theme". Both sides passed their own suites.
    //
    // So the two sides pin one file. `commands.rs` reads this fixture and asserts its
    // gate accepts it; this asserts the fixture is what the exporter actually writes.
    // Change the format deliberately by regenerating:
    //
    //     TERVIN_WRITE_PALETTE_FIXTURE=1 npx vitest run ui/src/design/theme-file.test.ts
    //
    // which puts the new shape in the diff, where the Rust half fails against it in the
    // same review rather than in a bug report six weeks later.
    const written = paletteFileText(findPalette("tervin-dark"));

    if (process.env.TERVIN_WRITE_PALETTE_FIXTURE) {
      writeFileSync(FIXTURE, written);
      return;
    }

    expect(
      readFileSync(FIXTURE, "utf8"),
      `${FIXTURE} is not what paletteFileText writes any more. If the format changed on ` +
        `purpose, regenerate with TERVIN_WRITE_PALETTE_FIXTURE=1 and check that ` +
        `looks_like_a_theme in crates/tervin-app/src/commands.rs still accepts it.`,
    ).toBe(written);
  });
});

describe("a draft", () => {
  it("names the colour that is not a colour instead of saving a broken palette", () => {
    const draft = draftOfANewPalette();
    draft.ansi.blue = "#8c";

    const built = paletteFromDraft(draft);
    if (!("problem" in built)) throw new Error("a half-typed colour was accepted");
    expect(built.problem).toContain("ansi.blue");
  });

  it("names a half_typed_foreground_the_same_way_it_names_a_slot", () => {
    // The foreground is the one colour a terminal falls back to, so a draft that let it
    // through half-typed would hand xterm.js `#8c` and paint the well's text in nothing.
    const draft = draftOfANewPalette();
    draft.text.foreground = "#8c";

    const built = paletteFromDraft(draft);
    if (!("problem" in built)) throw new Error("a half-typed foreground was accepted");
    expect(built.problem).toContain("foreground");
  });

  it("refuses an id that could not be a file name, and says what one may hold", () => {
    for (const id of ["../escaped", "Midnight Lab", "-leading", "", "é"]) {
      const draft = draftOfANewPalette();
      draft.id = id;
      const built = paletteFromDraft(draft);
      if (!("problem" in built)) throw new Error(`${JSON.stringify(id)} was accepted as an id`);
      expect(built.problem.length, `for id ${JSON.stringify(id)}`).toBeGreaterThan(20);
    }

    const long = draftOfANewPalette();
    long.id = "a".repeat(MAX_THEME_ID + 1);
    expect("problem" in paletteFromDraft(long)).toBe(true);
  });

  it("suggests an id from a name that a file name can hold", () => {
    expect(themeIdFromName("Midnight Lab")).toBe("midnight-lab");
    expect(themeIdFromName("  Solarized: Light!  ")).toBe("solarized-light");
    // A name in another script slugs to nothing, which is why the field stays editable
    // rather than the id being derived and hidden.
    expect(themeIdFromName("日本語")).toBe("");

    for (const name of ["Midnight Lab", "Solarized: Light!", "a".repeat(200)]) {
      const suggested = themeIdFromName(name);
      if (suggested === "") continue;
      expect(isThemeId(suggested), `${suggested} is not usable as a file name`).toBe(true);
    }
  });
});

describe("a theme file written before the split", () => {
  /** The shape `themeFileText` produced up to spec 20.4. */
  function fusedFile(): string {
    const base = findPalette("tervin-dark");
    return JSON.stringify(
      {
        id: "midnight-lab",
        name: "Midnight Lab",
        appearance: "light",
        note: "Exported by an older build.",
        surface: {
          bg: "#141514",
          panel: "#1B1D1C",
          raised: "#232624",
          line: "#323634",
          ink: "#E5E8E5",
          muted: "#909894",
          accent: "#68AEA5",
          green: "#85BC7E",
          amber: "#D5AB68",
          red: "#D77D79",
          terminalBg: "#FDFCF8",
          terminalFg: "#123456",
          cursor: "#654321",
          selection: "#2F4B47",
        },
        ansi: base.ansi,
      },
      null,
      2,
    );
  }

  it("loads_with_its_sixteen_colours_and_says_what_it_left_behind", () => {
    const read = readPaletteFile(fusedFile());
    if ("problem" in read) throw new Error(`an older theme file was refused: ${read.problem}`);

    expect(read.palette.foreground).toBe("#123456");
    expect(read.palette.cursor).toBe("#654321");
    // The old `appearance` is what the sixteen were drawn against, which is the half of
    // that flag that was ever about the palette.
    expect(read.palette.drawnFor).toBe("light");
    expect(read.palette.ansi.brightMagenta).toBe(findPalette("tervin-dark").ansi.brightMagenta);

    // The chrome is gone rather than kept and ignored — including the `#FDFCF8` well,
    // which is exactly the light background Paper Chrome forbids under either theme.
    expect(paletteFileText(read.palette)).not.toContain("FDFCF8");
    expect(read.carried).toBeDefined();
    expect(read.carried).toContain("chrome colours were");
  });

  it("is_refused_by_name_when_the_two_fields_that_matter_are_missing", () => {
    // Nothing is guessed. A truncated file fails validation like any other malformed one
    // and says which field it was, rather than arriving with a foreground invented for
    // it — the value a terminal falls back to is not a value to make up.
    const partial = JSON.parse(fusedFile()) as Record<string, Record<string, string>>;
    delete partial.surface!.terminalFg;

    const read = readPaletteFile(JSON.stringify(partial));
    if (!("problem" in read)) throw new Error("a theme file with no foreground was accepted");
    expect(read.problem).toContain("foreground");
  });
});

describe("reading a file that is not a palette", () => {
  it("says what is wrong rather than returning half a palette", () => {
    expect(readPaletteFile("not json at all")).toHaveProperty("problem");
    expect(readPaletteFile("{}")).toHaveProperty("problem");

    // The shape the host lets through: a palette document missing one colour. The host
    // checks that a file is a theme document at all; this is the check that it is one
    // Tervin can apply, and the two are deliberately different questions.
    const palette = paletteOf(draftOfANewPalette());
    const partial = JSON.parse(paletteFileText(palette)) as Record<
      string,
      Record<string, string>
    >;
    delete partial.ansi!.brightWhite;
    const read = readPaletteFile(JSON.stringify(partial));
    if (!("problem" in read)) throw new Error("a palette missing a colour was accepted");
    expect(read.problem).toContain("ansi.brightWhite");
  });
});
