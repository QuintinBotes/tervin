/**
 * @vitest-environment jsdom
 *
 * The control that lets the owner run both prototypes of the glass well and choose.
 *
 * Decision 37 of the v3 specification does not choose between them, so the product ships
 * a switch until the owner has. What this file holds is that the switch is a real one:
 * both arms are offered, the one in force is the one the record holds, a change survives
 * the trip through `appearanceFromStored` on its way to disk, and the arm that is not
 * built yet says so in words instead of drawing the other form in silence.
 *
 * The real store and the real `SettingsSurface`, with only the Tauri boundary stubbed, in
 * the shape `settings.scrollback.dom.test.tsx` established. Nothing here renders a pane:
 * what a pane draws is `ui/src/terminal/blockcards.test.ts`'s, against a real terminal.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, within } from "@testing-library/react";
import * as api from "../../lib/api";
import { DEFAULT_APPEARANCE, appearanceFromStored, useWorkspace } from "../../lib/store";
import { SettingsSurface } from "./SettingsSurface";

/** Every record `setAppearance` tried to persist, in order. */
let saved: [string, string][];

beforeEach(() => {
  saved = [];
  vi.spyOn(api, "settingsSet").mockImplementation(async (key, value) => {
    saved.push([key, value]);
  });
  vi.spyOn(api, "on").mockImplementation(() => Promise.resolve(() => {}));
  useWorkspace.setState({ appearance: DEFAULT_APPEARANCE, notices: [] });
});

afterEach(cleanup);

/** The well-form row's segmented control, found by the label the row leads with. */
function segments(view: ReturnType<typeof render>): HTMLElement[] {
  const label = view.getByText("Draw a Block as");
  const list = label.parentElement!.querySelector<HTMLElement>('[role="tablist"]');
  if (!list) throw new Error("the well-form row draws no choice control");
  return [...within(list).getAllByRole("tab")];
}

describe("choosing which well form draws", () => {
  it("offers_both_forms_and_marks_the_one_the_record_holds", () => {
    const view = render(<SettingsSurface />);
    const tabs = segments(view);

    // Two, and both are named. A control offering only the form that is built would be a
    // control the owner cannot use to compare, which is the whole reason it exists.
    expect(tabs.map((t) => t.textContent)).toEqual(["Decorations", "One terminal each"]);
    expect(tabs.filter((t) => t.getAttribute("aria-selected") === "true")).toHaveLength(1);
    expect(tabs[0]!.getAttribute("aria-selected")).toBe("true");
  });

  it("says_which_form_is_in_force_in_words_under_the_control", () => {
    const view = render(<SettingsSurface />);
    // The sentence is the row's, under the segments rather than in a tooltip, which is
    // `ChoiceRow`'s own rule: a per-option `title` is not readable by touch, by keyboard,
    // or by anyone who does not hover.
    expect(view.getByText(/tinted over its own rows/)).toBeTruthy();
    // One sentence, about the form in force. Both at once would be a comparison table
    // rather than a statement of what this pane is doing.
    expect(view.queryByText(/read-only terminal per finished Block/)).toBeNull();
  });

  it("stores_the_second_form_and_says_what_it_costs_rather_than_only_what_it_draws", () => {
    const view = render(<SettingsSurface />);
    fireEvent.click(segments(view)[1]!);

    expect(useWorkspace.getState().appearance.wellForm).toBe("b");
    // The sentence changes with the choice, and it names the thing a user cannot see: the
    // rows are copied and not moved, so a pane holds every finished Block twice. That is
    // the ruling this form is built on, said where the choice is made.
    expect(view.getByText(/read-only terminal per finished Block/)).toBeTruthy();
    expect(view.getByText(/holds each finished Block twice/)).toBeTruthy();
    expect(
      useWorkspace.getState().notices.some((n) => n.includes("terminal of its own")),
      "changing the form says nothing about when it takes effect",
    ).toBe(true);
  });

  it("round_trips_the_choice_through_the_record_that_is_written_to_disk", () => {
    const view = render(<SettingsSurface />);
    fireEvent.click(segments(view)[1]!);

    // `setAppearance` persists the whole record, so a value that reached the store and
    // came back changed would hold until quit and revert at the next launch with nothing
    // said. The reader is the one the store uses on the way back in.
    const written = saved.at(-1);
    expect(written, "nothing was persisted").toBeDefined();
    expect(appearanceFromStored(JSON.parse(written![1])).wellForm).toBe("b");

    // And back again, so the control is not a one-way door while the two are compared.
    fireEvent.click(segments(view)[0]!);
    expect(useWorkspace.getState().appearance.wellForm).toBe("a");
    expect(appearanceFromStored(JSON.parse(saved.at(-1)![1])).wellForm).toBe("a");
  });
});
