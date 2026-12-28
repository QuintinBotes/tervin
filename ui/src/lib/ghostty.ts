/**
 * The person's Ghostty config, as Tervin uses it (#968).
 *
 * The host finds and reads the files (`crates/tervin-app/src/ghostty_config.rs`) and never
 * writes one. This decides what each line means here: a value for a setting Tervin has, a key for
 * an action Tervin has, or a line that is not used and why. No line is dropped without a reason.
 *
 * **What Ghostty says is drawn over the settings and never stored in them.** `drawnWith` lays the
 * values over the person's own record, and only where that record holds the default and the person
 * has not set the field in Tervin since. `ownAppearance` takes them off again, which is what is
 * stored, written to `settings.toml` and compared for the settings history. So the switch going
 * off puts everything back, and editing the Ghostty config moves Tervin with it.
 *
 * **Keys are more bindings, under the person's own.** One takes a chord from a default of Tervin's
 * and never from a chord the person chose. An action that would type into the terminal or run
 * something is never taken over.
 */

import * as api from "./api";
import { GHOSTTY_COLOURS, registerGhosttyPalettes, type TerminalPalette } from "../design/themes";
import { readGhosttyTheme } from "../design/theme-file";
import {
  DEFAULT_BINDINGS,
  GHOSTTY_ROW,
  PERFORMABLE_ACTIONS,
  customBindingLabel,
  formatChord,
  keymapFor,
  parseSequence,
  reservedByTerminal,
  sameChord,
  type BindingOverrides,
  type ChainedAction,
  type Chord,
  type CustomBinding,
  type KeyContext,
  type Keymap,
} from "./keymap";
import type { Appearance } from "./store";
import { LOOK_BOUNDS } from "./terminallook";
import { TMUX_KEYS } from "./tmuxkeys";

/** The settings a Ghostty config can give a value to. */
export const GHOSTTY_FIELDS = [
  "themeId",
  "fontFamily",
  "fontSize",
  "cursorStyle",
  "cursorBlink",
  "scrollback",
  "minimumContrast",
  "focusFollowsMouse",
  "terminalPaddingX",
  "terminalPaddingY",
  "fontWeight",
  "fontWeightBold",
  "copyOnSelect",
  "pasteOnClick",
  "optionAsMeta",
  "inactivePaneDim",
] as const;
export type GhosttyField = (typeof GHOSTTY_FIELDS)[number];
/** The fields a record from before #1004 can hold at their default without anyone having set them. */
const LATER_FIELDS = GHOSTTY_FIELDS.slice(GHOSTTY_FIELDS.indexOf("fontWeight"));
export const isGhosttyField = (field: string): field is GhosttyField =>
  (GHOSTTY_FIELDS as readonly string[]).includes(field);

/** Whether this launch is the first on this machine. The host writes it (`FIRST_RUN_KEY`). */
const FIRST_RUN_KEY = "firstRun";
/**
 * Set once the switch has been on: from then on the stored record holds only what was set in Tervin.
 * `USED` since #1004, and "true" before, when the record still held `LATER_FIELDS` at their defaults.
 */
const USED_KEY = "ghosttyUsed";
const USED = "2";

/** Where a line is, and what is said about it. */
export interface GhosttyNote {
  /** `~/.config/ghostty/config, line 3`. */
  at: string;
  /** The line as far as it is known here: `font-size = 14`, or the option's name alone. */
  line: string;
  why: string;
}

/** One key Tervin takes over. */
export interface GhosttyKey {
  /** As `parseSequence` reads it. */
  keys: string;
  action: string;
  arg?: string;
  when: KeyContext;
  performable: boolean;
  /** What its `chain` lines add, in order. */
  also?: ChainedAction[];
  /** Its line, and its `chain` lines after it. */
  notes: GhosttyNote[];
}

/** A config, read. */
export interface GhosttyRead {
  files: api.GhosttyConfig["files"];
  /** `themeId` is `themes`' instead, because it can differ between light and dark. */
  values: Partial<Omit<Pick<Appearance, GhosttyField>, "themeId">>;
  /** The palette for a light terminal and for a dark one. */
  themes: { light?: TerminalPalette; dark?: TerminalPalette };
  /** The lines each value came from; `why` says what was changed on the way, or is empty. */
  sources: Partial<Record<GhosttyField, GhosttyNote[]>>;
  keys: GhosttyKey[];
  unused: GhosttyNote[];
}

export interface GhosttyState {
  /** Null while the switch is off, and until the config has been read. */
  read: GhosttyRead | null;
  /** Whether the person, or a first launch, has answered the switch. */
  decided: boolean;
  /**
   * The fields set in Tervin, so that one set to the default counts. Null until the switch has been
   * on. From then on the stored record leaves the others out, which makes a field in it, or in
   * `settings.toml`, one the person set.
   */
  kept: GhosttyField[] | null;
  /** What the person's own record holds for the fields Ghostty's value is drawn over. */
  beneath: Partial<Appearance>;
  /** Whether the terminal is dark, which is which of the config's two themes is drawn. */
  dark: boolean;
}

export const GHOSTTY_OFF: GhosttyState = {
  read: null,
  decided: false,
  kept: null,
  beneath: {},
  dark: true,
};

// ---------------------------------------------------------------- the values

/** `settings.toml`'s bounds, which are the controls' (`APPEARANCE` in `settings_file.rs`). */
const FONT_SIZE = [9, 32] as const;
const SCROLLBACK = [1_000, 100_000] as const;
/** In percent: `MAX_INACTIVE_PANE_DIM`, which `store.ts` cannot hand to a module it imports. */
const MOST_DIM = 50;

/** The CSS weight each name of a font's style stands for. */
const WEIGHTS: Record<string, number> = {
  thin: 100, hairline: 100, extralight: 200, ultralight: 200, light: 300,
  regular: 400, normal: 400, book: 400, medium: 500, semibold: 600, demibold: 600,
  bold: 700, extrabold: 800, ultrabold: 800, black: 900, heavy: 900,
};

/** Characters that could close the stylesheet the DOM renderer writes a family into. */
const NOT_A_FONT = /[;{}<>\\"\n\r]/;

const BOOLEANS: Record<string, boolean> = {
  true: true, t: true, T: true, "1": true,
  false: false, f: false, F: false, "0": false,
};

/** The colours besides the sixteen that a palette takes from Ghostty (#1025). */
const TEXT_COLOURS = ["background", "foreground", "cursor-color"];

const REPLACED = "A later line replaces it.";
const CLEARED = "A later line clears it.";

/** Why an option Tervin knows the name of is not used, where there is more to say than that. */
const UNUSED_OPTIONS: Record<string, string> = {
  "scrollback-limit": "It counts bytes and Tervin counts lines. scrollback-limit-lines is used.",
  "scrollback-limit-bytes": "It counts bytes and Tervin counts lines. scrollback-limit-lines is used.",
  "mouse-reporting":
    "Programs in a pane can use the mouse in Tervin, and Toggle mouse reporting keeps it from one pane at a time.",
  "middle-click-action": "Settings, Appearance, Paste with a click has the middle button. Tervin pastes with one button.",
  "unfocused-split-fill": "A dimmed pane fades toward the terminal's own background.",
  "clipboard-read": "Tervin asks you each time a program wants to read the clipboard, and no file changes that.",
  "clipboard-write": "Whether a program may write the clipboard is asked or refused in Tervin, and no file changes that.",
  "clipboard-paste-protection": "Tervin's own question before a paste stays, whatever a file says.",
  "clipboard-paste-bracketed-safe": "Tervin's own question before a paste stays, whatever a file says.",
  "selection-word-chars": "Tervin has its own setting for it, which is not taken from Ghostty.",
  "scroll-to-bottom": "Tervin has its own setting for it, which is not taken from Ghostty.",
  "bell-features": "Tervin has its own settings for the bell, which are not taken from Ghostty.",
  "window-padding-balance": "Tervin leaves what is over from whole columns and rows at the right and the bottom.",
  "window-padding-color": "Tervin draws that space as the terminal's own background.",
};

/** A number moved to the nearest one Tervin allows, and what is said when it moved. */
function within(value: number, [least, most]: readonly [number, number]): [number, string] {
  if (value < least) return [least, `Used as ${least.toLocaleString()}, the least Tervin allows.`];
  if (value > most) return [most, `Used as ${most.toLocaleString()}, the most Tervin allows.`];
  return [value, ""];
}

/**
 * One option's value here with what was changed, or the reason it has none. `valid` is a value
 * Ghostty takes and Tervin cannot, so the line before it is no longer in force either.
 */
function valueOf(
  key: string,
  value: string,
): { value: string | number | boolean; note: string } | { why: string; valid?: true } {
  switch (key) {
    case "font-style":
    case "font-style-bold": {
      const weight = WEIGHTS[value.toLowerCase().replace(/[\s_-]/g, "")];
      // Not only truthy: a style called `constructor` finds something in any object.
      return typeof weight === "number"
        ? { value: weight, note: "" }
        : { why: "Tervin takes only the name of a weight here, such as Light or SemiBold.", valid: true };
    }
    case "font-variation":
    case "font-variation-bold": {
      const [axis = "", amount = ""] = value.split("=").map((part) => part.trim());
      if (axis !== "wght") return { why: "Of a font's axes Tervin sets the weight, wght, and no other." };
      if (!/^\d+(\.\d*)?$/.test(amount)) return { why: "It is not a weight." };
      const [weight, note] = within(Math.round(Number(amount)), LOOK_BOUNDS.fontWeight);
      return { value: weight, note: note || "Of a font with fixed weights Tervin draws the nearest one." };
    }
    case "copy-on-select":
      if (value === "clipboard") return { value: true, note: "" };
      if (value === "both") return { value: true, note: "Tervin copies to the clipboard. It has no second one for selections." };
      if (value === "none" || value === "false") return { value: false, note: "" };
      // On macOS Ghostty keeps these in a pasteboard of its own, so the clipboard stays as it was.
      return value === "true" || value === "primary"
        ? { value: false, note: "Ghostty copies to a second clipboard here, which Tervin does not have, so nothing is copied." }
        : { why: "It is not one of Ghostty's values." };
    case "right-click-action":
      if (value === "context-menu") return { value: "off", note: "" };
      if (value === "paste") {
        return { value: "right", note: "It asks first as ⌘V does, and not while a program uses the mouse." };
      }
      return ["copy", "copy-or-paste", "ignore"].includes(value)
        ? { why: "A right-click opens the pane's menu in Tervin, or pastes.", valid: true }
        : { why: "It is not one of Ghostty's values." };
    case "macos-option-as-alt":
      if (value === "left" || value === "right") return { value, note: "" };
      return value === "true" || value === "false"
        ? { value: value === "true" ? "both" : "none", note: "" }
        : { why: "It is not one of Ghostty's values." };
    case "unfocused-split-opacity": {
      if (!/^(\d+(\.\d*)?|\.\d+)$/.test(value)) return { why: "It is not an opacity." };
      const asked = Math.round(100 * (1 - Math.min(1, Number(value))));
      const dim = Math.min(asked, MOST_DIM);
      return { value: dim / 100, note: dim < asked ? `Dimmed by ${dim}%, the most Tervin allows.` : "" };
    }
    case "font-size": {
      if (!/^\d+(\.\d*)?$/.test(value)) return { why: "It is not a size." };
      const [size, note] = within(Number(value), FONT_SIZE);
      return { value: size, note };
    }
    case "scrollback-limit-lines": {
      const digits = value.replace(/_/g, "");
      if (value !== "unlimited" && !/^\d+$/.test(digits)) return { why: "It is not a number of lines." };
      const [lines, note] = within(value === "unlimited" ? Infinity : Number(digits), SCROLLBACK);
      return { value: lines, note };
    }
    case "minimum-contrast": {
      if (!/^\d+(\.\d*)?$/.test(value)) return { why: "It is not a contrast ratio." };
      const [ratio, note] = within(Number(value), LOOK_BOUNDS.minimumContrast);
      return { value: ratio, note };
    }
    case "window-padding-x":
    case "window-padding-y": {
      if (!/^\d+(\s*,\s*\d+)?$/.test(value)) return { why: "It is not a number of points, or two." };
      const [first, second = first] = value.split(",").map(Number) as [number, number?];
      const across = key === "window-padding-x";
      const [space, note] = within(first, LOOK_BOUNDS[across ? "terminalPaddingX" : "terminalPaddingY"]);
      if (first === second) return { value: space, note };
      const sides = across ? "the left and the right" : "the top and the bottom";
      return { value: space, note: `Used as ${space} for both: Tervin has one number for ${sides}.` };
    }
    case "cursor-style":
      return ["block", "bar", "underline"].includes(value)
        ? { value, note: "" }
        : { why: "Tervin draws a block, a bar or an underline.", valid: true };
    default:
      return typeof BOOLEANS[value] === "boolean" ? { value: BOOLEANS[value]!, note: "" } : { why: "It is not true or false." };
  }
}

const FIELD_OF: Record<string, Exclude<GhosttyField, "themeId" | "fontFamily">> = {
  "font-size": "fontSize",
  "cursor-style": "cursorStyle",
  "cursor-style-blink": "cursorBlink",
  "scrollback-limit-lines": "scrollback",
  "minimum-contrast": "minimumContrast",
  "focus-follows-mouse": "focusFollowsMouse",
  "window-padding-x": "terminalPaddingX",
  "window-padding-y": "terminalPaddingY",
  "font-style": "fontWeight",
  "font-variation": "fontWeight",
  "font-style-bold": "fontWeightBold",
  "font-variation-bold": "fontWeightBold",
  "copy-on-select": "copyOnSelect",
  "right-click-action": "pasteOnClick",
  "macos-option-as-alt": "optionAsMeta",
  "unfocused-split-opacity": "inactivePaneDim",
};

function noteOf(config: api.GhosttyConfig, { file, line, key, value, action }: api.GhosttyLine): GhosttyNote {
  return {
    at: `${config.files[file]?.path ?? "?"}, line ${line}`,
    line:
      key === null
        ? "This line"
        : value === null
          ? key
          : `${key} = ${value}${action === null ? "" : `=${action}`}`,
    why: "",
  };
}

/** What a config says, line by line. `defaults` is Tervin's own record, for the fallback font. */
export function readGhosttyConfig(config: api.GhosttyConfig, defaults: Appearance): GhosttyRead {
  const read: GhosttyRead = {
    files: config.files,
    values: {},
    themes: {},
    sources: {},
    keys: [],
    unused: [],
  };
  const refuse = (note: GhosttyNote, why: string) => read.unused.push({ ...note, why });
  // Each setting's lines in force so far. More than one only for the fonts, which add up.
  const inForce = new Map<string, GhosttyNote[]>();
  const drop = (slot: string, why: string) => {
    for (const note of inForce.get(slot) ?? []) refuse(note, why);
    inForce.delete(slot);
  };
  const fonts: string[] = [];
  const taken: Record<string, string | number | boolean> = {};
  const colours: Record<string, string> = {};
  const bindings: Bindings = { keys: new Map(), last: null };

  for (const row of config.lines) {
    const { key, value, action } = row;
    const field = FIELD_OF[key ?? ""];
    const note = noteOf(config, row);
    if (row.problem !== null) {
      refuse(note, `Not used: ${row.problem}.`);
    } else if (key === null || key === "config-file") {
      continue;
    } else if (key === "keybind") {
      readKey(value ?? "", action, note, bindings, refuse);
    } else if (value === null || !(field || ["font-family", "palette", "theme", ...TEXT_COLOURS].includes(key))) {
      refuse(note, UNUSED_OPTIONS[key] ?? "Tervin has no setting for it.");
    } else if (key === "palette" && value !== "") {
      const [index = "", colour = ""] = value.split("=");
      if (Number(index) > 15) {
        refuse(note, "Tervin's palette holds the colours 0 to 15.");
        continue;
      }
      drop(`palette ${index}`, REPLACED);
      inForce.set(`palette ${index}`, [note]);
      colours[`palette ${index}`] = colour;
    } else if (value === "") {
      // An empty value is Ghostty's default again, so what was set before it is not in force.
      for (const slot of [...inForce.keys()]) {
        if (slot === key || slot.startsWith(`${key} `)) drop(slot, CLEARED);
      }
      if (key === "font-family") fonts.length = 0;
      else if (key === "palette") {
        for (const slot of Object.keys(colours)) if (slot.startsWith("palette ")) delete colours[slot];
      } else delete colours[key];
    } else if (TEXT_COLOURS.includes(key)) {
      drop(key, REPLACED);
      inForce.set(key, [note]);
      colours[key] = value;
    } else if (key === "font-family") {
      if (NOT_A_FONT.test(value)) {
        refuse(note, "It holds a character a font's name cannot.");
        continue;
      }
      fonts.push(value);
      inForce.set(key, [...(inForce.get(key) ?? []), note]);
    } else if (key === "theme") {
      drop(key, REPLACED);
      inForce.set(key, [note]);
    } else if (field) {
      const mine = valueOf(key, value);
      if ("why" in mine) {
        refuse(note, mine.why);
        if (mine.valid) drop(key, REPLACED);
        continue;
      }
      drop(key, REPLACED);
      inForce.set(key, [{ ...note, why: mine.note }]);
      taken[key] = mine.value;
    }
  }

  // Ghostty looks a style up in the font it is given, and has none to look in without one.
  if (fonts.length === 0) {
    for (const key of ["font-style", "font-style-bold"]) drop(key, "Ghostty uses it only with a font-family, and none is set.");
  }
  for (const key of ["font-variation", "font-variation-bold"]) {
    if (inForce.has(key)) drop(key.replace("variation", "style"), `The ${key} line sets the weight.`);
  }
  for (const [key, field] of Object.entries(FIELD_OF)) {
    const notes = inForce.get(key);
    if (!notes) continue;
    read.sources[field] = notes;
    Object.assign(read.values, { [field]: taken[key] });
  }
  if (fonts.length > 0) {
    // Tervin's own list behind it, so a font that is not installed is not a proportional one.
    read.values.fontFamily = [...fonts.map((f) => `"${f}"`), defaults.fontFamily].join(", ");
    read.sources.fontFamily = inForce.get("font-family")!;
  }
  readThemes(config, colours, inForce, read, refuse);
  read.keys = [...bindings.keys.values()];
  return read;
}

/** A theme file's colours. It is a config file to Ghostty, so the lines that are not one are said. */
function themeColours(
  config: api.GhosttyConfig,
  theme: api.GhosttyConfig["themes"][number],
  refuse: (note: GhosttyNote, why: string) => void,
): Record<string, string> {
  const colours: Record<string, string> = {};
  for (const row of theme.lines) {
    const note = noteOf(config, row);
    const [index = "", colour = ""] = (row.value ?? "").split("=");
    if (row.problem !== null) refuse(note, `Not used: ${row.problem}.`);
    else if (row.key && TEXT_COLOURS.includes(row.key)) {
      if (row.value) colours[row.key] = row.value;
      else delete colours[row.key];
    } else if (row.key !== "palette") {
      refuse(
        note,
        UNUSED_OPTIONS[row.key ?? ""] ??
          "Tervin takes the background, the text, the cursor and the colours 0 to 15 from a theme.",
      );
    } else if (row.value === "") {
      for (const slot of Object.keys(colours)) if (slot.startsWith("palette ")) delete colours[slot];
    } else if (Number(index) > 15) refuse(note, "Tervin's palette holds the colours 0 to 15.");
    else colours[`palette ${index}`] = colour;
  }
  return colours;
}

/** The palette for each half, from the theme and then the config's own colours over it. */
function readThemes(
  config: api.GhosttyConfig,
  colours: Record<string, string>,
  inForce: Map<string, GhosttyNote[]>,
  read: GhosttyRead,
  refuse: (note: GhosttyNote, why: string) => void,
): void {
  const line = inForce.get("theme")?.[0];
  const own = [...inForce].flatMap(([slot, notes]) =>
    slot.startsWith("palette ") || TEXT_COLOURS.includes(slot) ? notes : [],
  );
  const broken = config.themes.filter((theme) => theme.problem !== null);
  if (line && broken.length > 0) {
    refuse(line, broken.map((theme) => `${theme.name}: ${theme.problem}.`).join(" "));
  }
  const ofThemes = new Map(config.themes.map((theme) => [theme, themeColours(config, theme, refuse)]));
  for (const mode of ["light", "dark"] as const) {
    const theme = config.themes.find((candidate) => candidate[mode] && candidate.problem === null);
    if (!theme && own.length === 0) continue;
    const all: Record<string, string> = { ...GHOSTTY_COLOURS, ...(theme && ofThemes.get(theme)), ...colours };
    // Ghostty draws a cursor nobody coloured in the text's colour.
    all["cursor-color"] ??= all.foreground!;
    const text = Object.entries(all).map(([key, value]) =>
      key.startsWith("palette ") ? `palette = ${key.slice("palette ".length)}=${value}` : `${key} = ${value}`,
    );
    const result = readGhosttyTheme(text.join("\n"), theme?.name ?? "Ghostty colours");
    // Every colour above is one the host checked, so there is no problem to report here.
    if ("problem" in result) continue;
    read.themes[mode] = {
      ...result.palette,
      id: `ghostty:${mode}`,
      note: "From your Ghostty config.",
    };
    read.sources.themeId = config.themes.some((t) => t.problem === null) && line ? [line, ...own] : own;
  }
}

// ------------------------------------------------------------------ the keys

/** Ghostty's actions that Tervin has, with the parameter that makes it that one. */
const ACTIONS: Record<string, string> = {
  new_window: "window.new",
  new_tab: "tab.new",
  previous_tab: "tab.prev",
  next_tab: "tab.next",
  "move_tab:-1": "tab.move.prev",
  "move_tab:1": "tab.move.next",
  close_tab: "tab.close",
  "close_tab:this": "tab.close",
  close_surface: "pane.close",
  "new_split:right": "pane.split.right",
  "new_split:down": "pane.split.down",
  "goto_split:previous": "pane.focus.prev",
  "goto_split:next": "pane.focus.next",
  "goto_split:left": "pane.focus.left",
  "goto_split:right": "pane.focus.right",
  "goto_split:up": "pane.focus.up",
  "goto_split:down": "pane.focus.down",
  toggle_split_zoom: "pane.zoom",
  equalize_splits: "pane.equalize",
  toggle_command_palette: "palette.open",
  start_search: "search.open",
  clear_screen: "terminal.clear",
  toggle_mouse_reporting: "terminal.mouse",
  select_all: "terminal.selectAll",
  reset_font_size: "terminal.zoomReset",
  "jump_to_prompt:-1": "block.prev",
  "jump_to_prompt:1": "block.next",
};

/** What one of those does otherwise than Ghostty. */
const DIFFERS: Record<string, string> = {
  "move_tab:-1": "Tervin stops at the first tab, where Ghostty goes round to the last.",
  "move_tab:1": "Tervin stops at the last tab, where Ghostty goes round to the first.",
};

const NO_TABLES = "Tervin has no key tables, in which a key means something else until the table is left.";

/** Actions that put something into the terminal. Never taken over, whatever they would send. */
const TYPES = new Set([
  "text", "csi", "esc", "cursor_key", "paste_from_clipboard", "paste_from_selection",
  "write_scrollback_file", "write_screen_file", "write_selection_file",
]);

/** Why Ghostty itself refuses the action, so that the line changes nothing. The host leaves the `:`. */
function invalid(action: string): string | null {
  const [name = "", parameter = ""] = action.split(":");
  if (action.endsWith(":") && name in ACTIONS) return "That action takes no parameter.";
  if (/^(in|de)crease_font_size$/.test(name) && !/^\d+(\.\d+)?$/.test(parameter)) return "It does not say by how much.";
  return null;
}

/** The Tervin action a Ghostty one is, or why there is none. */
function actionFor(action: string): { action: string; arg?: string; note?: string } | { why: string } {
  const [name = "", parameter = ""] = action.split(":");
  if (TYPES.has(name)) return { why: "It would send something to the terminal, and Tervin takes no such key from a file." };
  const same = ACTIONS[action];
  if (same) return { action: same, ...(DIFFERS[action] ? { note: DIFFERS[action] } : {}) };
  if (name === "goto_tab" && /^[1-9]\d{0,3}$/.test(parameter)) {
    return {
      action: "tab.goto",
      arg: parameter,
      note: "With fewer tabs Tervin says so, where Ghostty goes to the last one.",
    };
  }
  if (name === "increase_font_size" || name === "decrease_font_size") {
    return {
      action: name === "increase_font_size" ? "terminal.zoomIn" : "terminal.zoomOut",
      ...(Number(parameter) === 1 ? {} : { note: "Tervin's step is 1." }),
    };
  }
  const divider = /^resize_split:(left|right|up|down),\d+$/.exec(action);
  if (divider) return { action: `pane.resize.${divider[1]}`, note: "Tervin's step is its own." };
  if (/^(de)?activate_(all_)?key_table/.test(name)) return { why: NO_TABLES };
  if (name === "toggle_quick_terminal") {
    return { why: "Tervin's quick terminal has a system-wide key of its own, in Settings, Keyboard." };
  }
  if (name === "copy_to_clipboard") return { why: "Copy is macOS's own ⌘C in Tervin." };
  return { why: "Tervin has no action for it." };
}

/** Ghostty's names for the keys that are not one character, W3C's and the ones from before 1.2. */
const KEY_NAMES: Record<string, string> = {
  arrow_up: "up", arrow_down: "down", arrow_left: "left", arrow_right: "right",
  up: "up", down: "down", left: "left", right: "right",
  page_up: "pageup", page_down: "pagedown", home: "home", end: "end",
  insert: "insert", delete: "delete", backspace: "backspace",
  enter: "enter", tab: "tab", escape: "escape", space: "space",
  backquote: "`", grave_accent: "`", backslash: "\\", comma: ",", period: ".", slash: "/",
  semicolon: ";", quote: "'", apostrophe: "'", minus: "-", equal: "=",
  bracket_left: "[", bracket_right: "]", left_bracket: "[", right_bracket: "]",
  zero: "0", one: "1", two: "2", three: "3", four: "4",
  five: "5", six: "6", seven: "7", eight: "8", nine: "9",
};

/** shortcut: `super` is Command and `ctrl` is Control, as on macOS; map `ctrl` to `mod` once Linux is a tested platform. */
const MODIFIERS: Record<string, "mod" | "ctrl" | "alt" | "shift"> = {
  super: "mod", cmd: "mod", command: "mod",
  ctrl: "ctrl", control: "ctrl",
  alt: "alt", opt: "alt", option: "alt",
  shift: "shift",
};

/** One trigger as a chord Tervin reads, or null. Modifiers and key come in any order. */
function chordOf(trigger: string): string | null {
  const modifiers = new Set<string>();
  let key: string | null = null;
  for (const part of trigger.split("+")) {
    const modifier = MODIFIERS[part];
    if (modifier) {
      if (modifiers.has(modifier)) return null;
      modifiers.add(modifier);
      continue;
    }
    if (key !== null) return null;
    // `KeyA`, `Digit1` and `ArrowUp` are W3C's spelling of `key_a`, `digit_1` and `arrow_up`.
    const name = /^[A-Z][A-Za-z0-9]+$/.test(part)
      ? part.replace(/([a-z])([A-Z0-9])/g, "$1_$2").toLowerCase()
      : part;
    key =
      KEY_NAMES[name] ??
      /^(?:key_([a-z])|digit_([0-9]))$/.exec(name)?.slice(1).find(Boolean) ??
      (/^f([1-9]|1\d|2[0-4])$/.test(name) || [...name].length === 1 ? name.toLowerCase() : null);
    if (key === null) return null;
  }
  return key === null ? null : [...["mod", "ctrl", "alt", "shift"].filter((m) => modifiers.has(m)), key].join("+");
}

const NOT_PERFORMABLE =
  "It asks for the key back when nothing happens, which Tervin does only for closing, moving and going to a tab or pane by number.";

const whenOf = (action: string): KeyContext =>
  DEFAULT_BINDINGS.find((b) => b.id === action)?.when ?? "global";

interface Bindings {
  /** What is in force so far, by its chords. */
  keys: Map<string, GhosttyKey>;
  /** The binding a `chain` line would add to. */
  last: string | null;
}

/** Read one `keybind` line into `bindings`. */
function readKey(
  trigger: string,
  action: string | null,
  note: GhosttyNote,
  bindings: Bindings,
  refuse: (note: GhosttyNote, why: string) => void,
): void {
  const { keys, last } = bindings;
  const drop = (written: string, why: string) => {
    for (const line of keys.get(written)!.notes) refuse(line, why);
    keys.delete(written);
  };
  if (action === null) {
    for (const written of [...keys.keys()]) drop(written, CLEARED);
    bindings.last = null;
    if (trigger === "clear") {
      refuse(note, "It clears the lines above it, which is done. Tervin's own keys stay; Settings, Keyboard changes them.");
    }
    return;
  }
  const wrong = invalid(action);
  if (wrong) return refuse(note, wrong);
  if (trigger === "chain") {
    const key = last === null ? undefined : keys.get(last);
    if (!key) return refuse(note, "The key it adds an action to is not used.");
    const mine = actionFor(action);
    const why =
      "why" in mine
        ? mine.why
        : (key.also?.at(-1) ?? key).action === "window.new"
          ? "Tervin cannot go on in a window it has just opened."
          : key.performable && !PERFORMABLE_ACTIONS.has(mine.action)
            ? NOT_PERFORMABLE
            : null;
    if ("why" in mine || why !== null) {
      // The key would do both in Ghostty. Doing the first alone is not what the config says.
      drop(last!, "A chain line adds an action to it that Tervin cannot, and half of it is not what your config says.");
      bindings.last = null;
      return refuse(note, why!);
    }
    key.also = [...(key.also ?? []), { action: mine.action, ...(mine.arg ? { arg: mine.arg } : {}) }];
    // A key works no wider than the narrowest of its actions.
    if (whenOf(mine.action) === "terminal") key.when = "terminal";
    key.notes.push({ ...note, why: mine.note ?? "It acts on the pane that has the keyboard by then." });
    return;
  }
  bindings.last = null;
  if (/^[^+>/]+\//.test(trigger)) return refuse(note, NO_TABLES);
  let rest = trigger;
  let performable = false;
  let declined: string | null = null;
  for (;;) {
    const flag = /^(all|global|unconsumed|performable):/.exec(rest)?.[1];
    if (!flag) break;
    if (flag === "global") declined = "A key held system-wide is set in Settings, Keyboard.";
    else if (flag === "all") declined = "Tervin sends a key's action to one pane.";
    else if (flag === "unconsumed") declined = "Tervin does not both act on a key and pass it on.";
    else performable = true;
    rest = rest.slice(flag.length + 1);
  }
  const chords = rest.split(">").map(chordOf);
  const unknown = chords.indexOf(null);
  const known = unknown < 0 ? chords : chords.slice(0, unknown);

  // The last line for a key stands, also when Tervin has nothing for it. So does a sequence over
  // its own first key, and a key over the sequences it starts.
  let replaced = false;
  for (const written of [...keys.keys()]) {
    const earlier = written.split(" ");
    if (!earlier.every((chord, at) => at >= known.length || chord === known[at])) continue;
    const starts = earlier.length < chords.length;
    if (starts ? action === "unbind" || earlier.length > known.length : unknown >= 0) continue;
    drop(written, REPLACED);
    replaced = true;
  }
  if (action === "unbind") {
    if (!replaced) refuse(note, "Tervin's own keys stay; Settings, Keyboard changes them.");
    return;
  }
  if (declined) return refuse(note, declined);
  const written = chords.join(" ");
  const parsed = unknown < 0 ? parseSequence(written) : null;
  if (!parsed) return refuse(note, "Tervin cannot name that key.");
  if (chords.includes("escape", 1)) return refuse(note, "Escape lets go of a sequence in Tervin.");
  if (action === "ignore") return refuse(note, "Tervin has no action that does nothing.");

  const mine = actionFor(action);
  if ("why" in mine) return refuse(note, mine.why);
  if (performable && !PERFORMABLE_ACTIONS.has(mine.action)) {
    return refuse(note, NOT_PERFORMABLE);
  }
  const when = whenOf(mine.action);
  const reserved = reservedByTerminal(parsed[0]!, when);
  if (reserved && "refused" in reserved) return refuse(note, reserved.refused);
  keys.set(written, {
    keys: written,
    action: mine.action,
    ...(mine.arg ? { arg: mine.arg } : {}),
    when,
    performable,
    notes: [{ ...note, why: mine.note ?? "" }],
  });
  bindings.last = written;
}

/** Whether pressing one of two bindings could be the start, or the whole, of the other. */
export function overlap(a: Chord[], b: Chord[]): boolean {
  return a.every((chord, at) => at >= b.length || sameChord(chord, b[at]!));
}

/** The keys in force, with what each took from Tervin and which the person's own stopped. */
export interface GhosttyLayer {
  overrides: BindingOverrides;
  custom: CustomBinding[];
  used: { key: GhosttyKey; label: string; took: string[] }[];
  /** A Tervin action whose default chord went to a key of Ghostty's, and that key's label. */
  taken: Record<string, string>;
  unused: GhosttyNote[];
}

/** Ghostty's keys laid under the person's own bindings and over Tervin's defaults. */
export function ghosttyLayer(
  keys: GhosttyKey[],
  overrides: BindingOverrides,
  custom: CustomBinding[],
): GhosttyLayer {
  const out: GhosttyLayer = { overrides: { ...overrides }, custom: [...custom], used: [], taken: {}, unused: [] };
  const labelOf = (id: string) => DEFAULT_BINDINGS.find((b) => b.id === id)?.label ?? id;
  const chosen = [
    ...Object.entries(overrides).map(([id, chord]) => ({ keys: chord, label: labelOf(id) })),
    ...custom.map((row) => ({ keys: row.keys, label: customBindingLabel(row) })),
  ].flatMap(({ keys: chord, label }) => {
    const chords = chord === null ? null : parseSequence(chord);
    return chords ? [{ chords, label }] : [];
  });

  keys.forEach((key, index) => {
    const chords = parseSequence(key.keys)!;
    const refuse = (why: string) => out.unused.push(...key.notes.map((note) => ({ ...note, why })));
    const row: CustomBinding = { ...key, id: `${GHOSTTY_ROW}${index}` };
    const label = customBindingLabel(row);
    // A key for several actions is no other key for the one that was chosen.
    if (!key.also && key.action in overrides) {
      refuse(`You chose the key for ${label} in Tervin.`);
      return;
    }
    const mine = chosen.find((c) => overlap(c.chords, chords));
    if (mine) {
      refuse(`You gave ${formatChord(key.keys)} to ${mine.label} in Tervin.`);
      return;
    }
    const took: string[] = [];
    let already = false;
    for (const stock of DEFAULT_BINDINGS) {
      // An overlay, the composer and a waiting request read their own keys first and keep them.
      if (stock.id in overrides || (stock.when !== "global" && stock.when !== "terminal")) continue;
      const theirs = parseSequence(stock.keys);
      if (!theirs || !overlap(theirs, chords)) continue;
      if (!key.also && stock.id === key.action && theirs.length === chords.length) {
        already = true;
        continue;
      }
      out.overrides[stock.id] = null;
      out.taken[stock.id] = label;
      took.push(stock.label);
    }
    if (!already) out.custom.push(row);
    out.used.push({ key, label, took });
  });
  return out;
}

/** The keymap every key press and every drawn chord resolves against. */
export function keymapInForce(s: {
  keybindings: BindingOverrides;
  customKeybindings: CustomBinding[];
  ghostty: GhosttyState;
  appearance: Pick<Appearance, "tmuxKeys" | "commandField">;
}): Keymap {
  const keys = s.ghostty.read?.keys ?? [];
  // With no text field its key is nobody's, for a binding or a sequence of the person's own (#1032).
  const keybindings: BindingOverrides = s.appearance.commandField
    ? s.keybindings
    : { ...s.keybindings, "terminal.commandField": null };
  const { overrides, custom } =
    keys.length === 0
      ? { overrides: keybindings, custom: s.customKeybindings }
      : ghosttyLayer(keys, keybindings, s.customKeybindings);
  return keymapFor(overrides, s.appearance.tmuxKeys ? [...custom, ...TMUX_KEYS] : custom);
}

// ------------------------------------------------- what is drawn and what is kept

interface Drawn {
  appearance: Appearance;
  ghostty: GhosttyState;
}

/** The person's own record: what is stored. */
export function ownAppearance({ appearance, ghostty }: Drawn): Appearance {
  return { ...appearance, ...ghostty.beneath };
}

/** Ghostty's values over the person's own record, where the person has set nothing. */
export function drawnWith(
  own: Appearance,
  ghostty: GhosttyState,
  defaults: Appearance,
  dark: boolean,
): Drawn {
  const beneath: Partial<Appearance> = {};
  const over: Partial<Appearance> = {};
  for (const field of GHOSTTY_FIELDS) {
    const value =
      field === "themeId" ? ghostty.read?.themes[dark ? "dark" : "light"]?.id : ghostty.read?.values[field];
    if (value === undefined || (ghostty.kept?.includes(field) ?? own[field] !== defaults[field])) continue;
    Object.assign(beneath, { [field]: own[field] });
    Object.assign(over, { [field]: value });
  }
  return { appearance: { ...own, ...over }, ghostty: { ...ghostty, beneath, dark } };
}

/** The state for a record just read. */
export function ghosttyFromStored(ghostty: GhosttyState, stored: Record<string, unknown>): GhosttyState {
  return {
    ...ghostty,
    decided: typeof stored.ghosttyConfig === "boolean",
    kept: ghostty.kept && GHOSTTY_FIELDS.filter((field) => field in stored),
  };
}

/** Say that the stored record holds only what was set in Tervin, once it does. */
export const storeUsed = () => api.settingsSet(USED_KEY, USED).catch(() => {});

/** The state after the person set these fields in Tervin, or gave one up as undefined. `own` is their record before. */
export function keptInTervin(
  ghostty: GhosttyState,
  patch: Partial<Appearance>,
  own: Appearance,
  defaults: Appearance,
): GhosttyState {
  const kept =
    ghostty.kept ??
    (patch.ghosttyConfig ? GHOSTTY_FIELDS.filter((field) => own[field] !== defaults[field]) : null);
  return {
    ...ghostty,
    decided: ghostty.decided || patch.ghosttyConfig !== undefined,
    kept: kept && GHOSTTY_FIELDS.filter((f) => (f in patch ? patch[f] !== undefined : kept.includes(f))),
  };
}

/** What `store.ts` hands over, so that the reading of the config stays out of it. */
export interface GhosttyHost {
  get: () => Drawn & { pushNotice: (message: string) => void };
  set: (own: Appearance, ghostty: GhosttyState) => void;
  defaults: Appearance;
  /** The appearance record as it is stored now, or an empty one. */
  stored: () => Promise<Record<string, unknown>>;
  /** Change these fields of it, and take those out that still hold the value given. */
  change: (set: Record<string, unknown>, dropIf: Record<string, unknown>) => Promise<unknown>;
}

export const pick = (from: object, fields: readonly string[]): Record<string, unknown> =>
  Object.fromEntries(Object.entries(from).filter(([field]) => fields.includes(field)));

const messageOf = (e: unknown) =>
  typeof e === "object" && e !== null && "message" in e ? String(e.message) : String(e);

/** Read the config again, or let go of it when the switch is off. */
export async function refreshGhostty({ get, set, defaults }: GhosttyHost): Promise<void> {
  if (!ownAppearance(get()).ghosttyConfig) {
    // A terminal profile can name one of these palettes, so they go too.
    registerGhosttyPalettes([]);
    if (get().ghostty.read !== null) set(ownAppearance(get()), { ...get().ghostty, read: null });
    return;
  }
  try {
    const read = readGhosttyConfig(await api.ghosttyConfig(), defaults);
    // Switched off while the file was being read.
    if (!ownAppearance(get()).ghosttyConfig) return;
    registerGhosttyPalettes(Object.values(read.themes));
    set(ownAppearance(get()), { ...get().ghostty, read });
  } catch (e) {
    get().pushNotice(`Your Ghostty config could not be read: ${messageOf(e)}`);
  }
}

/**
 * At launch: use the config where the switch is on, and answer for somebody who never said.
 *
 * On for a first launch of Tervin, which has no look to change, and it says so. For anyone who
 * used Tervin before it stays off and they are told once that it is there.
 */
export async function loadGhostty(host: GhosttyHost): Promise<void> {
  const { get, set, stored, change, defaults } = host;
  /** Answer the switch, and when it goes on hold what the person's own file says as set in Tervin. */
  const answer = async (on: boolean) => {
    const record = await stored();
    const own = ownAppearance(get());
    // Answered the other way while the record was being read.
    if (get().ghostty.decided && own.ghosttyConfig !== on) return;
    // Only where nobody has, so an answer another window has given since is not undone.
    const answered = get().ghostty.decided ? {} : { ghosttyConfig: on };
    const present = GHOSTTY_FIELDS.filter((field) => field in record);
    const kept = !on
      ? get().ghostty.kept
      : // Tervin wrote a record with every field in it, defaults too. One with fewer, a person did.
        present.length < GHOSTTY_FIELDS.length
        ? present
        : present.filter((field) => own[field] !== defaults[field]);
    set({ ...own, ghosttyConfig: on }, { ...get().ghostty, decided: true, kept });
    await change(answered, kept ? pick(record, present.filter((field) => !kept.includes(field))) : {});
    if (on) await storeUsed();
  };
  try {
    const used = get().ghostty.kept === null ? await api.settingsGet(USED_KEY) : null;
    if (used) {
      const record = await stored();
      const older = used !== USED;
      const unset = pick(record, older ? LATER_FIELDS.filter((field) => record[field] === defaults[field]) : []);
      for (const field in unset) delete record[field];
      set(ownAppearance(get()), ghosttyFromStored({ ...get().ghostty, kept: [] }, record));
      if (older) {
        await change({}, unset);
        await storeUsed();
      }
    }
    if (!get().ghostty.decided) {
      const { files } = await api.ghosttyConfig();
      // Nothing to say, and asked again at the next launch.
      if (files.length === 0) return;
      const first = (await api.settingsGet(FIRST_RUN_KEY)) === "true";
      // Answered in Settings while the files were being read.
      if (!get().ghostty.decided) {
        await answer(first);
        get().pushNotice(
          first
            ? "Tervin is using your Ghostty config. Settings, Appearance says what it took from it and turns it off."
            : "Tervin can use your Ghostty config: its font, theme, cursor, scrollback and keys. Turn it on in Settings, Appearance.",
        );
      }
    } else if (get().ghostty.kept === null && ownAppearance(get()).ghosttyConfig) {
      // Switched on in `settings.toml`.
      await answer(true);
    }
  } catch {
    // Not decided, so the next launch asks again; a switch that is on is still read below.
  }
  await refreshGhostty(host);
}
