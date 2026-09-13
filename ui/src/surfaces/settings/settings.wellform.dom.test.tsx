/**
 * @vitest-environment jsdom
 *
 * The control that lets the owner run both prototypes of the glass well and choose.
 *
 * Decision 37 of the v3 specification does not choose between them, so the product ships
 * a switch until the owner has. What this file holds is that the switch is a real one:
 * both arms are offered, the one in force is the one the record holds, and a change
 * survives the trip through `appearanceFromStored` on its way to disk.
 *
 * **And that it is a sentence somebody could choose on.** Both forms are built and both
 * are measured now, so the row's job is no longer to say which arm is missing: the hint
 * names both forms and says the decision is the owner's, and the sentence under the
 * segments ends on what the form in force *gives up*. Each half of that is held below,
 * because a switch describing only what each form draws would be asking for a decision on
 * the drawings.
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
    expect(view.queryByText(/header row of its own/)).toBeNull();
  });

  it("names_both_forms_and_says_the_owner_is_the_one_choosing_between_them", () => {
    const view = render(<SettingsSurface />);
    // The hint is the sentence that is on screen whichever form is drawing, so it is where
    // the two are named side by side and where the decision is said to be the owner's. A
    // switch that only described the form in force would never say there is a choice to
    // make, and this one exists for no other reason.
    const hint = view.getByText(/Two prototypes of the Block card/);
    expect(hint.textContent).toMatch(/Decorations tints each Block/);
    expect(hint.textContent).toMatch(/One terminal each opens a read-only terminal/);
    expect(hint.textContent).toMatch(/Run both and choose/);
    expect(hint.textContent).toMatch(/the other is deleted/);
    // And where the numbers are, because the choice rests on them and a settings row is
    // not where four tables go.
    expect(hint.textContent).toMatch(/docs\/PERFORMANCE\.md/);
  });

  it("stores_the_second_form_and_says_what_it_costs_rather_than_only_what_it_draws", () => {
    const view = render(<SettingsSurface />);
    fireEvent.click(segments(view)[1]!);

    expect(useWorkspace.getState().appearance.wellForm).toBe("b");
    // The sentence changes with the choice, and it names the thing a user cannot see: the
    // rows are copied and not moved, so a pane holds every finished Block twice. That is
    // the ruling this form is built on, said where the choice is made.
    expect(view.getByText(/header row of its own/)).toBeTruthy();
    expect(view.getByText(/holds each finished Block twice/)).toBeTruthy();
    expect(
      useWorkspace.getState().notices.some((n) => n.includes("terminal of its own")),
      "changing the form says nothing about when it takes effect",
    ).toBe(true);
  });

  it("says_what_each_form_gives_up_and_not_only_what_it_draws", () => {
    const view = render(<SettingsSurface />);

    // Form A's three, each a limit the measurements or the build named rather than an
    // adjective: the header sits on the shell's own row, a collapse is a curtain, and the
    // fills stop at the bound `docs/PERFORMANCE.md`'s row (2) settled.
    const onA = view.getByText(/tinted over its own rows/).textContent ?? "";
    expect(onA).toMatch(/What it gives up/);
    expect(onA).toMatch(/header shares a row with the shell's own text/);
    expect(onA).toMatch(/curtain rather than taking the rows' height away/);
    expect(onA).toMatch(/2,000 rows a window/);
    // And the absence this form has and form B does not: its header is a decoration on a
    // row, so a Block with no row of its own in the normal buffer has nowhere to put one.
    expect(onA).toMatch(/gets no card at all/);

    fireEvent.click(segments(view)[1]!);
    // And form B's three, in the same place and the same shape: the rows held twice, a
    // renderer per card with the ceiling that follows, and the one pointer route Task 4
    // could not extend to a card.
    const onB = view.getByText(/header row of its own/).textContent ?? "";
    expect(onB).toMatch(/What it gives up/);
    expect(onB).toMatch(/holds each finished Block twice/);
    expect(onB).toMatch(/its own renderer/);
    expect(onB).toMatch(/newest 50 Blocks/);
    // The clause the measurements argued about, and the sentence says which way each ran:
    // the locked run lost the *pane's* own context past about a dozen cards and the
    // unlocked re-take lost none at any number, so the copy offers a risk and not a rule.
    // A sentence that stated it flatly would be deciding this for the reader on one run.
    expect(onB).toMatch(/on one measured run the live terminal lost its own WebGL context/);
    expect(onB).toMatch(/a later run lost none at any number/);
    expect(onB).toMatch(/a risk rather than a rule/);
    // And the one a person meets only after their window has died: a replay is bytes, the
    // column is built from events, so the cards do not come back.
    expect(onB).toMatch(/the cards do not come back/);
    expect(onB).toMatch(/Option-clicking a path inside a card does not expand it/);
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
