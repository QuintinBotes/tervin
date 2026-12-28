/**
 * The palette file, and the draft the editor holds while a palette is being written.
 *
 * Two jobs that belong together because both are about a palette that is not yet a
 * palette.
 *
 * A **draft** is what the editor edits: the same fields as a `TerminalPalette`, but
 * every colour is a string as typed, so a half-finished `#8c` is a state the form can
 * hold rather than a value that reaches xterm.js. `paletteFromDraft` is the one door
 * back, and it either hands over a whole palette or the sentence saying what is missing.
 *
 * A **palette file** is a draft that survived that door, written as JSON a user can
 * keep, diff and send to somebody. The format is this module's alone, and the host does
 * not hold a second definition of it — `crates/tervin-app/src/commands.rs` says why, and
 * repeating the field list in Rust is the drift that argument is about. The two host
 * commands are still called `theme_export` and `theme_import`, so spec 20.4's rename
 * stopped at the boundary rather than crossing it for a word.
 *
 * **`theme_import` does look inside the file, and this docblock used to say it did not.**
 * `read_theme_file` refuses anything not shaped like a theme document before the webview
 * sees a byte of it, because "read this path and hand it over" is a far wider grant than
 * importing a palette needs — pointed at an ssh key it must return an error and not the
 * key. That gate is a narrow structural check rather than a copy of the format, but it is
 * a check, and while this file described it as a pipe nobody noticed that spec 20.4 had
 * dropped `appearance` and `surface` here while the gate still required both. Every
 * palette this build exported was then refused on the way back in. Both suites were green:
 * the tests here read files back through `readPaletteFile` without ever crossing the
 * boundary. `exported-palette.fixture.json` is what the two sides now pin together.
 *
 * A file written before spec 20.4 holds a *fused* theme — chrome colours and palette in
 * one object. It still loads. The sixteen colours, the foreground and the cursor come
 * across, the chrome colours are dropped, and the reader says so, because the chrome is
 * Paper or Graphite now and a background silently discarded is a setting somebody would
 * go looking for.
 *
 * A **Ghostty theme file** is the third shape, read by `readGhosttyTheme`, and an **iTerm2
 * `.itermcolors` scheme** the fourth, read by `readItermColors` (#574). The host's gate lets
 * each through rebuilt from its colours alone (`ghostty_colours` and
 * `itermcolors_colours` in `commands.rs`); this module still decides what is applicable.
 */

import {
  ANSI_REQUIRED,
  GHOSTTY_IMPORT_NOTE,
  PALETTE_REQUIRED,
  bringForwardStoredTheme,
  describePaletteProblem,
} from "./themes";
import type { AnsiPalette, TerminalPalette } from "./themes";
import { relativeLuminance } from "./contrast";

/**
 * A palette being written, with every colour held as typed.
 *
 * The two colour tables are plain records rather than the palette's own types for
 * exactly that reason: mid-edit a field holds `#8c`, and a type that promised a colour
 * there would be a promise the editor breaks on every keystroke.
 */
export interface PaletteDraft {
  id: string;
  name: string;
  note: string;
  drawnFor: "dark" | "light";
  /** `foreground` and `cursor`, keyed by `PALETTE_REQUIRED`. */
  text: Record<string, string>;
  /** Only a palette that brings a background has one; emptied, it is on the theme's again. */
  background?: string;
  ansi: Record<string, string>;
}

/** A palette, or the one sentence saying why there is not one yet. */
export type PaletteOrProblem = { palette: TerminalPalette } | { problem: string };

/** A palette read from another terminal's file, with the colours it read and did not keep. */
type ForeignRead = { palette: TerminalPalette; carried?: string } | { problem: string };

/** What a foreign reader read and dropped, said beside the draft rather than left unsaid. */
function withDropped(read: PaletteOrProblem, dropped: string[]): ForeignRead {
  if ("problem" in read || dropped.length === 0) return read;
  return { ...read, carried: `Read and not kept, as a palette has no place for them: ${dropped.join(", ")}.` };
}

/**
 * The longest id a palette may have.
 *
 * The id becomes the file name an export writes, and `MAX_THEME_ID` in `commands.rs` is
 * the same number for the reason stated there. Sixty-four is far longer than anyone
 * types and well inside every filesystem's limit on one path component.
 */
export const MAX_THEME_ID = 64;

/**
 * What an id may contain, which is what a file name may contain.
 *
 * A subset of what `theme_id_is_a_file_name` accepts in `commands.rs` — that one also
 * takes uppercase — so a palette the editor saved always exports, and the two rules can
 * only disagree about a file somebody wrote by hand. Lowercase here because every
 * shipped id is lowercase and a picker holding `Solarized` beside `nocturne` reads as
 * two conventions rather than one list.
 */
const THEME_ID = /^[a-z0-9][a-z0-9_-]*$/;

/** Whether `id` can be a palette's id, and so a file name. */
export function isThemeId(id: string): boolean {
  return id.length <= MAX_THEME_ID && THEME_ID.test(id);
}

/**
 * An id derived from a name.
 *
 * Only ever a suggestion — the editor shows the result and lets it be edited, because a
 * name in a script other than Latin would otherwise slug down to nothing with no way to
 * say what the file should be called.
 */
export function themeIdFromName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_THEME_ID);
}

/**
 * A draft holding a copy of `base`.
 *
 * A copy, never the palette itself: the fifteen that ship are module constants, and an
 * editor that wrote through to one would change the palette under every workspace that
 * had chosen it, for the rest of the session, with nothing on disk to explain it.
 */
export function draftFrom(
  base: TerminalPalette,
  id = base.id,
  name = base.name,
): PaletteDraft {
  const text: Record<string, string> = {};
  for (const key of PALETTE_REQUIRED) text[key] = base[key];
  const ansi: Record<string, string> = {};
  for (const key of ANSI_REQUIRED) ansi[key] = base.ansi[key];
  return { id, name, note: base.note, drawnFor: base.drawnFor, text, ...(base.background && { background: base.background }), ansi };
}

/**
 * A whole palette from a draft, or the sentence saying what is wrong with it.
 *
 * Field-by-field validation is `describePaletteProblem`'s, which is also what the
 * registry runs on a stored palette — one implementation, so the editor cannot save
 * something a later load would refuse. The id rule is checked here rather than there
 * because it is about the *file*, and a palette that arrived without ever being a file
 * is not wrong for having an id that could not be one.
 */
export function paletteFromDraft(draft: PaletteDraft): PaletteOrProblem {
  const text: Record<string, string> = {};
  for (const key of PALETTE_REQUIRED) text[key] = draft.text[key]?.trim() ?? "";
  const ansi: Record<string, string> = {};
  for (const key of ANSI_REQUIRED) ansi[key] = draft.ansi[key]?.trim() ?? "";
  const background = draft.background?.trim();

  const candidate = {
    id: draft.id.trim(),
    name: draft.name.trim(),
    note: draft.note.trim(),
    drawnFor: draft.drawnFor,
    ...text,
    ...(background && { background }),
    ansi,
  };

  // The id first, and not because it is more important. `describePaletteProblem` answers
  // an empty id with "no id", which is the right fragment for a notice about a file that
  // failed to load and useless to somebody halfway through filling in a form — so the
  // sentence that says what an id may hold gets to go first.
  if (!isThemeId(candidate.id)) {
    return {
      problem:
        `An id may hold lowercase letters, digits, - and _, start with a letter or ` +
        `digit, and run to ${MAX_THEME_ID} characters. ${JSON.stringify(candidate.id)} ` +
        `cannot be a file name, and a palette is exported under its id.`,
    };
  }
  const problem = describePaletteProblem(candidate);
  if (problem !== null) return { problem };
  // Through `unknown`, because the tables are records of strings until the line above
  // has run. That check is the only thing that makes this a `TerminalPalette`, and it is
  // the same check the registry runs on a stored one.
  return { palette: candidate as unknown as TerminalPalette };
}

/**
 * A palette with its fields in a fixed order and nothing else in it.
 *
 * The order is the one the editor shows and the one `paletteContrast` measures in, so a
 * diff between two exported palettes reads top to bottom. Anything the object carried
 * that is not a palette field is dropped here, which is what keeps a hand-edited file
 * from putting an unread key into the stored registry and back out into the next export
 * — including the `surface` block of a file written before the split.
 */
function ordered(p: TerminalPalette): TerminalPalette {
  const ansi: Record<string, string> = {};
  for (const key of ANSI_REQUIRED) ansi[key] = p.ansi[key];
  return {
    id: p.id,
    name: p.name,
    note: p.note,
    drawnFor: p.drawnFor,
    foreground: p.foreground,
    cursor: p.cursor,
    ...(p.background && { background: p.background }),
    ansi: ansi as unknown as AnsiPalette,
  };
}

/**
 * A palette as the text of a palette file.
 *
 * Two spaces and a trailing newline, because the file's whole reason to exist is that a
 * person can read it, keep it in a repository, and see a one-line diff when one colour
 * changes. A minified palette would diff as a single changed line every time.
 */
export function paletteFileText(p: TerminalPalette): string {
  return `${JSON.stringify(ordered(p), null, 2)}\n`;
}

/**
 * A palette file's text back as a palette, or the sentence saying why it is not one.
 *
 * The host already refused anything that is not shaped like a theme document, so this
 * is the second of two checks and not a duplicate of the first: that one asks whether
 * the file is a document Tervin will hand to the webview at all, and this one asks
 * whether Tervin can apply it.
 *
 * `carried` is set when the file was a fused theme and something was left behind. It is
 * a sentence for the reader, not an error — the palette in hand is whole.
 */
export function readPaletteFile(
  text: string,
): { palette: TerminalPalette; carried?: string } | { problem: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    return { problem: `That file is not JSON: ${e instanceof Error ? e.message : String(e)}` };
  }
  const forward = bringForwardStoredTheme(parsed);
  const candidate = forward ? forward.value : parsed;
  const problem = describePaletteProblem(candidate);
  if (problem !== null) return { problem };
  const palette = ordered(candidate as TerminalPalette);
  return forward ? { palette, carried: forward.note } : { palette };
}

/**
 * The keys a Ghostty theme file may hold, and no others.
 *
 * Exactly the colour keys iTerm2-Color-Schemes writes into its `ghostty/` themes. Ghostty
 * reads a theme file and a whole config in the same `key = value` syntax, so a file that
 * sets `font-size` is a config somebody pointed at this. Taking its colours and ignoring
 * the rest would be using half of a file nobody meant as a palette.
 */
const GHOSTTY_COLOUR_KEYS = new Set([
  "palette",
  "background",
  "foreground",
  "cursor-color",
  "cursor-text",
  "selection-background",
  "selection-foreground",
]);

/**
 * `#rrggbb` and no other spelling.
 *
 * Narrower than `isHexColor`, which also takes `#rgb`. Ghostty accepts colour names and
 * other forms as well, and a theme written in one is refused by name rather than read
 * through a guess about what Ghostty would have made of it.
 */
const GHOSTTY_COLOUR = /^#[0-9a-fA-F]{6}$/;

/**
 * Relative luminance above which a theme's background makes its palette one drawn for a
 * light page.
 *
 * Half way between black (0) and white (1). Theme backgrounds sit near one end or the
 * other (Dracula's `#282a36` is about 0.02, Solarized Light's `#fdf6e3` about 0.92), so
 * the midpoint separates them without a tuned number, and `drawnFor` is a field the
 * person can change in the form before anything is saved.
 */
const LIGHT_BACKGROUND = 0.5;

/**
 * A Ghostty theme file's text as a palette, or the sentence naming what is wrong with it.
 *
 * `name` is the palette's name and the seed of its id, because the format carries no name
 * of its own: a Ghostty theme is named by its file.
 *
 * The result goes through `paletteFromDraft`, so the palette is validated by the same
 * code a typed one is, and the editor measures and reports it exactly as it does any
 * other draft.
 *
 * `background` decides `drawnFor` and is kept, so the terminal is drawn on it with the
 * theme's own text and cursor (#1025). `cursor-text` and the two `selection-*` keys are
 * checked as colours and then dropped, because a pane works those out. Any other key refuses the whole file, and so does a key set twice, a slot missing, or a
 * colour that is not `#rrggbb`. Each refusal names the key.
 */
export function readGhosttyTheme(text: string, name: string): ForeignRead {
  const seen = new Map<string, string>();
  const lines = text.split(/\r?\n/);
  for (const [at, raw] of lines.entries()) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    const pair = /^([^=\s]+)\s*(?:=\s*(.*))?$/.exec(line);
    if (!pair) {
      return {
        problem: `Line ${at + 1} of that file is not a key = value line, so it is not a Ghostty theme.`,
      };
    }
    const [, key = "", value = ""] = pair;
    if (!GHOSTTY_COLOUR_KEYS.has(key)) {
      return {
        problem:
          `That file sets ${key}, which Tervin does not read. Only a Ghostty theme holding nothing ` +
          `but its colours is read, so a whole config is refused rather than half used.`,
      };
    }
    let slot = key;
    let colour = value;
    if (key === "palette") {
      const entry = /^(\d+)\s*=\s*(\S+)$/.exec(value);
      const index = entry ? Number(entry[1]) : Number.NaN;
      if (!entry || !(index < ANSI_REQUIRED.length)) {
        return {
          problem: `"palette = ${value}" is not one of palette 0 to 15 followed by a colour.`,
        };
      }
      slot = `palette ${index}`;
      colour = entry[2] ?? "";
    }
    if (seen.has(slot)) {
      return { problem: `That file sets ${slot} twice, and there is no way to know which was meant.` };
    }
    if (!GHOSTTY_COLOUR.test(colour)) {
      return {
        problem: `That file gives ${slot} as ${JSON.stringify(colour)}, which is not a #rrggbb colour.`,
      };
    }
    seen.set(slot, colour);
  }

  const required = [
    ...ANSI_REQUIRED.map((_, index) => `palette ${index}`),
    "background",
    "foreground",
    "cursor-color",
  ];
  const missing = required.find((key) => !seen.has(key));
  // Nothing is invented for a missing colour, for the reason a fused theme missing its
  // foreground is refused: the value a terminal falls back to is not a value to make up.
  if (missing) return { problem: `That Ghostty theme has no ${missing}.` };

  const background = seen.get("background")!;
  const ansi: Record<string, string> = {};
  ANSI_REQUIRED.forEach((key, index) => {
    ansi[key] = seen.get(`palette ${index}`)!;
  });
  const dropped = ["cursor-text", "selection-background", "selection-foreground"].filter((k) => seen.has(k));
  const result = paletteFromDraft({
    id: themeIdFromName(name) || "ghostty-theme",
    name: name.trim() || "Ghostty theme",
    note: GHOSTTY_IMPORT_NOTE,
    drawnFor: relativeLuminance(background) > LIGHT_BACKGROUND ? "light" : "dark",
    background,
    text: { foreground: seen.get("foreground")!, cursor: seen.get("cursor-color")! },
    ansi,
  });
  return withDropped(result, dropped);
}

/**
 * An iTerm2 `.itermcolors` file's text as a palette, or the sentence naming what is wrong.
 *
 * The file is a property list: one dictionary of `<name> Color` entries, each a dictionary of
 * red, green and blue components between 0 and 1. `name` is the palette's name and the seed
 * of its id, as for a Ghostty theme, because the format carries no name of its own.
 *
 * What is kept and dropped follows `readGhosttyTheme`: the sixteen slots, the foreground and
 * the cursor are kept, the background decides `drawnFor` and is named in the note, and every
 * other `… Color` entry (bold, selection, link, badge) is read as a colour and dropped. A key
 * that is not a colour refuses the file, so iTerm2's whole preferences file is not half used.
 *
 * shortcut: components are read as sRGB whatever `Color Space` says (absent is Calibrated, as
 * iTerm2 reads it); the note names any other space, and any alpha below 1 that was dropped.
 * Convert Calibrated and P3 components if a scheme someone uses looks wrong.
 */
export function readItermColors(text: string, name: string): ForeignRead {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  const top = doc.documentElement.tagName === "plist" ? doc.documentElement.firstElementChild : null;
  if (doc.getElementsByTagName("parsererror").length > 0 || top?.tagName !== "dict") {
    return { problem: "That file is not a property list holding one dictionary, so it is not an iTerm2 colour scheme." };
  }
  const colours = new Map<string, string>();
  const spaces = new Set<string>();
  const translucent: string[] = [];
  const entries = [...top.children];
  for (let at = 0; at < entries.length; at += 2) {
    const key = entries[at]!;
    const value = entries[at + 1];
    const slot = key.textContent ?? "";
    // iTerm2 can write a light and a dark variant of each colour as well; they are dropped.
    if (/ Color \((Light|Dark)\)$/.test(slot) && value?.tagName === "dict") continue;
    if (key.tagName !== "key" || value?.tagName !== "dict" || !slot.endsWith(" Color")) {
      return {
        problem:
          `That file holds ${JSON.stringify(slot)}, which is not a colour. Only an iTerm2 colour ` +
          `scheme is read, so a whole preferences file is refused rather than half used.`,
      };
    }
    if (colours.has(slot)) {
      return { problem: `That file sets ${slot} twice, and there is no way to know which was meant.` };
    }
    const parts = new Map<string, string>();
    const fields = [...value.children];
    for (let f = 0; f < fields.length; f += 2) {
      const field = fields[f]?.textContent ?? "";
      if (parts.has(field)) {
        return { problem: `That file gives ${slot} its ${field} twice, and there is no way to know which was meant.` };
      }
      parts.set(field, fields[f + 1]?.textContent ?? "");
    }
    const rgb = ["Red", "Green", "Blue"].map((c) => Number(parts.get(`${c} Component`) ?? Number.NaN));
    if (!rgb.every((c) => c >= 0 && c <= 1)) {
      return { problem: `That file gives ${slot} without a red, green and blue component between 0 and 1.` };
    }
    colours.set(slot, `#${rgb.map((c) => Math.round(c * 255).toString(16).padStart(2, "0")).join("")}`);
    // iTerm2 reads a colour that names no space as Calibrated.
    const space = parts.get("Color Space") ?? "Calibrated";
    if (space !== "sRGB") spaces.add(space);
    if (Number(parts.get("Alpha Component") ?? 1) < 1) translucent.push(slot);
  }

  const required = [
    ...ANSI_REQUIRED.map((_, index) => `Ansi ${index} Color`),
    "Background Color",
    "Foreground Color",
    "Cursor Color",
  ];
  const missing = required.find((key) => !colours.has(key));
  if (missing) return { problem: `That iTerm2 colour scheme has no ${missing}.` };

  const background = colours.get("Background Color")!;
  const ansi: Record<string, string> = {};
  ANSI_REQUIRED.forEach((key, index) => {
    ansi[key] = colours.get(`Ansi ${index} Color`)!;
  });
  const read =
    (spaces.size > 0 ? ` Its colours are given in ${[...spaces].join(" and ")} and read as sRGB.` : "") +
    (translucent.length > 0 ? ` ${translucent.join(", ")} carried transparency, which a palette has none of.` : "");
  const kept = new Set(required);
  const dropped = [...colours.keys()].filter((slot) => !kept.has(slot));
  const result = paletteFromDraft({
    id: themeIdFromName(name) || "iterm-theme",
    name: name.trim() || "iTerm2 theme",
    note: `Imported from an iTerm2 colour scheme drawn for ${background}.${read}`,
    drawnFor: relativeLuminance(background) > LIGHT_BACKGROUND ? "light" : "dark",
    text: { foreground: colours.get("Foreground Color")!, cursor: colours.get("Cursor Color")! },
    ansi,
  });
  return withDropped(result, dropped);
}
