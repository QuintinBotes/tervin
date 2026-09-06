/**
 * @vitest-environment jsdom
 *
 * The chrome picker, the control that hands it to the operating system, and the sentence
 * that replaces that control where it would not work.
 *
 * `store.themesync.test.ts` owns the decision — what happens when the system is
 * observed to change. What only a rendered panel can show is the half this repository
 * calls out by name: a control must not be there unless it does something, a control
 * that cannot act must say why, and an absence must be stated rather than left as a gap.
 *
 * **Spec 20.4 turned two selects into two buttons.** The pair of theme pickers existed
 * because following the system swapped a whole theme; there is one light chrome and one
 * dark one now, so the choice sync makes is not configurable and what is left to offer
 * is the manual choice between the two.
 *
 * Only the settings write is stubbed. The store, the registry and the chrome resolution
 * are all live, so pressing a control here does what pressing it does.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import * as api from "../../lib/api";
import { DEFAULT_APPEARANCE, activeChromeId, useWorkspace } from "../../lib/store";
import { SettingsSurface } from "./SettingsSurface";
import {
  CHROMES,
  DEFAULT_CHROME_ID,
  GRAPHITE_CHROME_ID,
  PAPER_CHROME_ID,
  registerCustomPalettes,
} from "../../design/themes";

beforeEach(() => {
  registerCustomPalettes([]);
  useWorkspace.setState({
    appearance: { ...DEFAULT_APPEARANCE },
    customPalettes: [],
    systemAppearance: "dark",
  });
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(api, "colorSchemeSet").mockResolvedValue(0);
});

afterEach(cleanup);

/** The chrome the workspace is painted with, as the panel resolves it. */
function inForce(): string {
  const s = useWorkspace.getState();
  return activeChromeId(s.appearance, s.systemAppearance);
}

describe("choosing the chrome", () => {
  it("pressing_a_chrome_repaints_the_workspace_rather_than_filing_a_preference", () => {
    // Appearance is the section Settings opens on, so no navigation.
    const view = render(<SettingsSurface />);
    expect(inForce()).toBe(DEFAULT_CHROME_ID);

    fireEvent.click(view.getByTestId(`chrome-${PAPER_CHROME_ID}`));

    expect(useWorkspace.getState().appearance.chromeId).toBe(PAPER_CHROME_ID);
    expect(inForce()).toBe(PAPER_CHROME_ID);
    // And the palette is untouched, which is the whole of what the split bought: the
    // furniture moved and the sixteen colours a prompt draws itself out of did not.
    expect(useWorkspace.getState().appearance.themeId).toBe(DEFAULT_APPEARANCE.themeId);
  });

  it("exactly_three_chromes_are_offered_and_none_is_a_theme_picker", () => {
    const view = render(<SettingsSurface />);

    // Every chrome that ships, read off `CHROMES` rather than named, so a fourth arrives
    // in this picker or fails here. Three today: Glow, Graphite, Paper.
    for (const chrome of CHROMES) {
      expect(view.getByTestId(`chrome-${chrome.id}`), chrome.id).toBeTruthy();
    }
    expect(CHROMES).toHaveLength(3);
    expect(view.getByTestId(`chrome-${PAPER_CHROME_ID}`)).toBeTruthy();
    expect(view.getByTestId(`chrome-${GRAPHITE_CHROME_ID}`)).toBeTruthy();
    // The pair of selects the fused theme needed. Their absence is the point: two
    // dropdowns naming whole themes would be offering a choice the product no longer has.
    expect(view.queryByTestId("theme-sync-light")).toBeNull();
    expect(view.queryByTestId("theme-sync-dark")).toBeNull();
  });

  it("the_three_buttons_stop_being_pressable_while_the_system_is_deciding_and_each_says_why", () => {
    useWorkspace.setState({
      appearance: { ...DEFAULT_APPEARANCE, themeSync: true },
      systemAppearance: "light",
    });
    const view = render(<SettingsSurface />);

    // Disabled, because with sync on they cannot act, and said out loud in the same
    // breath, because a silently disabled control is an instant reject in this product.
    // Glow's `Button` draws the reason beside each control rather than under the row: a
    // reader lands on a control, not on the line above it.
    const graphite = view.getByTestId(`chrome-${GRAPHITE_CHROME_ID}`) as HTMLButtonElement;
    expect(graphite.disabled).toBe(true);
    const reasons = [...view.container.querySelectorAll(".glow-reason")].map(
      (el) => el.textContent,
    );
    expect(reasons).toEqual(CHROMES.map(() => "the system is choosing"));
    expect(graphite.getAttribute("aria-describedby")).toBeTruthy();

    expect(view.getByTestId("chrome-followed").textContent).toContain(
      "The system is choosing, so the buttons above are disabled",
    );
    expect(inForce()).toBe(PAPER_CHROME_ID);
  });

  it("what_the_system_was_observed_to_be_is_named_beside_the_switch", () => {
    useWorkspace.setState({ systemAppearance: "light" });
    const light = render(<SettingsSurface />);
    // "Follow the system" is a promise about something the user cannot watch Tervin
    // doing. Naming the observation is what makes it checkable at a glance — and it is
    // how someone whose machine is on Auto can tell sync from a theme they mis-clicked.
    expect(light.container.textContent).toContain("The system is currently light");
    cleanup();

    useWorkspace.setState({ systemAppearance: "dark" });
    expect(render(<SettingsSurface />).container.textContent).toContain(
      "The system is currently dark",
    );
  });

  it("a_host_that_cannot_be_asked_gets_a_sentence_and_no_switch", () => {
    useWorkspace.setState({ systemAppearance: "unreadable" });
    const view = render(<SettingsSurface />);

    const row = view.getByTestId("theme-sync-unavailable");
    expect(row.textContent).toContain("not available");
    // The reason, not just the verdict.
    expect(row.textContent).toContain("did not answer");
    // What happens instead, so the row is an answer rather than a dead end.
    expect(row.textContent).toContain("The chrome stays the one chosen above");

    // Nothing to press. A switch that could be flipped but would never move anything is
    // the control-that-does-nothing this product refuses; a greyed one is the silent
    // disabled control DESIGN.md refuses.
    expect(view.queryByTestId("theme-sync")).toBeNull();
    // The chrome buttons stay live, which is what makes the sentence true: a machine
    // that cannot be followed is one where the manual choice is the only choice.
    expect((view.getByTestId(`chrome-${PAPER_CHROME_ID}`) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });

  it("the_palette_grid_does_not_claim_the_chrome_decides_it", () => {
    useWorkspace.setState({
      appearance: { ...DEFAULT_APPEARANCE, themeSync: true },
      systemAppearance: "dark",
    });
    const view = render(<SettingsSurface />);

    // The sentence that used to be here — "sync is on, so the theme in use comes from
    // the pair above" — described a picker whose selection was not what was on screen.
    // It is gone because the situation is: the palette is one choice, always in force.
    expect(view.container.textContent).not.toContain("comes from the pair above");
    expect(view.container.textContent).toContain("The chrome above does not change them");
  });
});
