/**
 * Named sets of settings (#1015): copies of the ordinary settings to switch between.
 *
 * **What a set holds is what the settings history covers**, so nothing `settings.toml` keeps out can
 * be in one, and a switch is changes the history can put back. Without four of them: how much
 * Tervin explains is not a look, `ghosttyConfig` would read another file, and `keepTerminals` and
 * `pauseAgentsAfter` decide what goes on running. A key the person made themselves is not in one either.
 *
 * In a `kv` row of their own and not in `settings.toml`: that file is what is in force, merged field
 * by field, and this is a list of whole copies. A row read back is held to the same names and types
 * as the history's, so an edited one cannot put anything else into the store.
 */

import { useSyncExternalStore } from "react";
import * as api from "./api";
import { paletteExists } from "../design/themes";
import type { DisclosureLevel } from "./disclosure";
import { DEFAULT_BINDINGS, Keymap, mergeBindings } from "./keymap";
import { listChange } from "./settingsrows";
import { fitsNow, inOnePress, ordinarySettings, type SettingValue } from "./settingshistory";
import { describeError, useWorkspace, type Appearance } from "./store";
import { t } from "./strings";

const SETTINGS_SETS_KEY = "settingsSets";
/** Each is about 3 KB in one row that is stored again on a change, and a row in the palette. */
export const MAX_SETS = 32;
/** A palette row holds about this much. */
const MAX_NAME = 60;

const NOT_IN_A_SET = [
  "disclosure",
  "appearance.ghosttyConfig",
  "appearance.keepTerminals",
  "appearance.pauseAgentsAfter",
];

export interface SettingsSet {
  name: string;
  /** By the history's names: `appearance.fontSize`, `readouts.cost`, `keybindings.tab.new`. */
  settings: Record<string, SettingValue>;
}

/** What is drawn now, Ghostty's values included: a set is the look a person saved. */
function present(): Map<string, SettingValue> {
  const { appearance, disclosure, keybindings } = useWorkspace.getState();
  const now = ordinarySettings({ appearance, disclosure, keybindings });
  for (const setting of NOT_IN_A_SET) now.delete(setting);
  // That palette is the config file's as it stands, and there is no copy of it to come back to.
  if (String(now.get("appearance.themeId")).startsWith("ghostty:")) now.delete("appearance.themeId");
  return now;
}

/** What differs from the set. A key it does not have is the default. */
function differences(set: SettingsSet): [string, SettingValue][] {
  const now = present();
  const wanted = Object.entries(set.settings);
  for (const setting of now.keys()) {
    if (setting.startsWith("keybindings.") && !(setting in set.settings)) wanted.push([setting, undefined]);
  }
  return wanted.filter(([setting, value]) => now.get(setting) !== value);
}

export const isInForce = (set: SettingsSet): boolean => differences(set).length === 0;

/**
 * Give settings these values in one press, through the setters the controls use. Answers what was
 * not done: a palette that is gone, and a key something else has by now.
 */
export function applySettings(changes: [string, SettingValue][]): string[] {
  const s = useWorkspace.getState();
  const refused: string[] = [];
  const look: Record<string, SettingValue> = {};
  const readouts: Record<string, SettingValue> = {};
  const keys: Record<string, string | null | undefined> = {};
  for (const [setting, value] of changes) {
    const at = setting.indexOf(".");
    const field = setting.slice(at + 1);
    if (setting === "disclosure") continue;
    if (setting.startsWith("keybindings.")) keys[field] = value as string | null | undefined;
    else if (field === "themeId" && typeof value === "string" && !paletteExists(value)) {
      refused.push(t("settings.sets.palette"));
    } else (setting.startsWith("readouts.") ? readouts : look)[field] = value;
  }
  // Compared as they will all stand, so two actions can exchange their keys.
  const next = { ...s.keybindings, ...keys };
  const overrides = Object.fromEntries(
    Object.entries(next).filter((row): row is [string, string | null] => row[1] !== undefined),
  );
  for (const { ids } of new Keymap(mergeBindings(overrides, s.customKeybindings).bindings).conflicts()) {
    // With one that is not part of this, which the person has given that key since.
    if (ids.every((id) => id in keys)) continue;
    for (const id of ids) {
      if (!(id in keys)) continue;
      delete keys[id];
      refused.push(t("settings.sets.key", { name: DEFAULT_BINDINGS.find((b) => b.id === id)?.label ?? id }));
    }
  }
  if (Object.keys(readouts).length > 0) look.readouts = { ...s.appearance.readouts, ...readouts } as never;
  inOnePress(() => {
    if (Object.keys(look).length > 0) s.setAppearance(look as Partial<Appearance>);
    if (Object.keys(keys).length > 0) s.setKeybindings(keys);
    for (const [setting, value] of changes) {
      if (setting === "disclosure") s.setDisclosure(value as DisclosureLevel);
    }
  });
  return [...new Set(refused)];
}

/** Said only where it is so: a history that could not be read records nothing. */
export const canPutBack = (): string =>
  useWorkspace.getState().settingsHistory === null ? "" : t("settings.sets.history");

/** Switch to a set and say what that did. */
export function switchToSet(set: SettingsSet): string {
  const wanted = differences(set);
  if (wanted.length === 0) return t("settings.sets.same", { name: set.name });
  const refused = applySettings(wanted);
  const n = wanted.length - differences(set).length;
  if (n === 0) return refused.join(" ");
  return [t("settings.sets.used", { name: set.name, n }), canPutBack(), ...refused].filter(Boolean).join(" ");
}

// ------------------------------------------------------------------ the row

/** Null until the row has been read, and when it could not be. */
let sets: SettingsSet[] | null = null;
const listeners = new Set<() => void>();

function publish(next: SettingsSet[]): void {
  sets = next;
  for (const listener of listeners) listener();
}

async function read(): Promise<SettingsSet[]> {
  const stored = await api.settingsGet(SETTINGS_SETS_KEY);
  let rows: unknown;
  try {
    rows = JSON.parse(stored ?? "[]");
  } catch {
    // Not a list of sets, so there is nothing in it to keep.
    return [];
  }
  const { appearance, disclosure, keybindings } = useWorkspace.getState();
  const fits = fitsNow({ appearance, disclosure, keybindings });
  const names = new Set<string>();
  return (Array.isArray(rows) ? rows : []).flatMap((row: unknown): SettingsSet[] => {
    const { name, settings } = (row ?? {}) as Record<string, unknown>;
    if (typeof name !== "string" || typeof settings !== "object" || settings === null || names.has(name)) return [];
    names.add(name);
    const kept = Object.entries(settings).filter(
      ([setting, value]) => value !== undefined && !NOT_IN_A_SET.includes(setting) && fits(setting, value),
    );
    return [{ name, settings: Object.fromEntries(kept) }];
  });
}

/**
 * One read or write at a time, each over the row as it stands, so an old read never lands on a
 * newer write.
 *
 * shortcut: two windows saving a set of the same name within the same few milliseconds keep the
 * later one; a refusal by the host itself is the answer if that is ever seen.
 */
let queue: Promise<unknown> = Promise.resolve();

/** Read the row, again if it was read before: another window may have written it. */
export function loadSettingsSets(): void {
  queue = queue.then(read).then(publish, () => undefined);
}

/** Another window changed the row, or another one, which this list does not follow. */
export function rereadSettingsSets(key: string): void {
  if (key === SETTINGS_SETS_KEY) loadSettingsSets();
}

export function useSettingsSets(): SettingsSet[] | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => sets,
  );
}

/** One change to the list, or the sentence that says why not. Nothing is drawn that was not stored. */
function change(to: (now: SettingsSet[]) => SettingsSet[] | string, done: string): Promise<string> {
  const run = queue.then(async () => {
    try {
      const now = await read();
      const next = to(now);
      if (typeof next === "string") return next;
      await api.settingsMerge(SETTINGS_SETS_KEY, listChange("name", now, next));
      publish(next);
      return done;
    } catch (e) {
      return describeError(e);
    }
  });
  queue = run;
  return run;
}

const named = (list: SettingsSet[], name: string) => list.some((s) => s.name === name);
const nameFrom = (text: string) => text.trim().slice(0, MAX_NAME).trim();

export function saveSet(text: string): Promise<string> {
  const name = nameFrom(text);
  if (!name) return Promise.resolve(t("settings.sets.needsName"));
  // As it is at the press, whatever the row takes to read.
  const settings = Object.fromEntries(present());
  return change((now) => {
    if (named(now, name)) return t("settings.sets.nameTaken", { name });
    if (now.length >= MAX_SETS) return t("settings.sets.full", { n: MAX_SETS });
    return [...now, { name, settings }];
  }, t("settings.sets.saved", { name }));
}

export function renameSet(name: string, text: string): Promise<string> {
  const next = nameFrom(text);
  if (!next) return Promise.resolve(t("settings.sets.needsName"));
  return change((now) => {
    if (!named(now, name)) return t("settings.sets.gone", { name });
    if (next !== name && named(now, next)) return t("settings.sets.nameTaken", { name: next });
    return now.map((s) => (s.name === name ? { ...s, name: next } : s));
  }, t("settings.sets.renamed", { name, next }));
}

export function deleteSet(name: string): Promise<string> {
  return change((now) => now.filter((s) => s.name !== name), t("settings.sets.deleted", { name }));
}
