/**
 * The theme file, and the draft the editor holds while a theme is being written.
 *
 * Two jobs that belong together because both are about a theme that is not yet a theme.
 *
 * A **draft** is what the editor edits: the same fields as a `Theme`, but every colour
 * is a string as typed, so a half-finished `#8c` is a state the form can hold rather
 * than a value that reaches `applyTheme`. `themeFromDraft` is the one door back, and it
 * either hands over a whole theme or the sentence saying what is missing.
 *
 * A **theme file** is a draft that survived that door, written as JSON a user can keep,
 * diff and send to somebody. The format is this module's alone. The host writes the
 * bytes and reads them back, and deliberately does not know which fields a theme has —
 * `crates/tervin-app/src/commands.rs` says why, and repeating the field list in Rust is
 * the drift that argument is about.
 */

import {
  ANSI_ORDER,
  ANSI_REQUIRED,
  SURFACE_OPTIONAL,
  SURFACE_REQUIRED,
  describeThemeProblem,
} from "./themes";
import type { AnsiPalette, SurfaceTokens, Theme } from "./themes";

/**
 * A theme being written, with every colour held as typed.
 *
 * The two colour tables are plain records rather than `SurfaceTokens` and `AnsiPalette`
 * for exactly that reason: mid-edit a field holds `#8c`, and a type that promised a
 * colour there would be a promise the editor breaks on every keystroke.
 */
export interface ThemeDraft {
  id: string;
  name: string;
  appearance: "dark" | "light";
  note: string;
  surface: Record<string, string>;
  ansi: Record<string, string>;
}

/** A theme, or the one sentence saying why there is not one yet. */
export type ThemeOrProblem = { theme: Theme } | { problem: string };

/**
 * The longest id a theme may have.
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
 * takes uppercase — so a theme the editor saved always exports, and the two rules can
 * only disagree about a file somebody wrote by hand. Lowercase here because every
 * shipped id is lowercase and a picker holding `Solarized` beside `nocturne` reads as
 * two conventions rather than one list.
 */
const THEME_ID = /^[a-z0-9][a-z0-9_-]*$/;

/** Whether `id` can be a theme's id, and so a file name. */
export function isThemeId(id: string): boolean {
  return id.length <= MAX_THEME_ID && THEME_ID.test(id);
}

/**
 * An id derived from a theme's name.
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
 * A copy, never the theme itself: the fifteen that ship are module constants, and an
 * editor that wrote through to one would change the theme under every workspace that
 * had chosen it, for the rest of the session, with nothing on disk to explain it.
 *
 * Optional surface tokens absent from `base` arrive as empty strings, which is how the
 * form says "derived" — `themeFromDraft` drops them again rather than sending `""` to
 * `applyTheme`, so an untouched optional token keeps the `color-mix` fallback.
 */
export function draftFrom(base: Theme, id = base.id, name = base.name): ThemeDraft {
  const surface: Record<string, string> = {};
  for (const key of SURFACE_REQUIRED) surface[key] = base.surface[key];
  for (const key of SURFACE_OPTIONAL) surface[key] = base.surface[key] ?? "";
  const ansi: Record<string, string> = {};
  for (const key of ANSI_REQUIRED) ansi[key] = base.ansi[key];
  return { id, name, appearance: base.appearance, note: base.note, surface, ansi };
}

/**
 * A whole theme from a draft, or the sentence saying what is wrong with it.
 *
 * Field-by-field validation is `describeThemeProblem`'s, which is also what the registry
 * runs on a stored theme — one implementation, so the editor cannot save something a
 * later load would refuse. The id rule is checked here rather than there because it is
 * about the *file*, and a theme that arrived without ever being a file is not wrong for
 * having an id that could not be one.
 */
export function themeFromDraft(draft: ThemeDraft): ThemeOrProblem {
  const surface: Record<string, string> = {};
  for (const key of SURFACE_REQUIRED) surface[key] = draft.surface[key]?.trim() ?? "";
  for (const key of SURFACE_OPTIONAL) {
    const value = draft.surface[key]?.trim() ?? "";
    // Left out rather than stored empty: absent means "derive it", and `""` would reach
    // `applyTheme` as `--tervin-dim: `, which paints nothing and says nothing.
    if (value !== "") surface[key] = value;
  }
  const ansi: Record<string, string> = {};
  for (const key of ANSI_REQUIRED) ansi[key] = draft.ansi[key]?.trim() ?? "";

  const candidate = {
    id: draft.id.trim(),
    name: draft.name.trim(),
    appearance: draft.appearance,
    note: draft.note.trim(),
    surface,
    ansi,
  };

  // The id first, and not because it is more important. `describeThemeProblem` answers
  // an empty id with "no id", which is the right fragment for a notice about a file that
  // failed to load and useless to somebody halfway through filling in a form — so the
  // sentence that says what an id may hold gets to go first.
  if (!isThemeId(candidate.id)) {
    return {
      problem:
        `An id may hold lowercase letters, digits, - and _, start with a letter or ` +
        `digit, and run to ${MAX_THEME_ID} characters. ${JSON.stringify(candidate.id)} ` +
        `cannot be a file name, and a theme is exported under its id.`,
    };
  }
  const problem = describeThemeProblem(candidate);
  if (problem !== null) return { problem };
  // Through `unknown`, because the tables are records of strings until the line above
  // has run. That check is the only thing that makes this a `Theme`, and it is the same
  // check the registry runs on a stored one.
  return { theme: candidate as unknown as Theme };
}

/**
 * A theme with its fields in a fixed order and nothing else in it.
 *
 * The order is the one the editor shows and the one `themeContrast` measures in, so a
 * diff between two exported themes reads top to bottom. Anything the object carried that
 * is not a theme field is dropped here, which is what keeps a hand-edited file from
 * putting an unread key into the stored registry and back out into the next export.
 */
function ordered(t: Theme): Theme {
  const surface: Record<string, string> = {};
  for (const key of SURFACE_REQUIRED) surface[key] = t.surface[key];
  for (const key of SURFACE_OPTIONAL) {
    const value = t.surface[key];
    if (value !== undefined) surface[key] = value;
  }
  const ansi: Record<string, string> = {};
  for (const key of ANSI_REQUIRED) ansi[key] = t.ansi[key];
  return {
    id: t.id,
    name: t.name,
    appearance: t.appearance,
    note: t.note,
    surface: surface as unknown as SurfaceTokens,
    ansi: ansi as unknown as AnsiPalette,
  };
}

/**
 * A theme as the text of a theme file.
 *
 * Two spaces and a trailing newline, because the file's whole reason to exist is that a
 * person can read it, keep it in a repository, and see a one-line diff when one colour
 * changes. A minified theme would diff as a single changed line every time.
 */
export function themeFileText(t: Theme): string {
  return `${JSON.stringify(ordered(t), null, 2)}\n`;
}

/**
 * A theme file's text back as a theme, or the sentence saying why it is not one.
 *
 * The host already refused anything that is not shaped like a theme, so this is the
 * second of two checks and not a duplicate of the first: that one asks whether the file
 * is a theme document at all — which is what decides whether its bytes may be handed to
 * the webview — and this one asks whether Tervin can apply it.
 */
export function readThemeFile(text: string): ThemeOrProblem {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    return { problem: `That file is not JSON: ${e instanceof Error ? e.message : String(e)}` };
  }
  const problem = describeThemeProblem(parsed);
  if (problem !== null) return { problem };
  return { theme: ordered(parsed as Theme) };
}

/**
 * A palette read out of another terminal's configuration.
 *
 * The shape `session_manager::palette` hands back, narrowed to what building a theme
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
 * A theme carrying an imported palette, or the sentence saying why there is not one.
 *
 * **The sixteen colours are the user's and everything else is `base`'s.** That split is
 * the point rather than a shortcut. The palette is what a prompt framework draws itself
 * out of — oh-my-zsh, powerlevel10k and starship all do, which is why importing it is
 * worth doing at all — so those sixteen have to be exact. The surface tokens have no
 * equivalent anywhere in a terminal's configuration: there is no `--tervin-raised` in an
 * `alacritty.toml`, and a theme that guessed at fourteen chrome colours to go with
 * sixteen real ones would be legible by luck.
 *
 * So the note says so. A user who imports a palette and finds their terminal background
 * unchanged has to be able to read why on the theme itself, not work it out.
 */
export function themeFromImportedPalette(palette: ImportedPalette, base: Theme): ThemeOrProblem {
  if (palette.colors.length !== ANSI_ORDER.length) {
    // Refused rather than padded or truncated. A palette is exactly sixteen: fifteen
    // leaves the terminal drawing the sixteenth out of a theme that is not the user's,
    // and a seventeenth silently dropped is a colour they set and cannot find.
    return {
      problem:
        `A palette is ${ANSI_ORDER.length} colours and ${palette.source} gave ` +
        `${palette.colors.length}, so nothing was imported from ${palette.path}.`,
    };
  }

  const name = palette.profile
    ? `${palette.source} · ${palette.profile}`
    : `${palette.source} palette`;
  // One theme per source, so re-importing after retuning a colour replaces the entry
  // rather than adding a second one beside it with no way to tell them apart.
  const draft = draftFrom(base, `imported-${themeIdFromName(palette.source) || "palette"}`, name);
  ANSI_ORDER.forEach((key, index) => {
    draft.ansi[key] = palette.colors[index] ?? "";
  });
  draft.note =
    `Sixteen ANSI colours from ${palette.source}, ${palette.path}. ` +
    `Chrome, terminal background and cursor are ${base.name}'s — only the palette ` +
    `came across.`;

  const built = themeFromDraft(draft);
  if ("problem" in built) {
    // Wrapped rather than passed through: `themeFromDraft` answers about a field, and
    // whoever is reading this needs to know which file the field came out of.
    return {
      problem: `The palette from ${palette.source} (${palette.path}) was not imported: ${built.problem}`,
    };
  }
  return built;
}
