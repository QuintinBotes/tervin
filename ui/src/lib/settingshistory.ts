/**
 * What the settings history holds (#926): the last changes to the ordinary settings, each
 * with what it was, what it became and when.
 *
 * ## Which settings
 *
 * The three rows `settings.toml` also holds: the appearance record, the disclosure level
 * and the keybinding overrides. That file reads nothing that loosens what Tervin guards
 * (`crates/tervin-app/src/settings_file.rs`), and the fields it keeps out are kept out here
 * for the same reasons: putting one back would skip the question its own control asks.
 * `settingsfile.test.ts` holds the two lists together. Every other setting (rules, grants,
 * external control, connectors, tokens) is written somewhere this module never reads, so
 * nothing of theirs can reach the history.
 */

import { DISCLOSURE_LEVELS, type DisclosureLevel } from "./disclosure";
import { isGhosttyField, type GhosttyState } from "./ghostty";
import type { BindingOverrides } from "./keymap";
import type { Appearance, ReadoutSwitches } from "./store";
import type { StringKey } from "./strings";

/** `null` is a chord taken away; `undefined` is no override, so the default chord. */
export type SettingValue = string | number | boolean | null | undefined;

export interface SettingChange {
  /** `appearance.<field>`, `readouts.<switch>`, `disclosure` or `keybindings.<action>`. */
  setting: string;
  before: SettingValue;
  after: SettingValue;
  /** Milliseconds since the epoch. */
  at: number;
  /** The same number on every change one press made, where a press can make several. */
  press?: number;
}

let press: number | undefined;
let lastPress = 0;

/** Do what one press asks for, so that its changes are recorded, kept and put back together. */
export function inOnePress(work: () => void): void {
  press = lastPress = Math.max(Date.now(), lastPress + 1);
  try {
    work();
  } finally {
    press = undefined;
  }
}

/** The press under way, for the recorder. */
export const pressUnderWay = (): number | undefined => press;

/**
 * Fifty, because a setting is changed a few at a time, so fifty reaches back weeks, and
 * because the whole list is one row, stored again on every change: about 5 KB at fifty.
 */
export const SETTINGS_HISTORY_CAP = 50;

/**
 * Two seconds, because a slider or a held zoom chord writes every step it passes, and one
 * drag of the font size would otherwise be a dozen changes that pushed out a dozen others.
 * The terminal font's field writes every letter typed, for the same result.
 */
export const ONE_ADJUSTMENT_MS = 2_000;

/**
 * Appearance fields with no history. The first four are `settings.toml`'s own refusals. The
 * explorer is opened and closed by a chord all day, and would push out every real change. The
 * patterns are a list, and a pattern can hold the value it is there to cover.
 */
type NotKept = "clipboardWrites" | "pasteHistory" | "restoreSession" | "dictation" | "explorerVisible" | "hideSecretPatterns";

/** Every other field and its name. A field added to the record does not compile until it is placed. */
export const APPEARANCE_NAMES: Record<Exclude<keyof Appearance, NotKept | "readouts">, StringKey> = {
  ghosttyConfig: "settings.ghostty",
  theme: "settings.theme",
  language: "settings.language",
  terminalColours: "settings.terminalColours",
  themeId: "settings.label.terminalPalette",
  fontFamily: "settings.label.terminalFont",
  fontSize: "settings.field.terminalFontSize",
  lineHeight: "settings.field.terminalLineHeight",
  fontWeight: "settings.field.fontWeight",
  fontWeightBold: "settings.field.fontWeightBold",
  letterSpacing: "settings.field.letterSpacing",
  minimumContrast: "settings.field.minimumContrast",
  terminalImage: "settings.label.terminalImage",
  terminalImageStrength: "settings.field.terminalImageStrength",
  terminalPaddingX: "settings.field.terminalPaddingX",
  terminalPaddingY: "settings.field.terminalPaddingY",
  fullScreenPadding: "settings.label.fullScreenPadding",
  compactCommands: "settings.label.compactCommands",
  interfaceZoom: "settings.field.interfaceZoom",
  ligatures: "settings.label.ligaturesInTheInterface",
  gridLigatures: "settings.changes.name.gridLigatures",
  inlineSuggestions: "settings.changes.name.inlineSuggestions",
  commandColours: "settings.changes.name.commandColours",
  hideSecrets: "settings.changes.name.hideSecrets",
  dictationLanguage: "dictation.settings.language",
  shellSuggestions: "settings.changes.name.shellSuggestions",
  completions: "settings.changes.name.completions",
  suggestionAcceptKey: "settings.changes.name.suggestionAcceptKey",
  graphemes: "settings.changes.name.graphemes",
  cursorStyle: "settings.field.cursorStyle",
  cursorBlink: "settings.label.blinkingCursor",
  copyOnSelect: "settings.label.copyOnSelect",
  focusFollowsMouse: "settings.label.focusFollowsMouse",
  tmuxKeys: "settings.label.tmuxKeys",
  pasteOnClick: "settings.label.pasteOnClick",
  visualBell: "settings.label.visualBell",
  audibleBell: "settings.label.audibleBell",
  blocksEnabled: "settings.changes.name.blocksEnabled",
  scrollback: "settings.field.scrollbackLinesPerPane",
  scrollOnInput: "settings.label.jumpToTheBottom",
  guessTyping: "settings.guessTyping",
  commandField: "settings.commandField",
  wordSeparators: "settings.changes.name.wordSeparators",
  screenReaderMode: "settings.label.announcing",
  optionAsMeta: "settings.changes.name.optionAsMeta",
  composerMode: "settings.label.promptEditing",
  editorVim: "settings.label.editorVim",
  fileAutosave: "settings.label.fileAutosave",
  formatOnSave: "settings.label.formatOnSave",
  tabBarPosition: "settings.changes.name.tabBarPosition",
  tabStripHidden: "settings.label.tabStripHidden",
  tabCloseSide: "settings.label.tabCloseSide",
  tabCycle: "settings.label.tabCycle",
  sideTabFolder: "settings.changes.name.sideTabFolder",
  sideTabBranch: "settings.changes.name.sideTabBranch",
  sideTabChanges: "settings.changes.name.sideTabChanges",
  sideTabAgent: "settings.changes.name.sideTabAgent",
  explorerSide: "settings.changes.name.explorerSide",
  explorerShowHidden: "settings.changes.name.explorerShowHidden",
  explorerShowIgnored: "settings.changes.name.explorerShowIgnored",
  newButtonAction: "settings.changes.name.newButtonAction",
  newTabOpens: "settings.label.newTabOpens",
  newWindowFolder: "settings.label.newWindowFolder",
  newTabFolder: "settings.label.newTabFolder",
  newPaneFolder: "settings.label.newPaneFolder",
  keyHints: "settings.label.keyboardHintBar",
  inactivePaneDim: "settings.field.dimInactivePanes",
  keepTerminals: "settings.keepTerminals",
  attachPrefix: "settings.label.attachPrefix",
  pauseAgentsAfter: "settings.pauseAgents",
};

export const READOUT_NAMES: Record<keyof ReadoutSwitches, StringKey> = {
  tokens: "settings.readout.tokens",
  cost: "settings.readout.cost",
  load: "settings.readout.load",
  versions: "settings.readout.versions",
  python: "settings.readout.python",
  node: "settings.readout.node",
  kube: "settings.readout.kube",
};

/** The chords that answer an agent or change what it may do, and the one that opens the microphone: `settings.toml` refuses them too. */
const GUARDED_CHORDS = ["agent.approve", "agent.mode", "dictation.toggle"];

export interface OrdinarySettings {
  appearance: Appearance;
  /** What Ghostty's values are drawn over: those are not the person's changes (`lib/ghostty`). */
  ghostty?: Pick<GhosttyState, "beneath" | "kept">;
  disclosure: DisclosureLevel;
  keybindings: BindingOverrides;
}

/**
 * Every setting the history covers, flat, as it stands. One that a Ghostty config can give and
 * nobody set in Tervin has no value, unless `unset` is false, and then it has the default.
 */
export function ordinarySettings(s: OrdinarySettings, unset = true): Map<string, SettingValue> {
  const out = new Map<string, SettingValue>([["disclosure", s.disclosure]]);
  const appearance = { ...s.appearance, ...s.ghostty?.beneath };
  for (const field of Object.keys(APPEARANCE_NAMES) as (keyof typeof APPEARANCE_NAMES)[]) {
    const none = unset && s.ghostty?.kept && isGhosttyField(field) && !s.ghostty.kept.includes(field);
    out.set(`appearance.${field}`, none ? undefined : appearance[field]);
  }
  for (const key of Object.keys(READOUT_NAMES) as (keyof ReadoutSwitches)[]) {
    out.set(`readouts.${key}`, s.appearance.readouts[key]);
  }
  for (const [id, keys] of Object.entries(s.keybindings)) {
    if (!GUARDED_CHORDS.includes(id)) out.set(`keybindings.${id}`, keys);
  }
  return out;
}

/**
 * The newest fifty, and the rest of a press the fiftieth is part of: one that switches to a named
 * set can change more than fifty, and a former value that fell off could not be put back.
 */
function capped(rows: SettingChange[]): SettingChange[] {
  const last = rows[SETTINGS_HISTORY_CAP - 1]?.press;
  return rows.filter((row, at) => at < SETTINGS_HISTORY_CAP || (last !== undefined && row.press === last));
}

/** The history with what moved between two states added, newest first; the same array when nothing did. */
export function withChanges(
  history: SettingChange[],
  from: OrdinarySettings,
  to: OrdinarySettings,
  at: number,
  press?: number,
): SettingChange[] {
  // The switch going on for the first time takes no setting away, so it is not told as that.
  const unset = Boolean(from.ghostty?.kept && to.ghostty?.kept);
  const before = ordinarySettings(from, unset);
  const after = ordinarySettings(to, unset);
  let next = history;
  for (const setting of new Set([...before.keys(), ...after.keys()])) {
    const change = { setting, before: before.get(setting), after: after.get(setting), at, ...(press && { press }) };
    if (change.before === change.after) continue;
    const last = next[0];
    // One adjustment still under way. Not when it arrives back where it began: a change put
    // back straight away is a change of its own, and joined to the first it would be neither.
    // Nor a press of its own, whose former value would be the one before the adjustment.
    const joins =
      press === undefined &&
      last?.press === undefined &&
      last?.setting === setting &&
      (typeof change.after === "number" || setting === "appearance.fontFamily") &&
      last.after === change.before &&
      last.before !== change.after &&
      at - last.at < ONE_ADJUSTMENT_MS;
    next = joins
      ? [{ ...change, before: last.before }, ...next.slice(1)]
      : capped([change, ...next]);
  }
  return next;
}

/**
 * The stored rows this build can read. One that names a setting not covered, or a value of
 * another type than the setting's own, is left out: it would be put back into the store.
 */
export function historyFromStored(stored: unknown, now: OrdinarySettings): SettingChange[] {
  if (!Array.isArray(stored)) return [];
  const fits = fitsNow(now);
  return capped(
    stored.flatMap((row: unknown): SettingChange[] => {
      if (typeof row !== "object" || row === null) return [];
      const { setting, before, after, at, press } = row as Record<string, unknown>;
      if (typeof setting !== "string" || typeof at !== "number") return [];
      return fits(setting, before) && fits(setting, after)
        ? [{ setting, before, after, at, ...(typeof press === "number" && { press }) }]
        : [];
    }),
  );
}

/** Whether a stored value is one this build has a setting for, of that setting's own type. */
export function fitsNow(now: OrdinarySettings): (setting: string, value: unknown) => value is SettingValue {
  const known = ordinarySettings(now, false);
  return (setting, value): value is SettingValue => {
    if (setting === "disclosure") return (DISCLOSURE_LEVELS as readonly unknown[]).includes(value);
    if (setting.startsWith("keybindings.")) {
      return (
        !GUARDED_CHORDS.includes(setting.slice("keybindings.".length)) &&
        (value === undefined || value === null || typeof value === "string")
      );
    }
    if (value === undefined) return isGhosttyField(setting.replace(/^appearance\./, ""));
    return known.has(setting) && typeof value === typeof known.get(setting);
  };
}
