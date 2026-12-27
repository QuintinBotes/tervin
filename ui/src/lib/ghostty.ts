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
  PERFORMABLE_ACTIONS,
  customBindingLabel,
  formatChord,
  keymapFor,
  parseSequence,
  reservedByTerminal,
  sameChord,
  type BindingOverrides,
  type Chord,
  type CustomBinding,
  type KeyContext,
  type Keymap,
} from "./keymap";
import type { Appearance } from "./store";

/** The settings a Ghostty config can give a value to. */
export const GHOSTTY_FIELDS = [
  "themeId",
  "fontFamily",
  "fontSize",
  "cursorStyle",
  "cursorBlink",
  "scrollback",
] as const;
export type GhosttyField = (typeof GHOSTTY_FIELDS)[number];

/** Whether this launch is the first on this machine. The host writes it (`FIRST_RUN_KEY`). */
const FIRST_RUN_KEY = "firstRun";
/** The fields set in Tervin while the switch was on, as a JSON list. */
const KEPT_KEY = "ghosttyKept";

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
  note: GhosttyNote;
}

/** A config, read. */
export interface GhosttyRead {
  files: api.GhosttyConfig["files"];
  /** `themeId` is `themes`' instead, because it can differ between light and dark. */
  values: Partial<Omit<Pick<Appearance, GhosttyField>, "themeId">>;
  /** The palette for a light terminal and for a dark one. */
  themes: { light?: TerminalPalette; dark?: TerminalPalette };
  /** Where each value came from; `why` says what was changed on the way, or is empty. */
  sources: Partial<Record<GhosttyField, GhosttyNote>>;
  keys: GhosttyKey[];
  unused: GhosttyNote[];
}

export interface GhosttyState {
  /** Null while the switch is off, and until the config has been read. */
  read: GhosttyRead | null;
  /** Fields set in Tervin while the switch was on, so a value put back to the default counts. */
  kept: GhosttyField[];
  /** What the person's own record holds for the fields Ghostty's value is drawn over. */
  beneath: Partial<Appearance>;
  /** Whether the terminal is dark, which is which of the config's two themes is drawn. */
  dark: boolean;
}

export const GHOSTTY_OFF: GhosttyState = { read: null, kept: [], beneath: {}, dark: true };

// ---------------------------------------------------------------- the values

/** `settings.toml`'s bounds, which are the controls' (`APPEARANCE` in `settings_file.rs`). */
const FONT_SIZE = [9, 32] as const;
const SCROLLBACK = [1_000, 100_000] as const;

/** Characters that could close the stylesheet the DOM renderer writes a family into. */
const NOT_A_FONT = /[;{}<>\\"\n\r]/;

const BOOLEANS: Record<string, boolean> = {
  true: true, t: true, T: true, "1": true,
  false: false, f: false, F: false, "0": false,
};

const REPLACED = "A later line replaces it.";
const CLEARED = "A later line clears it.";

/** Why an option Tervin knows the name of is not used, where there is more to say than that. */
const UNUSED_OPTIONS: Record<string, string> = {
  background: "The terminal's background is Tervin's own theme's.",
  foreground: "The terminal's text colour is Tervin's own theme's.",
  "cursor-color": "The cursor's colour is Tervin's own theme's.",
  "scrollback-limit": "It counts bytes and Tervin counts lines. scrollback-limit-lines is used.",
  "scrollback-limit-bytes": "It counts bytes and Tervin counts lines. scrollback-limit-lines is used.",
  "window-padding-x": "Tervin has no setting for padding.",
  "window-padding-y": "Tervin has no setting for padding.",
  "window-padding-balance": "Tervin has no setting for padding.",
  "window-padding-color": "Tervin has no setting for padding.",
};

/** A number moved to the nearest one Tervin allows, and what is said when it moved. */
function within(value: number, [least, most]: readonly [number, number]): [number, string] {
  if (value < least) return [least, `Used as ${least.toLocaleString()}, the least Tervin allows.`];
  if (value > most) return [most, `Used as ${most.toLocaleString()}, the most Tervin allows.`];
  return [value, ""];
}

/** One option's value here with what was changed, or the reason it has none. */
function valueOf(key: string, value: string): { value: string | number | boolean; note: string } | { why: string } {
  switch (key) {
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
    case "cursor-style":
      return ["block", "bar", "underline"].includes(value)
        ? { value, note: "" }
        : { why: "Tervin draws a block, a bar or an underline." };
    default:
      return value in BOOLEANS ? { value: BOOLEANS[value]!, note: "" } : { why: "It is not true or false." };
  }
}

const FIELD_OF: Record<string, Exclude<GhosttyField, "themeId" | "fontFamily">> = {
  "font-size": "fontSize",
  "cursor-style": "cursorStyle",
  "cursor-style-blink": "cursorBlink",
  "scrollback-limit-lines": "scrollback",
};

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
  const colours: Record<string, string> = {};
  const keys = new Map<string, GhosttyKey>();

  for (const row of config.lines) {
    const { key, value, action } = row;
    const field = FIELD_OF[key ?? ""];
    const note: GhosttyNote = {
      at: `${config.files[row.file]?.path ?? "?"}, line ${row.line}`,
      line:
        key === null
          ? "This line"
          : value === null
            ? key
            : `${key} = ${value}${action === null ? "" : `=${action}`}`,
      why: "",
    };
    if (row.problem !== null) {
      refuse(note, `Not used: ${row.problem}.`);
    } else if (key === null || key === "config-file") {
      continue;
    } else if (key === "keybind") {
      readKey(value ?? "", action, note, keys, refuse);
    } else if (value === null || !(field || ["font-family", "palette", "theme"].includes(key))) {
      // A colour's line still decides what the palette says it was drawn for.
      if (value) colours[key] = value;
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
      else if (key === "palette") for (const slot of Object.keys(colours)) delete colours[slot];
      else if (field) delete read.values[field];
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
        continue;
      }
      drop(key, REPLACED);
      inForce.set(key, [{ ...note, why: mine.note }]);
      Object.assign(read.values, { [field]: mine.value });
    }
  }

  for (const [key, field] of Object.entries(FIELD_OF)) {
    const note = inForce.get(key)?.[0];
    if (note) read.sources[field] = note;
  }
  if (fonts.length > 0) {
    // Tervin's own list behind it, so a font that is not installed is not a proportional one.
    read.values.fontFamily = [...fonts.map((f) => `"${f}"`), defaults.fontFamily].join(", ");
    read.sources.fontFamily = inForce.get("font-family")![0];
  }
  readThemes(config, colours, inForce, read, refuse);
  read.keys = [...keys.values()];
  return read;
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
  const slot = Object.keys(colours).find((c) => c.startsWith("palette "));
  const broken = config.themes.filter((theme) => theme.problem !== null);
  if (line && broken.length > 0) {
    refuse(line, broken.map((theme) => `${theme.name}: ${theme.problem}.`).join(" "));
  }
  for (const mode of ["light", "dark"] as const) {
    const theme = config.themes.find((candidate) => candidate[mode] && candidate.problem === null);
    if (!theme && !slot) continue;
    const all: Record<string, string> = { ...GHOSTTY_COLOURS };
    for (const [key, value] of theme?.colours ?? []) {
      const [index, colour] = value.split("=");
      if (key !== "palette") all[key] = value;
      else if (Number(index) <= 15) all[`palette ${index}`] = colour!;
    }
    Object.assign(all, colours);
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
    read.sources.themeId = (theme && line) || inForce.get(slot ?? "")?.[0] || line;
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
  select_all: "terminal.selectAll",
  reset_font_size: "terminal.zoomReset",
  "jump_to_prompt:-1": "block.prev",
  "jump_to_prompt:1": "block.next",
};

/** Actions that put something into the terminal. Never taken over, whatever they would send. */
const TYPES = new Set([
  "text", "csi", "esc", "cursor_key", "paste_from_clipboard", "paste_from_selection",
  "write_scrollback_file", "write_screen_file", "write_selection_file",
]);

/** The Tervin action a Ghostty one is, or why there is none. */
function actionFor(action: string): { action: string; arg?: string; note?: string } | { why: string } {
  const [name = "", parameter = ""] = action.split(":");
  if (TYPES.has(name)) return { why: "It would send something to the terminal, and Tervin takes no such key from a file." };
  const same = ACTIONS[action];
  if (same) return { action: same };
  if (name === "goto_tab" && /^[1-9]\d{0,3}$/.test(parameter)) return { action: "tab.goto", arg: parameter };
  if (name === "increase_font_size" || name === "decrease_font_size") {
    return {
      action: name === "increase_font_size" ? "terminal.zoomIn" : "terminal.zoomOut",
      ...(Number(parameter) === 1 ? {} : { note: "Tervin's step is 1." }),
    };
  }
  const divider = /^resize_split:(left|right|up|down),\d+$/.exec(action);
  if (divider) return { action: `pane.resize.${divider[1]}`, note: "Tervin's step is its own." };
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

/** Read one `keybind` line into `keys`, which holds what is in force so far by its chord. */
function readKey(
  trigger: string,
  action: string | null,
  note: GhosttyNote,
  keys: Map<string, GhosttyKey>,
  refuse: (note: GhosttyNote, why: string) => void,
): void {
  if (action === null) {
    for (const earlier of keys.values()) refuse(earlier.note, CLEARED);
    keys.clear();
    if (trigger === "clear") {
      refuse(note, "It clears the lines above it, which is done. Tervin's own keys stay; Settings, Keyboard changes them.");
    }
    return;
  }
  if (trigger === "chain") return refuse(note, "Tervin runs one action for a key.");
  if (/^[^+>/]+\//.test(trigger)) return refuse(note, "Tervin has no key tables.");
  let rest = trigger;
  let performable = false;
  for (;;) {
    const flag = /^(all|global|unconsumed|performable):/.exec(rest)?.[1];
    if (!flag) break;
    if (flag === "global") return refuse(note, "A key held system-wide is set in Settings, Keyboard.");
    if (flag === "all") return refuse(note, "Tervin sends a key's action to one pane.");
    if (flag === "unconsumed") return refuse(note, "Tervin does not both act on a key and pass it on.");
    performable = true;
    rest = rest.slice(flag.length + 1);
  }
  const parts = rest.split(">");
  if (parts.length > 2) return refuse(note, "Tervin reads a sequence of two keys and no more.");
  const chords = parts.map(chordOf);
  if (chords.includes(null)) return refuse(note, "Tervin cannot name that key.");
  const written = chords.join(" ");
  const parsed = parseSequence(written);
  if (!parsed) return refuse(note, "Tervin cannot name that key.");

  // Ghostty lets the last line for a key stand, also when Tervin has nothing for its action.
  const earlier = keys.get(written);
  if (earlier) refuse(earlier.note, REPLACED);
  keys.delete(written);
  if (action === "unbind") {
    if (!earlier) refuse(note, "Tervin's own keys stay; Settings, Keyboard changes them.");
    return;
  }
  if (action === "ignore") return refuse(note, "Tervin has no action that does nothing.");

  const mine = actionFor(action);
  if ("why" in mine) return refuse(note, mine.why);
  if (performable && !PERFORMABLE_ACTIONS.has(mine.action)) {
    return refuse(note, "It asks for the key back when nothing happens, which Tervin does only for closing, moving and going to a tab or pane by number.");
  }
  const when = DEFAULT_BINDINGS.find((b) => b.id === mine.action)?.when ?? "global";
  const reserved = reservedByTerminal(parsed[0]!, when);
  if (reserved && "refused" in reserved) return refuse(note, reserved.refused);
  keys.set(written, {
    keys: written,
    action: mine.action,
    ...(mine.arg ? { arg: mine.arg } : {}),
    when,
    performable,
    note: { ...note, why: mine.note ?? "" },
  });
}

/** Whether pressing one of two bindings could be the start, or the whole, of the other. */
function overlap(a: Chord[], b: Chord[]): boolean {
  return sameChord(a[0]!, b[0]!) && (a.length === 1 || b.length === 1 || sameChord(a[1]!, b[1]!));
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
    const row: CustomBinding = { ...key, id: `ghostty:${index}` };
    const label = customBindingLabel(row);
    if (key.action in overrides) {
      out.unused.push({ ...key.note, why: `You chose the key for ${label} in Tervin.` });
      return;
    }
    const mine = chosen.find((c) => overlap(c.chords, chords));
    if (mine) {
      out.unused.push({ ...key.note, why: `You gave ${formatChord(key.keys)} to ${mine.label} in Tervin.` });
      return;
    }
    const took: string[] = [];
    let already = false;
    for (const stock of DEFAULT_BINDINGS) {
      // An overlay, the composer and a waiting request read their own keys first and keep them.
      if (stock.id in overrides || (stock.when !== "global" && stock.when !== "terminal")) continue;
      const theirs = parseSequence(stock.keys);
      if (!theirs || !overlap(theirs, chords)) continue;
      if (stock.id === key.action && theirs.length === chords.length) {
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
}): Keymap {
  const keys = s.ghostty.read?.keys ?? [];
  if (keys.length === 0) return keymapFor(s.keybindings, s.customKeybindings);
  const { overrides, custom } = ghosttyLayer(keys, s.keybindings, s.customKeybindings);
  return keymapFor(overrides, custom);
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
    if (value === undefined || ghostty.kept.includes(field) || own[field] !== defaults[field]) continue;
    Object.assign(beneath, { [field]: own[field] });
    Object.assign(over, { [field]: value });
  }
  return { appearance: { ...own, ...over }, ghostty: { ...ghostty, beneath, dark } };
}

function storeKept(kept: GhosttyField[]): void {
  // Best-effort like every other setting's write.
  void api.settingsSet(KEPT_KEY, JSON.stringify(kept)).catch(() => {});
}

/** The state after the person set these fields in Tervin, while Ghostty's values were in force. */
export function keptInTervin(ghostty: GhosttyState, patch: Partial<Appearance>): GhosttyState {
  const more = GHOSTTY_FIELDS.filter((f) => f in patch && !ghostty.kept.includes(f));
  if (ghostty.read === null || more.length === 0) return ghostty;
  const kept = [...ghostty.kept, ...more];
  storeKept(kept);
  return { ...ghostty, kept };
}

/** The state after the person gave one field back to Ghostty. */
export function releasedToGhostty(ghostty: GhosttyState, field: GhosttyField): GhosttyState {
  const kept = ghostty.kept.filter((f) => f !== field);
  storeKept(kept);
  return { ...ghostty, kept };
}

/** What `store.ts` hands over, so that the reading of the config stays out of it. */
export interface GhosttyHost {
  get: () => Drawn & { pushNotice: (message: string) => void };
  set: (own: Appearance, ghostty: GhosttyState) => void;
  defaults: Appearance;
  /** Store one record under the appearance's own key. */
  store: (record: object) => Promise<unknown>;
}

const messageOf = (e: unknown) =>
  typeof e === "object" && e !== null && "message" in e ? String(e.message) : String(e);

/** Read the config again, or let go of it when the switch is off. */
export async function refreshGhostty({ get, set, defaults }: GhosttyHost): Promise<void> {
  if (!ownAppearance(get()).ghosttyConfig) {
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
 * used Tervin before it stays off and they are told once that it is there. `stored` is the
 * appearance record as it was stored, or an empty one.
 */
export async function loadGhostty(host: GhosttyHost, stored: Record<string, unknown>): Promise<void> {
  const { get, set, store } = host;
  try {
    const kept: unknown = JSON.parse((await api.settingsGet(KEPT_KEY)) ?? "[]");
    if (Array.isArray(kept)) {
      set(ownAppearance(get()), {
        ...get().ghostty,
        kept: GHOSTTY_FIELDS.filter((f) => kept.includes(f)),
      });
    }
    if (typeof stored.ghosttyConfig !== "boolean") {
      const { files } = await api.ghosttyConfig();
      // Nothing to say, and asked again at the next launch.
      if (files.length === 0) return;
      const first = (await api.settingsGet(FIRST_RUN_KEY)) === "true";
      let { ghostty } = get();
      if (first) {
        // A first launch holds a record only when a `settings.toml` came with the person's
        // dotfiles, and then every field in it is one they wrote.
        ghostty = { ...ghostty, kept: GHOSTTY_FIELDS.filter((f) => f in stored) };
        storeKept(ghostty.kept);
      }
      set({ ...ownAppearance(get()), ghosttyConfig: first }, ghostty);
      get().pushNotice(
        first
          ? "Tervin is using your Ghostty config. Settings, Appearance says what it took from it and turns it off."
          : "Tervin can use your Ghostty config: its font, theme, cursor, scrollback and keys. Turn it on in Settings, Appearance.",
      );
      // The stored fields and this one, so a default nobody chose is not stored as a choice.
      await store({ ...stored, ghosttyConfig: first });
    }
  } catch {
    // Not decided, so the next launch asks again; a switch that is on is still read below.
  }
  await refreshGhostty(host);
}
