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

/**
 * The chrome picker, open, and the rows in it.
 *
 * The control is Glow's `Select`: a field that names the chrome in force and a listbox of
 * offers behind it. A chrome is chosen by its own name, which is what a reader sees on the
 * row, and an offer that cannot be taken carries the reason on itself rather than being
 * greyed in silence.
 */
function openPicker(view: ReturnType<typeof render>): void {
  // The field, found by the popup it owns rather than by the chrome it names: its label
  // is whichever chrome is in force, which is the thing under test.
  fireEvent.click(
    view.container.querySelector<HTMLButtonElement>('[aria-haspopup="listbox"]')!,
  );
}

/** One chrome's row in the open list, by the name drawn on it. */
function offer(view: ReturnType<typeof render>, id: string): HTMLElement {
  const chrome = CHROMES.find((c) => c.id === id)!;
  return view.getByRole("option", { name: chrome.name });
}

describe("choosing the chrome", () => {
  it("pressing_a_chrome_repaints_the_workspace_rather_than_filing_a_preference", () => {
    // Appearance is the section Settings opens on, so no navigation.
    const view = render(<SettingsSurface />);
    expect(inForce()).toBe(DEFAULT_CHROME_ID);

    openPicker(view);
    fireEvent.click(offer(view, PAPER_CHROME_ID));

    expect(useWorkspace.getState().appearance.chromeId).toBe(PAPER_CHROME_ID);
    expect(inForce()).toBe(PAPER_CHROME_ID);
    // And the palette is untouched, which is the whole of what the split bought: the
    // furniture moved and the sixteen colours a prompt draws itself out of did not.
    expect(useWorkspace.getState().appearance.themeId).toBe(DEFAULT_APPEARANCE.themeId);
  });

  it("exactly_three_chromes_are_offered_and_none_is_a_theme_picker", () => {
    const view = render(<SettingsSurface />);
    openPicker(view);

    // Every chrome that ships, read off `CHROMES` rather than named, so a fourth arrives
    // in this picker or fails here. Three today: Glow, Graphite, Paper.
    for (const chrome of CHROMES) {
      expect(offer(view, chrome.id), chrome.id).toBeTruthy();
    }
    expect(CHROMES).toHaveLength(3);
    expect(offer(view, PAPER_CHROME_ID)).toBeTruthy();
    expect(offer(view, GRAPHITE_CHROME_ID)).toBeTruthy();
    // The pair of selects the fused theme needed. Their absence is the point: two
    // dropdowns naming whole themes would be offering a choice the product no longer has.
    expect(view.queryByTestId("theme-sync-light")).toBeNull();
    expect(view.queryByTestId("theme-sync-dark")).toBeNull();
  });

  it("no_chrome_can_be_taken_while_the_system_is_deciding_and_each_row_says_why", () => {
    useWorkspace.setState({
      appearance: { ...DEFAULT_APPEARANCE, themeSync: true },
      systemAppearance: "light",
    });
    const view = render(<SettingsSurface />);
    openPicker(view);

    // Not choosable, because with sync on they cannot act, and said out loud in the same
    // breath, because a silently disabled control is an instant reject in this product.
    // `aria-disabled` and not `disabled`: the row stays where the arrows can reach it, so
    // the one reader who most needs the sentence is the one who can still land on it.
    const row = offer(view, GRAPHITE_CHROME_ID);
    expect(row.getAttribute("aria-disabled")).toBe("true");
    expect(row.textContent).toContain("the system is choosing");
    fireEvent.click(row);
    expect(useWorkspace.getState().appearance.chromeId).not.toBe(GRAPHITE_CHROME_ID);

    expect(view.getByTestId("chrome-followed").textContent).toContain(
      "The system is choosing, so the picker above is disabled",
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
    // The chrome picker stays live, which is what makes the sentence true: a machine
    // that cannot be followed is one where the manual choice is the only choice.
    openPicker(view);
    expect(offer(view, PAPER_CHROME_ID).getAttribute("aria-disabled")).toBeNull();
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
