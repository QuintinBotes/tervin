import { describe, expect, it } from "vitest";
import { chosenFolder, START_FOLDERS } from "./startfolder";

const AT = { focused: "/w/src", project: "/w", home: "/h" };

describe("where a new window, tab and pane start", () => {
  it("settings_left_as_they_came_decide_nothing_so_the_folder_is_the_one_it_always_was", () => {
    for (const place of ["window", "tab", "pane"] as const) {
      expect(chosenFolder(START_FOLDERS, place, AT)).toBeNull();
    }
  });

  it("where_you_are_working_is_a_choice_of_its_own_and_not_the_default", () => {
    expect(chosenFolder({ ...START_FOLDERS, newPaneFolder: "focused" }, "pane", AT)).toBe("/w/src");
  });

  it("each_place_reads_its_own_setting_and_no_other", () => {
    const set = { newWindowFolder: "home", newTabFolder: "project", newPaneFolder: "~/notes" };
    expect(chosenFolder(set, "window", AT)).toBe("/h");
    expect(chosenFolder(set, "tab", AT)).toBe("/w");
    expect(chosenFolder(set, "pane", AT)).toBe("/h/notes");
  });

  it("a_setting_that_names_no_usable_folder_falls_back_rather_than_starting_in_a_guess", () => {
    const set = { ...START_FOLDERS, newTabFolder: "src/ui", newPaneFolder: "~other/x" };
    expect(chosenFolder(set, "tab", AT)).toBeNull();
    expect(chosenFolder(set, "pane", AT)).toBeNull();
    expect(chosenFolder({ ...START_FOLDERS, newTabFolder: "home" }, "tab", { ...AT, home: null })).toBeNull();
  });
});
