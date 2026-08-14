/**
 * @vitest-environment jsdom
 *
 * The control that turns "follow the system light/dark setting" on, and the sentence
 * that replaces it where it would not work.
 *
 * `store.themesync.test.ts` owns the decision — what happens when the system is
 * observed to change. What only a rendered panel can show is the half this repository
 * calls out by name: a control must not be there unless it does something, and an
 * absence must be stated rather than left as a gap. So the two cases are asserted
 * separately, and the second one is the reason `systemAppearance` has three values
 * instead of a boolean.
 *
 * Only the settings write is stubbed. The store, the theme registry and the resolution
 * of the light/dark pair are all live, so pressing the switch here does what pressing
 * it does.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, activeThemeId, useWorkspace } from "../lib/store";
import { SettingsPanel } from "./SettingsPanel";
import { registerCustomThemes } from "../design/themes";

beforeEach(() => {
  registerCustomThemes([]);
  useWorkspace.setState({
    appearance: { ...DEFAULT_APPEARANCE },
    customThemes: [],
    systemAppearance: "dark",
  });
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(api, "colorSchemeSet").mockResolvedValue(0);
});

afterEach(cleanup);

/** The theme the workspace is painted with, as the panel resolves it. */
function inForce(): string {
  const s = useWorkspace.getState();
  return activeThemeId(s.appearance, s.systemAppearance);
}

describe("following the system light/dark setting", () => {
  it("the_pair_is_only_offered_once_sync_is_on", () => {
    // Appearance is the section Settings opens on, so no navigation.
    const view = render(<SettingsPanel />);

    // Off by default, and with it off there is no pair to configure: two selects sitting
    // above the theme grid doing nothing would be three controls for one decision.
    expect(view.queryByTestId("theme-sync-light")).toBeNull();
    expect(view.queryByTestId("theme-sync-dark")).toBeNull();

    fireEvent.click(view.getByTestId("theme-sync"));

    expect(useWorkspace.getState().appearance.themeSync).toBe(true);
    expect(view.getByTestId("theme-sync-light")).toBeTruthy();
    expect(view.getByTestId("theme-sync-dark")).toBeTruthy();
  });

  it("choosing_the_half_the_system_is_currently_on_repaints_the_workspace", () => {
    useWorkspace.setState({
      appearance: { ...DEFAULT_APPEARANCE, themeSync: true },
      systemAppearance: "light",
    });
    const view = render(<SettingsPanel />);

    fireEvent.change(view.getByTestId("theme-sync-light"), { target: { value: "paper" } });

    expect(useWorkspace.getState().appearance.lightThemeId).toBe("paper");
    // The claim: the select is not a preference filed away for later. The system is
    // light, so this is the theme on screen the moment it is chosen.
    expect(inForce()).toBe("paper");
    // And the manual choice is untouched, which is what makes switching sync off a way
    // back rather than a second guess.
    expect(useWorkspace.getState().appearance.themeId).toBe(DEFAULT_APPEARANCE.themeId);
  });

  it("what_the_system_was_observed_to_be_is_named_beside_the_switch", () => {
    useWorkspace.setState({ systemAppearance: "light" });
    const light = render(<SettingsPanel />);
    // "Follow the system" is a promise about something the user cannot watch Tervin
    // doing. Naming the observation is what makes it checkable at a glance — and it is
    // how someone whose machine is on Auto can tell sync from a theme they mis-clicked.
    expect(light.container.textContent).toContain("the system is currently light");
    cleanup();

    useWorkspace.setState({ systemAppearance: "dark" });
    expect(render(<SettingsPanel />).container.textContent).toContain(
      "the system is currently dark",
    );
  });

  it("a_host_that_cannot_be_asked_gets_a_sentence_and_no_switch", () => {
    useWorkspace.setState({ systemAppearance: "unreadable" });
    const view = render(<SettingsPanel />);

    const row = view.getByTestId("theme-sync-unavailable");
    expect(row.textContent).toContain("Follow the system light/dark setting · not available");
    // The reason, not just the verdict.
    expect(row.textContent).toContain("did not answer");
    // What happens instead, so the row is an answer rather than a dead end.
    expect(row.textContent).toContain("The theme stays the one you chose");

    // Nothing to press. A switch that could be flipped but would never move anything is
    // the control-that-does-nothing this product refuses; a greyed one is the silent
    // disabled control DESIGN.md refuses.
    expect(row.querySelector("input")).toBeNull();
    expect(view.queryByTestId("theme-sync")).toBeNull();
    expect(view.queryByTestId("theme-sync-light")).toBeNull();
  });

  it("the_theme_grid_says_what_it_still_decides_while_sync_is_on", () => {
    useWorkspace.setState({
      appearance: { ...DEFAULT_APPEARANCE, themeSync: true },
      systemAppearance: "dark",
    });
    const view = render(<SettingsPanel />);

    // The grid keeps working and keeps writing `themeId`, so it is not disabled — but a
    // picker whose selection is not what is on screen has to say so, or it reads as a
    // theme that failed to apply.
    expect(view.container.textContent).toContain(
      "Sync is on, so the theme in use comes from the pair above",
    );
  });
});
