/**
 * Named sets of settings (#1015): copies of the ordinary settings to switch between.
 *
 * **What a set holds is what the settings history covers**, so nothing `settings.toml` keeps out can
 * be in one, and a switch is changes the history can put back. Without three of them: how much
 * Tervin explains is not a look, `ghosttyConfig` would read another file, and `keepTerminals` decides
 * what goes on running. A key the person made themselves is not in one either.
 *
 * In a `kv` row of their own and not in `settings.toml`: that file is what is in force, merged field
 * by field, and this is a list of whole copies. A row read back is held to the same names and types
 * as the history's, so an edited one cannot put anything else into the store.
 */

import { useSyncExternalStore } from "react";
import * as api from "./api";
import { paletteExists } from "../design/themes";
import { fitsNow, ordinarySettings, type SettingValue } from "./settingshistory";
import { describeError, useWorkspace, type Appearance } from "./store";
import { t } from "./strings";

const SETTINGS_SETS_KEY = "settingsSets";
/** Each is about 3 KB in one row that is written whole, and a row in the palette. */
export const MAX_SETS = 32;
/** A palette row holds about this much. */
const MAX_NAME = 60;

const NOT_IN_A_SET = ["disclosure", "appearance.ghosttyConfig", "appearance.keepTerminals"];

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

/** What differs from the set, and whether its palette is gone. A key it does not have is the default. */
function differences(set: SettingsSet): { changes: [string, SettingValue][]; paletteGone: boolean } {
  const now = present();
  const wanted = Object.entries(set.settings);
  for (const setting of now.keys()) {
    if (setting.startsWith("keybindings.") && !(setting in set.settings)) wanted.push([setting, undefined]);
  }
  const { themeId } = useWorkspace.getState().appearance;
  const own = set.settings["appearance.themeId"];
  const paletteGone = typeof own === "string" && own !== themeId && !paletteExists(own);
  return {
    changes: wanted.filter(
      ([setting, value]) => now.get(setting) !== value && !(paletteGone && setting === "appearance.themeId"),
    ),
    paletteGone,
  };
}

export const isInForce = (set: SettingsSet): boolean => {
  const { changes, paletteGone } = differences(set);
  return changes.length === 0 && !paletteGone;
};

/** Switch to a set, through the setters the controls use, and say what that did. */
export function switchToSet(set: SettingsSet): string {
  const s = useWorkspace.getState();
  const { changes, paletteGone } = differences(set);
  const look: Record<string, SettingValue> = {};
  const readouts: Record<string, SettingValue> = {};
  const keys: Record<string, string | null | undefined> = {};
  for (const [setting, value] of changes) {
    const at = setting.indexOf(".");
    const field = setting.slice(at + 1);
    if (setting.startsWith("keybindings.")) keys[field] = value as string | null | undefined;
    else (setting.startsWith("readouts.") ? readouts : look)[field] = value;
  }
  if (Object.keys(readouts).length > 0) look.readouts = { ...s.appearance.readouts, ...readouts } as never;
  if (Object.keys(look).length > 0) s.setAppearance(look as Partial<Appearance>);
  if (Object.keys(keys).length > 0) s.setKeybindings(keys);
  const said =
    changes.length === 0
      ? t("settings.sets.same", { name: set.name })
      : t("settings.sets.used", { name: set.name, n: changes.length });
  return paletteGone ? `${said} ${t("settings.sets.palette")}` : said;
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
 * shortcut: two windows saving a set within the same few milliseconds keep one of them; a command
 * of the host's own that adds one is the answer if that is ever seen.
 */
let queue: Promise<unknown> = Promise.resolve();

/** Read the row, again if it was read before: another window may have written it. */
export function loadSettingsSets(): void {
  queue = queue.then(read).then(publish, () => undefined);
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
      const next = to(await read());
      if (typeof next === "string") return next;
      await api.settingsSet(SETTINGS_SETS_KEY, JSON.stringify(next));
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
