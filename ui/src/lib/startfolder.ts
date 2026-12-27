/**
 * Where a new window, tab or pane starts, as Settings says it (#982).
 *
 * A setting holds `focused`, `project`, `home`, or a whole path. Left as it came, a tab and a pane
 * start where you are working and a window in the open project, after the default terminal
 * profile's own folder. One that was changed is the later answer, so it goes before the profile's.
 */

export type NewPlace = "window" | "tab" | "pane";

export interface StartFolders {
  newWindowFolder: string;
  newTabFolder: string;
  newPaneFolder: string;
}

export const START_FOLDERS: StartFolders = {
  newWindowFolder: "project",
  newTabFolder: "focused",
  newPaneFolder: "focused",
};

/** The three a setting can say in a word; anything else is a path. */
export const FOLDER_WORDS = ["focused", "project", "home"] as const;

const FIELD = { window: "newWindowFolder", tab: "newTabFolder", pane: "newPaneFolder" } as const;

/** The folder a changed setting names, or null where it was not changed or names nothing usable. */
export function chosenFolder(
  settings: StartFolders,
  place: NewPlace,
  at: { focused?: string; project?: string; home?: string | null },
): string | null {
  const setting = settings[FIELD[place]];
  if (setting === START_FOLDERS[FIELD[place]]) return null;
  if (setting === "focused" || setting === "project" || setting === "home") return at[setting] || null;
  if (setting === "~" || setting.startsWith("~/")) return at.home ? at.home + setting.slice(1) : null;
  return setting.startsWith("/") ? setting : null;
}
