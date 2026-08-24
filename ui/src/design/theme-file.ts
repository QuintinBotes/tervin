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
 */

import {
  ANSI_ORDER,
  ANSI_REQUIRED,
  PALETTE_REQUIRED,
  bringForwardStoredTheme,
  describePaletteProblem,
} from "./themes";
import type { AnsiPalette, TerminalPalette } from "./themes";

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
  ansi: Record<string, string>;
}

/** A palette, or the one sentence saying why there is not one yet. */
export type PaletteOrProblem = { palette: TerminalPalette } | { problem: string };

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
  return { id, name, note: base.note, drawnFor: base.drawnFor, text, ansi };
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

  const candidate = {
    id: draft.id.trim(),
    name: draft.name.trim(),
    note: draft.note.trim(),
    drawnFor: draft.drawnFor,
    ...text,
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
 * A palette read out of another terminal's configuration.
 *
 * The shape `session_manager::palette` hands back, narrowed to what building a palette
 * needs. Structural rather than imported from `lib/api`, because `design/` does not know
 * the IPC boundary exists and should not learn: the caller maps one onto the other, and
 * this stays a function of sixteen colours and the file they came from.
 */
export interface ImportedPalette {
  /** The terminal's own name for itself — "iTerm2", "Ghostty", "Alacritty". */
  source: string;
  /** The file the colours were read from, abbreviated. The evidence for the claim. */
  path: string;
  /** The profile inside that file, when the format has profiles in it. */
  profile?: string;
  /** Sixteen `#rrggbb` colours in `ANSI_ORDER`'s order. */
  colors: readonly string[];
}

/**
 * A palette carrying imported colours, or the sentence saying why there is not one.
 *
 * **The sixteen colours are the user's; the foreground and the cursor are `base`'s.**
 * That split is the point rather than a shortcut. The sixteen are what a prompt
 * framework draws itself out of — oh-my-zsh, powerlevel10k and starship all do, which is
 * why importing them is worth doing at all — so those have to be exact. The other two
 * have no reliable equivalent across the formats this reads, and a foreground guessed
 * wrong is a terminal you cannot read.
 *
 * The background is nobody's here any more: it is the chrome's, so an import cannot
 * bring one across and there is nothing to explain away. The note says what did come.
 */
export function paletteFromImportedPalette(
  imported: ImportedPalette,
  base: TerminalPalette,
): PaletteOrProblem {
  if (imported.colors.length !== ANSI_ORDER.length) {
    // Refused rather than padded or truncated. A palette is exactly sixteen: fifteen
    // leaves the terminal drawing the sixteenth out of a palette that is not the user's,
    // and a seventeenth silently dropped is a colour they set and cannot find.
    return {
      problem:
        `A palette is ${ANSI_ORDER.length} colours and ${imported.source} gave ` +
        `${imported.colors.length}, so nothing was imported from ${imported.path}.`,
    };
  }

  const name = imported.profile
    ? `${imported.source} · ${imported.profile}`
    : `${imported.source} palette`;
  // One palette per source, so re-importing after retuning a colour replaces the entry
  // rather than adding a second one beside it with no way to tell them apart.
  const draft = draftFrom(base, `imported-${themeIdFromName(imported.source) || "palette"}`, name);
  ANSI_ORDER.forEach((key, index) => {
    draft.ansi[key] = imported.colors[index] ?? "";
  });
  draft.note =
    `Sixteen ANSI colours from ${imported.source}, ${imported.path}. ` +
    `The foreground and the cursor are ${base.name}'s — only the sixteen came across, ` +
    `and the background is the chrome's under either theme.`;

  const built = paletteFromDraft(draft);
  if ("problem" in built) {
    // Wrapped rather than passed through: `paletteFromDraft` answers about a field, and
    // whoever is reading this needs to know which file the field came out of.
    return {
      problem: `The palette from ${imported.source} (${imported.path}) was not imported: ${built.problem}`,
    };
  }
  return built;
}
