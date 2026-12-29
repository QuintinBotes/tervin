/**
 * Where a new window, tab or pane starts, as Settings says it (#982).
 *
 * A setting holds `default`, `focused`, `project`, `home`, or a whole path. `default` is the default
 * terminal profile's own folder, then where you are working, or for a window the open project. Any other
 * is what a person chose for that one thing, so it goes before the profile's.
 */

export type NewPlace = "window" | "tab" | "pane";

export interface StartFolders {
  newWindowFolder: string;
  newTabFolder: string;
  newPaneFolder: string;
}

export const START_FOLDERS: StartFolders = {
  newWindowFolder: "default",
  newTabFolder: "default",
  newPaneFolder: "default",
};

/** What a setting can say in a word; anything else is a path. */
export const FOLDER_WORDS = ["default", "focused", "project", "home"] as const;

const FIELD = { window: "newWindowFolder", tab: "newTabFolder", pane: "newPaneFolder" } as const;

/** The folder a setting names, or null for `default` and where it names nothing usable. */
export function chosenFolder(
  settings: StartFolders,
  place: NewPlace,
  at: { focused?: string; project?: string; home?: string | null },
): string | null {
  const setting = settings[FIELD[place]];
  if (setting === "focused" || setting === "project" || setting === "home") return at[setting] || null;
  if (setting === "~" || setting.startsWith("~/")) return at.home ? at.home + setting.slice(1) : null;
  return setting.startsWith("/") ? setting : null;
}
