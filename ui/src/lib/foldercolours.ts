/**
 * A colour for a folder, worn by every tab whose focused pane is in it (#975).
 *
 * A row of its own rather than a field of the appearance record: it is a list of a person's
 * folders, which does not belong in a `settings.toml` they may publish. Two windows can each write
 * it, so a change is made to the row as it is now and not to this window's copy.
 */

import { create } from "zustand";
import * as api from "./api";
import { type TabColour, TAB_COLOURS } from "./session";

const KEY = "tabs.folderColours";

/**
 * A tab's colours without blue, which beside the live colour, a neon blue in both themes, reads as
 * something running. Magenta, the attention colour's hue, was never one of them.
 */
export const FOLDER_COLOURS: readonly TabColour[] = TAB_COLOURS.filter((c) => c !== "blue");

export const useFolderColours = create<Record<string, TabColour>>()(() => ({}));

function parse(raw: string | null | undefined): Record<string, TabColour> {
  let stored: unknown = null;
  try {
    stored = JSON.parse(raw ?? "null");
  } catch {
    // A row nothing can read names no colours; the next change replaces it.
  }
  if (typeof stored !== "object" || stored === null || Array.isArray(stored)) return {};
  return Object.fromEntries(
    Object.entries(stored).filter(
      (e): e is [string, TabColour] => e[0].startsWith("/") && FOLDER_COLOURS.includes(e[1] as TabColour),
    ),
  );
}

export async function loadFolderColours(): Promise<void> {
  // Left as they are when the row cannot be read: no colour is a smaller fault than a wrong one.
  const raw = await api.settingsGet(KEY).catch(() => undefined);
  if (raw !== undefined) useFolderColours.setState(parse(raw), true);
}

let write: Promise<void> = Promise.resolve();

/** Give a folder a colour, or take it away. Rejects where it could not be stored, and changes nothing. */
export function setFolderColour(folder: string, colour: TabColour | null): Promise<void> {
  const change = write.then(async () => {
    const { [folder]: _old, ...rest } = parse(await api.settingsGet(KEY));
    const next = colour ? { ...rest, [folder]: colour } : rest;
    await api.settingsSet(KEY, JSON.stringify(next));
    useFolderColours.setState(next, true);
  });
  write = change.catch(() => {});
  return change;
}

/** The colour in force in a folder: its own, else the nearest folder above it that has one. */
export function folderColourAt(
  colours: Record<string, TabColour>,
  path: string | null,
): { folder: string; colour: TabColour } | null {
  for (let folder = path?.replace(/\/+$/, "") ?? ""; folder; folder = folder.slice(0, folder.lastIndexOf("/"))) {
    const colour = colours[folder];
    if (colour) return { folder, colour };
  }
  return null;
}

/** A folder's own name, for a menu row and a tooltip. */
export const folderName = (path: string): string => path.split("/").filter(Boolean).pop() ?? path;
