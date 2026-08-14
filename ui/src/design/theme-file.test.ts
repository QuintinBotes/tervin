/**
 * A theme survives being written to a file and read back.
 *
 * The claim that matters is not "JSON round-trips" — it does, and a test of that would
 * be a test of `JSON.parse`. It is that the *selection* round-trips: `themeFileText`
 * writes named fields in a fixed order rather than the object it was handed, so a token
 * missing from that list is a colour the export silently drops. Sixteen ANSI slots and
 * twenty surface tokens is exactly the size of list where one goes missing and nobody
 * notices until a prompt renders wrong on the machine the theme was carried to.
 *
 * Pure functions, node environment, no DOM: the editor's own behaviour is asserted in
 * `components/settings.themes.dom.test.tsx`, and the file format is worth checking
 * without a React tree in the way.
 */

import { describe, expect, it } from "vitest";
import {
  MAX_THEME_ID,
  draftFrom,
  isThemeId,
  readThemeFile,
  themeFileText,
  themeFromDraft,
  themeIdFromName,
} from "./theme-file";
import { ANSI_REQUIRED, SURFACE_OPTIONAL, SURFACE_REQUIRED, findTheme } from "./themes";
import type { Theme } from "./themes";

/** What the editor holds after someone opens it on a shipped theme and renames it. */
function draftOfANewTheme() {
  const draft = draftFrom(findTheme("tervin-dark"), "midnight-lab", "Midnight Lab");
  draft.note = "Written by a test.";
  // Three edits, one in each part of the theme, so a serialiser that wrote the base
  // theme instead of the draft would fail rather than pass by resemblance.
  draft.surface.accent = "#7fd4c8";
  draft.surface.terminalBg = "#101312";
  draft.ansi.brightMagenta = "#d9a4e0";
  return draft;
}

function themeOf(draft: ReturnType<typeof draftOfANewTheme>): Theme {
  const built = themeFromDraft(draft);
  if ("problem" in built) throw new Error(`the draft did not build: ${built.problem}`);
  return built.theme;
}

describe("a theme file", () => {
  it("comes back from a round trip as the theme that was written", () => {
    const theme = themeOf(draftOfANewTheme());

    const text = themeFileText(theme);
    const read = readThemeFile(text);
    if ("problem" in read) throw new Error(`the file did not read back: ${read.problem}`);

    expect(read.theme).toEqual(theme);
    // Named separately because equality above would also hold if both sides were
    // missing the same field: these are the values that were typed, and they are the
    // ones that must be in the file.
    expect(read.theme.surface.accent).toBe("#7fd4c8");
    expect(read.theme.ansi.brightMagenta).toBe("#d9a4e0");
    expect(read.theme.name).toBe("Midnight Lab");
  });

  it("carries every one of the sixteen ANSI colours", () => {
    const theme = themeOf(draftOfANewTheme());
    const read = readThemeFile(themeFileText(theme));
    if ("problem" in read) throw new Error(read.problem);

    // Sixteen is the whole palette a prompt framework draws itself out of, so the count
    // is asserted as well as the values: a serialiser that wrote fifteen would still
    // satisfy a spot check on three of them.
    expect(ANSI_REQUIRED).toHaveLength(16);
    expect(Object.keys(read.theme.ansi)).toHaveLength(16);
    for (const slot of ANSI_REQUIRED) {
      expect(read.theme.ansi[slot], `ansi.${slot} did not survive the file`).toBe(
        theme.ansi[slot],
      );
    }
  });

  it("carries every surface token the registry validates", () => {
    const theme = themeOf(draftOfANewTheme());
    const read = readThemeFile(themeFileText(theme));
    if ("problem" in read) throw new Error(read.problem);

    for (const token of SURFACE_REQUIRED) {
      expect(read.theme.surface[token], `surface.${token} did not survive the file`).toBe(
        theme.surface[token],
      );
    }
    // The optional tokens the base theme pinned are carried too. `tervin-dark` is the
    // only shipped theme that pins all six, which is why the draft starts from it.
    for (const token of SURFACE_OPTIONAL) {
      expect(read.theme.surface[token], `surface.${token} did not survive the file`).toBe(
        theme.surface[token],
      );
    }
  });

  it("is text a person can read and a repository can diff", () => {
    const text = themeFileText(themeOf(draftOfANewTheme()));

    expect(text.endsWith("\n"), "a text file ends with a newline").toBe(true);
    expect(text.split("\n").length).toBeGreaterThan(30);
    // The first key, so a file opened in an editor says what it is on line two.
    expect(text.split("\n")[1]).toContain('"id": "midnight-lab"');
  });
});

describe("a draft", () => {
  it("leaves an optional token unset rather than storing an empty colour", () => {
    // `nocturne` pins none of the six optional tokens, so the draft carries them as
    // empty strings — and an empty string reaching applyTheme would write
    // `--tervin-dim: ` and paint nothing at all.
    const draft = draftFrom(findTheme("nocturne"), "nocturne-copy", "Nocturne Copy");
    expect(draft.surface.dim).toBe("");

    const built = themeFromDraft(draft);
    if ("problem" in built) throw new Error(built.problem);
    expect("dim" in built.theme.surface).toBe(false);
    expect(themeFileText(built.theme)).not.toContain('"dim"');
  });

  it("names the colour that is not a colour instead of saving a broken theme", () => {
    const draft = draftOfANewTheme();
    draft.ansi.blue = "#8c";

    const built = themeFromDraft(draft);
    if (!("problem" in built)) throw new Error("a half-typed colour was accepted");
    expect(built.problem).toContain("ansi.blue");
  });

  it("refuses an id that could not be a file name, and says what one may hold", () => {
    for (const id of ["../escaped", "Midnight Lab", "-leading", "", "é"]) {
      const draft = draftOfANewTheme();
      draft.id = id;
      const built = themeFromDraft(draft);
      if (!("problem" in built)) throw new Error(`${JSON.stringify(id)} was accepted as an id`);
      expect(built.problem.length, `for id ${JSON.stringify(id)}`).toBeGreaterThan(20);
    }

    const long = draftOfANewTheme();
    long.id = "a".repeat(MAX_THEME_ID + 1);
    expect("problem" in themeFromDraft(long)).toBe(true);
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

describe("reading a file that is not a theme", () => {
  it("says what is wrong rather than returning half a theme", () => {
    expect(readThemeFile("not json at all")).toHaveProperty("problem");
    expect(readThemeFile("{}")).toHaveProperty("problem");

    // The shape the host lets through: a theme document missing one colour. The host
    // checks that a file is a theme at all; this is the check that it is one Tervin can
    // apply, and the two are deliberately different questions.
    const theme = themeOf(draftOfANewTheme());
    const partial = JSON.parse(themeFileText(theme)) as Record<string, Record<string, string>>;
    delete partial.ansi!.brightWhite;
    const read = readThemeFile(JSON.stringify(partial));
    if (!("problem" in read)) throw new Error("a theme missing a colour was accepted");
    expect(read.problem).toContain("ansi.brightWhite");
  });
});
