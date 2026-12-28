/**
 * The terminal's colours.
 *
 * A {@link TerminalPalette} is the sixteen ANSI colours, plus a foreground and a cursor
 * that only the palette editor and its contrast report read. Fifteen ship and more can be
 * authored or imported. They are not decoration: prompt frameworks such as oh-my-zsh,
 * powerlevel10k, starship and spaceship draw themselves out of the ANSI palette, so **the
 * palette is the user's prompt**, and none of them changes with the window's theme.
 *
 * **No palette that ships carries a background.** The terminal's background, ink and selection
 * are then the theme's `--terminal` tokens in `theme.css`, light under the light theme and dark
 * under the dark one; `toXtermTheme` reads them off the root. `TERMINAL_SURFACES` names
 * the two backgrounds for code that has to measure against them. A palette read from a Ghostty
 * theme does carry one (#1025), and a pane is then drawn on it (`ground.ts`).
 *
 * The ids are the ones the fused themes before spec 20.4 had, so a workspace, a terminal
 * profile or a pane that stored one still resolves, with one exception: the `paper`
 * palette was renamed `parchment`. A stored `paper` does not resolve, and
 * `resolvePalette`'s `matched: false` reports that rather than swallowing it.
 */

import { isHexColor } from "./contrast";
import { paletteGround } from "./ground";
import { t } from "../lib/strings";

/** The 16 standard ANSI colours a terminal renders text with. */
export interface AnsiPalette {
  black: string;
  red: string;
  green: string;
  yellow: string;
  blue: string;
  magenta: string;
  cyan: string;
  white: string;
  brightBlack: string;
  brightRed: string;
  brightGreen: string;
  brightYellow: string;
  brightBlue: string;
  brightMagenta: string;
  brightCyan: string;
  brightWhite: string;
}

/**
 * A terminal palette: what programs draw with, and nothing else.
 *
 * A background only where it came with one. See the module docblock.
 */
export interface TerminalPalette {
  id: string;
  name: string;
  /** One line on what this palette is for. Shown in the picker. */
  note: string;
  /**
   * The background these hues were chosen against.
   *
   * A statement about the palette, not about the chrome — which is why it is not called
   * `appearance` any more. Four of the fifteen were drawn for a light page, and on
   * Tervin's dark well their sixteen hues read low. Keeping the fact in the type is what
   * lets the picker say so at the point of choice rather than leaving it to be
   * discovered in a terminal that has gone quiet.
   */
  drawnFor: "dark" | "light";
  /** Default text colour in the well. */
  foreground: string;
  /** Cursor colour. */
  cursor: string;
  /** A Ghostty theme's own. With one, the terminal takes the two colours above as well. */
  background?: string;
  ansi: AnsiPalette;
}

/**
 * Build a palette with less repetition. Every colour is still explicit per palette — a
 * derived palette looks synthetic, and terminal colours in particular need hand-picking
 * to stay distinguishable from each other.
 */
function palette(
  id: string,
  name: string,
  drawnFor: "dark" | "light",
  note: string,
  foreground: string,
  cursor: string,
  ansi: AnsiPalette,
): TerminalPalette {
  return { id, name, drawnFor, note, foreground, cursor, ansi };
}

/*
 * The four palettes marked `drawnFor: "light"` carry a deviation from spec 20.4 worth
 * knowing about before reading them.
 *
 * The spec says their ANSI colours are untouched and only the background they no longer
 * own goes. Their sixteen hues are indeed untouched. Their **foreground and cursor are
 * not**: those were `#1B1D1C`-and-similar, chosen against a white page, and on the well
 * they measure about 1.1:1 — black text on black. Leaving them would have shipped four
 * picker entries that turn the terminal off. The spec protects the sixteen hues because
 * those are the user's prompt; the foreground is not a prompt colour, it is the default
 * the well is read through, and it has to be legible against the background it is
 * actually drawn on. So each of the four gets a light neutral from its own hue family.
 *
 * What that does *not* fix, and what is reported rather than hidden: their sixteen hues
 * are dark-on-light hues and read low against the well. `contrast.test.ts` carries the
 * measured floor for every palette on both terminal surfaces, the picker prints the weakest
 * slot beside the name, and each of the four says so in its own note.
 */
export const PALETTES: TerminalPalette[] = [
  palette(
    "tervin-dark",
    "Tervin Dark",
    "dark",
    "The default. Violet, green, amber and red on the violet well.",
    // The spec's own foreground: the default text of the well is a palette colour and
    // belongs to the palette even when it is near-white, and this one is warmed a
    // half-step toward the violet ground it is read on.
    "#D9D5DD",
    // Written out rather than shared with any interface colour. A palette is the user's
    // prompt and must not change because the furniture around it did: the last time the
    // cursor shared a value, the chrome was teal and the palette's cursor followed it out.
    "#8B84FF",
    // The spec's sixteen, in fourteen of the sixteen slots. This palette was the
    // teal-and-sage set drawn for the retired chrome, and it moved with the accent for
    // the reason the accent moved: it is the one palette every screenshot of this product
    // is taken in, so leaving it on the old hues would have shipped a violet workspace
    // around a teal terminal. The other fourteen palettes are untouched — a palette
    // somebody has chosen is theirs, and only the default is the product's to restate.
    //
    // **`blue` and `magenta` are held back from the spec, and the reason is a prompt.**
    // The spec drew both in the accent's own family: `blue` landed at hue 243 degrees against an
    // accent at 242 degrees, and the gap between `magenta` and `blue` closed from 73 degrees to 25. A
    // shell prompt is the one place in this product where the sixteen carry *structure*
    // rather than decoration — oh-my-zsh's `kphoen` paints `user@host:path` as red,
    // magenta, blue, and robbie-russell, agnoster and half the shipped themes separate
    // their fields the same way. At 25 degrees apart the host and the path stop being two
    // colours, and at 1 degree from the accent the path is painted the hue of the furniture
    // around it. Contrast did not catch this and could not: `blue` measured 5.08 on the
    // well and passed every floor `contrast.test.ts` holds. Legible and indistinguishable
    // are different properties, and only one of them was being checked.
    //
    // So these two are chosen for hue separation first: `blue` at 211 degrees and `magenta` at
    // 290, which restores the prompt's three fields to 66 and 79 degrees apart and puts `blue`
    // 31 degrees off the accent. Both still read as this palette rather than the retired one —
    // they are cooler and brighter than the teal-era pair, not a revert to it.
    {
      black: "#17151D",
      red: "#E66B73",
      green: "#50C878",
      yellow: "#D7B864",
      blue: "#6AA6E5",
      magenta: "#D28FE0",
      cyan: "#73BFD1",
      white: "#D9D5DD",
      brightBlack: "#77727D",
      brightRed: "#FF7B83",
      brightGreen: "#69E296",
      brightYellow: "#EFD078",
      brightBlue: "#8FBEF5",
      brightMagenta: "#DFA9F0",
      brightCyan: "#90D6E8",
      brightWhite: "#FAF7FC",
    },
  ),

  palette(
    "tervin-light",
    "Tervin Light",
    "light",
    "The brand hues inked for a light page. On the well they read low.",
    "#E6EAE8",
    "#6FB3AA",
    {
      black: "#1B1D1C",
      red: "#B04B47",
      green: "#4B8A45",
      yellow: "#996716",
      blue: "#3A6E96",
      magenta: "#7A5590",
      cyan: "#3D8880",
      white: "#5F6764",
      brightBlack: "#8B928F",
      brightRed: "#C96662",
      brightGreen: "#5FA357",
      brightYellow: "#B4801F",
      brightBlue: "#4E86B0",
      brightMagenta: "#9270A8",
      brightCyan: "#4E9C93",
      brightWhite: "#232624",
    },
  ),

  palette(
    "tervin-contrast",
    "Tervin High Contrast",
    "dark",
    // Was "Maximum legibility. Primary and secondary text meet WCAG AAA", which was a
    // claim about the chrome — and the chrome is no longer this object's to make claims
    // about. What is left is a claim about the sixteen, and `contrast.test.ts` holds it.
    "The widest separation between slots of the fifteen.",
    "#FFFFFF",
    "#7FD9CE",
    {
      black: "#1A1C1A",
      red: "#FF9B96",
      green: "#8FE585",
      yellow: "#F2C87A",
      blue: "#9EC8E8",
      magenta: "#D4B4E2",
      cyan: "#7FD9CE",
      white: "#E8ECE9",
      brightBlack: "#8A918D",
      brightRed: "#FFBDB9",
      brightGreen: "#B0F0A8",
      brightYellow: "#FFDFA6",
      brightBlue: "#C0DDF2",
      brightMagenta: "#E6CFEF",
      brightCyan: "#A6E8E0",
      brightWhite: "#FFFFFF",
    },
  ),

  palette(
    "graphite-mono",
    "Graphite Mono",
    "dark",
    "Near-monochrome. Colour reserved entirely for state.",
    "#E3E5E3",
    "#E3E5E3",
    {
      black: "#212322",
      red: "#C88580",
      green: "#8FB98A",
      yellow: "#C7A874",
      blue: "#93A6B4",
      magenta: "#A99BB2",
      cyan: "#8FB0AC",
      white: "#C2C6C4",
      brightBlack: "#6E736F",
      brightRed: "#DBA19C",
      brightGreen: "#A9CCA4",
      brightYellow: "#DBC194",
      brightBlue: "#AFC0CB",
      brightMagenta: "#C1B6C8",
      brightCyan: "#A9C7C3",
      brightWhite: "#F0F2F0",
    },
  ),

  palette(
    "slate",
    "Slate",
    "dark",
    "Cool neutral greys with a steady blue.",
    "#DDE3EA",
    "#6FA8C7",
    {
      black: "#1E242B",
      red: "#CE7F7F",
      green: "#7FB77E",
      yellow: "#CDA96B",
      blue: "#6FA8C7",
      magenta: "#A78FC0",
      cyan: "#6FBAB5",
      white: "#C2CAD3",
      brightBlack: "#68747F",
      brightRed: "#E29B9B",
      brightGreen: "#9BCE9A",
      brightYellow: "#E0C28C",
      brightBlue: "#93C2DA",
      brightMagenta: "#C0ACD3",
      brightCyan: "#92D0CB",
      brightWhite: "#EDF1F5",
    },
  ),

  palette(
    "ember",
    "Ember",
    "dark",
    "Warm copper and clay.",
    "#E9E1D8",
    "#C98F5E",
    {
      black: "#26211D",
      red: "#CE7E6E",
      green: "#9BB472",
      yellow: "#D9AE6A",
      blue: "#8FA6B8",
      magenta: "#B893A5",
      cyan: "#7EB2A8",
      white: "#CFC5B9",
      brightBlack: "#75695F",
      brightRed: "#E09B8D",
      brightGreen: "#B5CB90",
      brightYellow: "#EBC98C",
      brightBlue: "#AAC0CE",
      brightMagenta: "#D0AFBE",
      brightCyan: "#9CCAC0",
      brightWhite: "#F5EFE7",
    },
  ),

  palette(
    "moss",
    "Moss",
    "dark",
    "Deep green, easy for long sessions.",
    "#DEE5DD",
    "#79B58E",
    {
      black: "#1E241E",
      red: "#CC8380",
      green: "#8CC189",
      yellow: "#CFAE72",
      blue: "#87A9BC",
      magenta: "#AE96BE",
      cyan: "#79B5A8",
      white: "#C4CCC3",
      brightBlack: "#6B776B",
      brightRed: "#DFA09D",
      brightGreen: "#A8D6A5",
      brightYellow: "#E2C793",
      brightBlue: "#A5C3D3",
      brightMagenta: "#C7B3D3",
      brightCyan: "#98CDC2",
      brightWhite: "#EEF3ED",
    },
  ),

  palette(
    "ink-blue",
    "Ink Blue",
    "dark",
    "Navy and a cool cyan.",
    "#D8E1EC",
    "#5FB3C4",
    {
      black: "#1A2130",
      red: "#CC7F84",
      green: "#79B98C",
      yellow: "#CBA96E",
      blue: "#6E9FD4",
      magenta: "#A48EC9",
      cyan: "#5FB3C4",
      white: "#BCC6D3",
      brightBlack: "#5F6C7E",
      brightRed: "#E09BA0",
      brightGreen: "#96D0A8",
      brightYellow: "#DFC28E",
      brightBlue: "#92BAE4",
      brightMagenta: "#BFACDD",
      brightCyan: "#85CBDA",
      brightWhite: "#EAF0F7",
    },
  ),

  palette(
    // Renamed from `paper`: that word names a chrome now, and a picker holding "Paper"
    // beside a chrome called Paper would be two incompatible meanings in one panel.
    "parchment",
    "Parchment",
    "light",
    "Warm ink colours drawn for an off-white page. On the well they read low.",
    "#EDE7DA",
    "#6FAFA4",
    {
      black: "#232019",
      red: "#A94B42",
      green: "#4B7F3E",
      yellow: "#8C6415",
      blue: "#356A93",
      magenta: "#77518A",
      cyan: "#3F7F76",
      white: "#67614F",
      brightBlack: "#918A76",
      brightRed: "#C2645A",
      brightGreen: "#619B52",
      brightYellow: "#A87B22",
      brightBlue: "#4A82AD",
      brightMagenta: "#8F6BA3",
      brightCyan: "#4F978D",
      brightWhite: "#2E2A21",
    },
  ),

  palette(
    "porcelain",
    "Porcelain",
    "light",
    "Cool ink colours drawn for a white page. On the well they read low.",
    "#E4EAEF",
    "#62A6BE",
    {
      black: "#141A20",
      red: "#AB4A4F",
      green: "#437F49",
      yellow: "#8A6412",
      blue: "#2C6494",
      magenta: "#71518F",
      cyan: "#2F7A94",
      white: "#5A646E",
      brightBlack: "#8A939C",
      brightRed: "#C56469",
      brightGreen: "#589A5E",
      brightYellow: "#A67B1E",
      brightBlue: "#3E7CB0",
      brightMagenta: "#8B6BA9",
      brightCyan: "#3F93AF",
      brightWhite: "#1E262E",
    },
  ),

  palette(
    "nocturne",
    "Nocturne",
    "dark",
    "Low luminance throughout, built for night work.",
    "#C8CFD4",
    "#4E9A96",
    {
      black: "#14171A",
      red: "#B26C6C",
      green: "#6FA26C",
      yellow: "#B4915C",
      blue: "#6D8CA6",
      magenta: "#8F7DA3",
      cyan: "#4E9A96",
      white: "#A6ADB3",
      brightBlack: "#555E64",
      brightRed: "#C88686",
      brightGreen: "#89BB86",
      brightYellow: "#CBAA75",
      brightBlue: "#88A6BF",
      brightMagenta: "#A996BC",
      brightCyan: "#68B3AE",
      brightWhite: "#DDE3E7",
    },
  ),

  palette(
    "sandstone",
    "Sandstone",
    "light",
    "Warm sand ink colours drawn for a light page. On the well they read low.",
    "#EAE3D7",
    "#74AC9E",
    {
      black: "#2A251E",
      red: "#A54B41",
      green: "#4F7C3C",
      yellow: "#8A6113",
      blue: "#3A6788",
      magenta: "#755084",
      cyan: "#457C6F",
      white: "#6B6252",
      brightBlack: "#948A79",
      brightRed: "#BE6459",
      brightGreen: "#679A51",
      brightYellow: "#A67A21",
      brightBlue: "#4F7EA2",
      brightMagenta: "#8D6A9C",
      brightCyan: "#569488",
      brightWhite: "#352F26",
    },
  ),

  palette(
    "carbon",
    "Carbon",
    "dark",
    "Flat neutral dark with sharp separation between slots.",
    "#DEDEE1",
    "#6BA8B8",
    {
      black: "#1D1D20",
      red: "#CB8080",
      green: "#82B87C",
      yellow: "#CBA96A",
      blue: "#7C9FCB",
      magenta: "#A992C4",
      cyan: "#6BA8B8",
      white: "#C0C0C6",
      brightBlack: "#6A6A72",
      brightRed: "#DE9C9C",
      brightGreen: "#9FCF99",
      brightYellow: "#DFC28B",
      brightBlue: "#9CBADF",
      brightMagenta: "#C4B0D8",
      brightCyan: "#8CC2D0",
      brightWhite: "#EFEFF2",
    },
  ),

  palette(
    "solar-dim",
    "Solar Dim",
    "dark",
    "Muted amber, easy on tired eyes.",
    "#E4DFD1",
    "#B8A263",
    {
      black: "#23211B",
      red: "#C58275",
      green: "#93B172",
      yellow: "#D2B36B",
      blue: "#8AA3AE",
      magenta: "#AE96A8",
      cyan: "#84AFA1",
      white: "#C8C2B2",
      brightBlack: "#726D5F",
      brightRed: "#D89D91",
      brightGreen: "#AFC98F",
      brightYellow: "#E5CB8C",
      brightBlue: "#A6BCC5",
      brightMagenta: "#C7B2C1",
      brightCyan: "#A2C7BA",
      brightWhite: "#F1EDE1",
    },
  ),

  palette(
    "monochrome",
    "Monochrome",
    "dark",
    "No hue at all. State is shown by weight and marker, not colour.",
    "#E6E6E6",
    "#E6E6E6",
    {
      black: "#1C1C1C",
      red: "#9E9E9E",
      green: "#B4B4B4",
      yellow: "#C6C6C6",
      blue: "#A8A8A8",
      magenta: "#B0B0B0",
      cyan: "#BCBCBC",
      white: "#D4D4D4",
      brightBlack: "#6E6E6E",
      brightRed: "#C0C0C0",
      brightGreen: "#CECECE",
      brightYellow: "#DCDCDC",
      brightBlue: "#C4C4C4",
      brightMagenta: "#CACACA",
      brightCyan: "#D2D2D2",
      brightWhite: "#F4F4F4",
    },
  ),
];

/** The palette applied on first run. */
export const DEFAULT_PALETTE_ID = "tervin-dark";

/** One of the two backgrounds the terminal is drawn on. */
export interface TerminalSurface {
  name: string;
  /** `--terminal` in `theme.css`, under `.dark` and `:root`; `theme.test.ts` holds them equal. */
  background: string;
}

/** The terminal's two backgrounds, for measuring a palette without a stylesheet. */
export const TERMINAL_SURFACES: readonly TerminalSurface[] = [
  { get name() { return t("themes.dark"); }, background: "#05070c" },
  { get name() { return t("themes.light"); }, background: "#f8fafd" },
];

/** The surface the terminal is on: dark under the dark theme or "Always dark". */
export function terminalSurface(dark: boolean): TerminalSurface {
  return TERMINAL_SURFACES[dark ? 0 : 1]!;
}

/**
 * xterm's search-match decorations, which take hex and not a CSS variable: amber for
 * every match and violet for the one the search is on.
 */
export const SEARCH_MATCH = { match: "#D5AB68", active: "#625CFF" } as const;

/*
 * ---------------------------------------------------------------- the registry
 *
 * `PALETTES` is what ships. Palettes a user authors or imports live here instead, in
 * module state rather than in React state, because the two callers that decide what a
 * running terminal is coloured with are both outside a component: `applyAppearance` in
 * TerminalPane and `reportColorScheme` in the store. A hook would leave those two
 * resolving an id against the fifteen alone.
 *
 * The registry is replaced wholesale rather than appended to. The persisted list is the
 * whole truth about what the user has, so loading it twice must not produce thirty.
 */

/** Palettes registered at runtime. Replaced by `registerCustomPalettes`, never mutated. */
let customPalettes: TerminalPalette[] = [];

/**
 * How many custom palettes the registry will hold.
 *
 * The shipped list is capped at fifteen for a reason stated at the top of this file,
 * and this cap exists for a different one: the stored list is JSON in the workspace
 * database, editable by hand, and `findPalette` scans the registry on every resolution —
 * including once per pane whenever appearance changes. Sixty-four is far more than
 * anyone will author and still a bound, so a corrupt or generated file cannot put an
 * unbounded array in front of that scan.
 */
export const MAX_CUSTOM_PALETTES = 64;

/** What `registerCustomPalettes` accepted, why it turned anything down, and what it changed. */
export interface PaletteRegistration {
  /** The palettes now in the registry, in the order given. */
  registered: TerminalPalette[];
  /** One sentence per entry that was not registered, saying which and why. */
  rejected: string[];
  /**
   * One sentence per entry that was registered only after something was dropped.
   *
   * Separate from `rejected` because the entry *is* in the picker. A theme written
   * before the chrome and the palette were separate still carries chrome colours, and
   * the honest handling is to keep the sixteen and say what went — dropping it would
   * lose a palette somebody wrote, and taking it silently would leave them looking for
   * a background setting that no longer exists.
   */
  migrated: string[];
}

/*
 * The two lists below are what validation walks, and each is built from a map keyed by
 * the interface rather than written out as an array. The difference is the whole point:
 * an array would go stale the day someone adds a colour, and the validator would carry
 * on passing palettes with an unchecked value in them. As a map, a new field in
 * `TerminalPalette` or `AnsiPalette` is a compile error here until it is listed.
 *
 * Exported because the palette editor renders one field per entry. Deriving the form
 * from the same lists validation walks is what stops the editor offering a colour
 * nothing checks, or checking one it never offered.
 */

type RequiredKeys<T> = {
  [K in keyof T]-?: object extends Pick<T, K> ? never : K;
}[keyof T];

function keysOf<K extends string>(map: Record<K, true>): K[] {
  return Object.keys(map) as K[];
}

/** The palette's own two colours: what the well's text and cursor are drawn with. */
export const PALETTE_REQUIRED = keysOf<
  RequiredKeys<Omit<TerminalPalette, "id" | "name" | "note" | "drawnFor" | "ansi">>
>({
  foreground: true,
  cursor: true,
});

export const ANSI_REQUIRED = keysOf<RequiredKeys<AnsiPalette>>({
  black: true,
  red: true,
  green: true,
  yellow: true,
  blue: true,
  magenta: true,
  cyan: true,
  white: true,
  brightBlack: true,
  brightRed: true,
  brightGreen: true,
  brightYellow: true,
  brightBlue: true,
  brightMagenta: true,
  brightCyan: true,
  brightWhite: true,
});

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * A stored entry brought forward from before the chrome and the palette were separate.
 *
 * Returns the entry to validate and the sentence to report, or `null` when there was
 * nothing to bring forward. The shape it recognises is the fused `Theme`: a `surface`
 * object holding fourteen chrome colours, of which exactly two — `terminalFg` and
 * `cursor` — were ever the palette's business.
 *
 * Nothing is guessed. A fused theme that is missing those two fails validation
 * afterwards like any other malformed entry, and says which field it was.
 */
export function bringForwardStoredTheme(
  value: unknown,
): { value: unknown; note: string } | null {
  if (!isRecord(value) || !isRecord(value.surface)) return null;
  const { surface, appearance, ...rest } = value;
  const id = typeof value.id === "string" ? JSON.stringify(value.id) : t("themes.aStoredTheme");
  return {
    value: {
      ...rest,
      foreground: value.foreground ?? surface.terminalFg,
      cursor: value.cursor ?? surface.cursor,
      drawnFor: value.drawnFor ?? (appearance === "light" ? "light" : "dark"),
    },
    note:
      `${id} was written before the chrome and the palette were separate. Its sixteen ` +
      `colours, its foreground and its cursor were kept; its chrome colours were ` +
      `dropped, because the terminal background belongs to the window's theme.`,
  };
}

/**
 * Why `value` is not a palette, or null if it is one.
 *
 * A sentence rather than a boolean, and checked field by field rather than cast,
 * because the thing being validated arrives from a file a user can edit. A cast would
 * let `foreground: 42` through to xterm.js, which would render a terminal with
 * invisible text and nothing anywhere saying why. Every colour is required to be a hex
 * value for the same reason `contrast.ts` refuses to guess: a registered palette must
 * be measurable.
 */
export function describePaletteProblem(value: unknown): string | null {
  if (!isRecord(value)) return t("themes.notAnObject");
  if (typeof value.id !== "string" || value.id.trim() === "") return t("themes.noId");
  const id = JSON.stringify(value.id);
  if (typeof value.name !== "string" || value.name.trim() === "") {
    return t("themes.paletteHasNoName", { id });
  }
  // A note is required because the type requires it, and because every surface that
  // lists a palette prints one. An empty note would render as a blank second line.
  if (typeof value.note !== "string" || value.note.trim() === "") {
    return t("themes.paletteHasNoNote", { id });
  }
  if (value.drawnFor !== "dark" && value.drawnFor !== "light") {
    return t("themes.paletteDoesNotSayWhether", { id });
  }
  if (!isRecord(value.ansi)) return t("themes.paletteHasNoAnsiColours", { id });

  for (const key of PALETTE_REQUIRED) {
    const c = value[key];
    if (typeof c !== "string" || !isHexColor(c)) {
      return t("themes.paletteIsNotAHex", { id, key });
    }
  }
  if (value.background !== undefined && !(typeof value.background === "string" && isHexColor(value.background))) {
    return t("themes.paletteBackgroundIsNotA", { id });
  }
  for (const key of ANSI_REQUIRED) {
    const c = value.ansi[key];
    if (typeof c !== "string" || !isHexColor(c)) {
      return t("themes.paletteAnsiIsNotA", { id, key });
    }
  }
  return null;
}

/**
 * A palette read from a Ghostty theme before #1025 kept the theme's background in its note alone.
 * Only that exact sentence, and it is replaced, so a background taken out later stays out.
 */
function withItsBackground(p: TerminalPalette): TerminalPalette {
  const drawnFor = /^Imported from a Ghostty theme drawn for (#[0-9a-fA-F]{6})\.$/.exec(p.note);
  return drawnFor && !p.background ? { ...p, note: GHOSTTY_IMPORT_NOTE, background: drawnFor[1]! } : p;
}

/** The note of a palette read from a Ghostty theme file. */
export const GHOSTTY_IMPORT_NOTE = "Imported from a Ghostty theme, with its background.";

/**
 * Replace the custom palette registry, keeping only entries that are whole palettes.
 *
 * Returns what it kept, a sentence for each thing it did not, and a sentence for each
 * thing it changed on the way in, so the caller can say all three. A palette silently
 * missing from the picker after an import is the failure this shape exists to prevent,
 * and after the split a *silently altered* one is the second.
 */
export function registerCustomPalettes(list: readonly unknown[]): PaletteRegistration {
  const registered: TerminalPalette[] = [];
  const rejected: string[] = [];
  const migrated: string[] = [];

  for (const entry of list) {
    if (registered.length >= MAX_CUSTOM_PALETTES) {
      rejected.push(t("themes.moreThanCustomPalettesThe", { mAXCUSTOMPALETTES: MAX_CUSTOM_PALETTES }));
      break;
    }
    const forward = bringForwardStoredTheme(entry);
    const candidate = forward ? forward.value : entry;
    const problem = describePaletteProblem(candidate);
    if (problem !== null) {
      rejected.push(problem);
      continue;
    }
    const p = candidate as TerminalPalette;
    // A shipped id cannot be taken over. Otherwise a stored palette could shadow
    // `tervin-dark` and there would be no way back to the default from the picker.
    if (PALETTES.some((s) => s.id === p.id)) {
      rejected.push(t("themes.paletteUsesTheIdOf", { jSON: JSON.stringify(p.id) }));
      continue;
    }
    // Taken by what an extension adds, so neither can be drawn under the other's name. No palette
    // written or imported here can have such an id; only a hand-edited store can.
    if (p.id.startsWith(EXTENSION_HANDLE)) {
      rejected.push(t("themes.paletteUsesAnIdKept", { jSON: JSON.stringify(p.id) }));
      continue;
    }
    if (p.id.startsWith("ghostty:")) {
      rejected.push(t("themes.paletteUsesAnIdKept2", { jSON: JSON.stringify(p.id) }));
      continue;
    }
    if (registered.some((r) => r.id === p.id)) {
      rejected.push(t("themes.paletteIsListedTwice", { jSON: JSON.stringify(p.id) }));
      continue;
    }
    if (forward) migrated.push(forward.note);
    registered.push(withItsBackground(p));
  }

  customPalettes = registered;
  return { registered, rejected, migrated };
}

/** What the id of an extension's palette starts with. Mirrors `extensions::HANDLE` in the host. */
export const EXTENSION_HANDLE = "extension:";

/** The palettes of the extensions in use. Replaced whole, as the custom registry is. */
let extensionPalettes: TerminalPalette[] = [];

/**
 * Replace the palettes extensions add (spec 058), and return them.
 *
 * Kept apart from the person's own list, which is written to the settings store: these belong to
 * the extension and go with it. Each name ends in the extension's id, so every picker that prints
 * a name says where it came from, and each id holds the extension's, so none can take the place
 * of a shipped palette or one the person wrote.
 */
export function registerExtensionPalettes(
  extensions: ReadonlyArray<{ id: string; palettes: readonly unknown[] }>,
): TerminalPalette[] {
  extensionPalettes = extensions.flatMap(({ id, palettes }) =>
    palettes
      .filter((p): p is TerminalPalette => describePaletteProblem(p) === null)
      .map((p) => ({ ...p, id: `${EXTENSION_HANDLE}${id}/${p.id}`, name: `${p.name} · ${id}` })),
  );
  return extensionPalettes;
}

/** Ghostty's own colours, for a theme or config that sets only some (`color.zig`, `Config.zig`). */
export const GHOSTTY_COLOURS: Record<string, string> = {
  ...Object.fromEntries(
    (
      "1d1f21 cc6666 b5bd68 f0c674 81a2be b294bb 8abeb7 c5c8c6 " +
      "666666 d54e53 b9ca4a e7c547 7aa6da c397d8 70c0b1 eaeaea"
    )
      .split(" ")
      .map((colour, index) => [`palette ${index}`, `#${colour}`]),
  ),
  background: "#282c34",
  foreground: "#ffffff",
};

/** The palettes the person's Ghostty config makes (`lib/ghostty.ts`), under ids of their own. */
let ghosttyPalettes: TerminalPalette[] = [];

export function registerGhosttyPalettes(palettes: TerminalPalette[]): void {
  ghosttyPalettes = palettes;
}

/** Every palette that can be applied: shipped, the person's, the extensions', then Ghostty's. */
export function allPalettes(): TerminalPalette[] {
  return [...PALETTES, ...customPalettes, ...extensionPalettes, ...ghosttyPalettes];
}

/**
 * Whether anything defines this palette id.
 *
 * The question `findPalette` cannot answer. A terminal profile or a stored pane holds a
 * palette *by name*, and the palette it names can be deleted afterwards — so a caller
 * holding a stored id needs to know whether it still resolves before it acts as though
 * it does.
 */
export function paletteExists(id: string): boolean {
  return allPalettes().some((p) => p.id === id);
}

/**
 * Palette ids spec 20.4 renamed, and what they are called now.
 *
 * One entry, and it deliberately does *not* feed `resolvePalette`. A stored `paper` is a
 * palette this build does not have, and the product's answer to that is to say so and
 * let the user choose again rather than to quietly hand them a different palette — which
 * is the whole reason `matched: false` exists.
 *
 * What the table is for is the other kind of question: not "which palette is this" but
 * "what was this drawn for". `paper` was a light theme, and that fact is still true and
 * still useful after the id stopped resolving — `appearanceFromStored` needs it to work
 * out which theme a pre-split workspace was living in. A caller reconstructing state
 * the user never chose may use it; a caller resolving a choice the user *did* make may
 * not.
 */
export const RENAMED_PALETTES: Readonly<Record<string, string>> = {
  paper: "parchment",
};

/**
 * Resolve a palette id, saying whether it was actually found.
 *
 * The pair `findPalette` folds away. Applying the default to an unknown id is the right
 * behaviour — a workspace that cannot resolve its palette still has to render — but
 * doing it invisibly is not, because the id came from somewhere and that somewhere is
 * now wrong. A caller that can report it uses this; one that only has to paint uses
 * `findPalette`. A workspace that stored `paper` before the rename lands here.
 */
export function resolvePalette(id: string): { palette: TerminalPalette; matched: boolean } {
  const found = allPalettes().find((p) => p.id === id);
  return found ? { palette: found, matched: true } : { palette: PALETTES[0]!, matched: false };
}

/** Resolve an id to a palette, falling back to the default. See `resolvePalette`. */
export function findPalette(id: string): TerminalPalette {
  return resolvePalette(id).palette;
}

/**
 * The xterm.js theme for one palette, drawn on the terminal's own surface.
 *
 * The background, the ink, the cursor and the selection are the theme's `--terminal`
 * tokens (`theme.css`), read from the root's computed style when this is called, so the
 * terminal is light under the light theme and `#05070c` under the dark one. The palette
 * supplies the sixteen ANSI colours, and those four as well where it brings a background
 * (`ground.ts`). The alternate screen is on the same background.
 *
 * Read when called rather than passed in, so the caller has to call it after the `dark`
 * class has moved. `App` applies the theme in a layout effect for that reason. A token
 * that is not there (jsdom without `theme.css`) is left out, and xterm uses its own.
 *
 * The scrollbar and the inactive selection are left to xterm, which derives them from the
 * foreground and the selection, so they follow the theme with nothing written here.
 */
export function toXtermTheme(p: TerminalPalette): Record<string, string> {
  const style = getComputedStyle(document.documentElement);
  const own = paletteGround(p);
  const token = (name: string) => own?.[name] ?? style.getPropertyValue(name).trim();
  const surface = token("--terminal");
  const ink = token("--terminal-foreground");
  const theme: Record<string, string> = {
    background: surface,
    foreground: ink,
    cursor: own?.["--terminal-cursor"] ?? ink,
    // What the cursor punches through to.
    cursorAccent: surface,
    // Opaque, and xterm draws an opaque selection at 0.3 over the cell, so the text under
    // it keeps its own colour. xterm computes the selection's foreground when omitted.
    selectionBackground: token("--terminal-muted"),
    ...p.ansi,
  };
  return Object.fromEntries(Object.entries(theme).filter(([, value]) => value !== ""));
}
