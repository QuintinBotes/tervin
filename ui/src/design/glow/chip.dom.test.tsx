/**
 * @vitest-environment jsdom
 *
 * The Chip, in the four states `Components.dc.html` draws and the two it implies.
 *
 * The design sheet's Chip row is four swatches: a filter idle, a filter selected, a runtime
 * tag and a task key. Two of those are controls and two are labels, and the difference is
 * the thing worth asserting: a filter is pressed and says so with `aria-pressed`, and a
 * tag is read and is not a button at all. A tag rendered as a button is a control that does
 * nothing when it is pressed, which is a dead end with a cursor over it.
 *
 * The stat chip is here because the type allows it and the surfaces need it now; its
 * tinted-badge-and-sparkline form is the design's `StatChip` and lands in full with the
 * next task. What this file pins is the half that exists: the rung, the badge and the fact
 * that a badge glows only while its count is live, which `CLAUDE.md` names in its instant
 * rejects.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { Chip } from "./Chip";

afterEach(cleanup);

describe("the Glow chip", () => {
  it("draws_an_unselected_filter_as_a_button_that_says_it_is_not_pressed", () => {
    const { container } = render(<Chip kind="filter" label="Waiting on you" />);
    const chip = container.querySelector<HTMLButtonElement>("button.glow-chip.is-filter")!;
    expect(chip.textContent).toBe("Waiting on you");
    expect(chip.getAttribute("aria-pressed")).toBe("false");
    expect(chip.classList.contains("is-selected")).toBe(false);
  });

  it("draws_a_selected_filter_with_the_class_the_gradient_is_keyed_on", () => {
    // `.is-selected` is one of `design/live.ts`'s eight, which is what lets the chosen
    // chip carry the gradient at all. `aria-pressed` is the same fact for a screen reader.
    const { container } = render(<Chip kind="filter" label="Waiting on you" selected />);
    const chip = container.querySelector(".glow-chip.is-filter.is-selected")!;
    expect(chip.getAttribute("aria-pressed")).toBe("true");
  });

  it("calls_back_when_a_filter_is_pressed", () => {
    const onPress = vi.fn();
    const { container } = render(<Chip kind="filter" label="Failed" onPress={onPress} />);
    container.querySelector<HTMLButtonElement>(".glow-chip")!.click();
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("draws_a_runtime_tag_as_a_label_rather_than_as_a_control", () => {
    // A tag is machine vocabulary somebody reads, not a thing they press. Rendering it as
    // a button would put a pointer cursor and a focus stop on a word.
    const { container } = render(<Chip kind="runtime" label="CC" />);
    const chip = container.querySelector(".glow-chip.is-runtime")!;
    expect(chip.tagName).toBe("SPAN");
    expect(chip.textContent).toBe("CC");
    expect(chip.getAttribute("aria-pressed")).toBeNull();
  });

  it("draws_a_task_key_as_a_label_at_the_same_rung", () => {
    const { container } = render(<Chip kind="key" label="AUTH-101" />);
    const chip = container.querySelector(".glow-chip.is-key")!;
    expect(chip.tagName).toBe("SPAN");
    expect(chip.textContent).toBe("AUTH-101");
  });

  it("carries_a_stat_chips_count_in_a_badge_beside_its_label", () => {
    const { container } = render(<Chip kind="stat" label="Waiting" badge="2" />);
    const chip = container.querySelector(".glow-chip.is-stat")!;
    expect(chip.textContent).toBe("Waiting2");
    expect(container.querySelector(".glow-chip-badge")!.textContent).toBe("2");
  });

  it("glows_a_badge_only_while_its_count_is_live", () => {
    // CLAUDE.md's instant rejects admit a tinted stat badge and refuse ambient glow on
    // anything idle. `data-live` is the attribute the stylesheet keys the glow on, and it
    // is the caller's claim that the number is still moving.
    const still = render(<Chip kind="stat" label="Done" badge="16" />);
    expect(still.container.querySelector(".glow-chip-badge")!.hasAttribute("data-live")).toBe(
      false,
    );
    cleanup();

    const live = render(<Chip kind="stat" label="Running" badge="3" live />);
    expect(live.container.querySelector(".glow-chip-badge")!.hasAttribute("data-live")).toBe(true);
  });

  it("draws_a_stat_chips_sparkline_where_a_series_was_reported_and_the_words_where_it_was_not", () => {
    const reported = render(
      <Chip kind="stat" label="Tokens" sparkline={[0.4, 0.62, 0.35, 0.7]} />,
    );
    expect(reported.container.querySelector('svg[data-slot="sparkline"]')).toBeTruthy();
    cleanup();

    // Not a flat line at zero: an absent series and a series of zeroes are different facts.
    const absent = render(<Chip kind="stat" label="Tokens" />);
    expect(absent.container.querySelector('svg[data-slot="sparkline"]')).toBeNull();
  });

  it("draws_no_badge_element_where_there_is_no_count", () => {
    const { container } = render(<Chip kind="filter" label="All" />);
    expect(container.querySelector(".glow-chip-badge")).toBeNull();
  });

  it("carries_the_whole_of_a_scope_a_filter_label_had_to_abbreviate", () => {
    // A filter row is a row of one-word chips, so a scope whose name is a sentence arrives
    // here shortened: "Uncommitted" for "Uncommitted changes in your project directory".
    // The tooltip is where the rest of it goes, and it is on the control rather than beside
    // it because a row of five chips has no room for five explanations.
    //
    // Only on the pressable kinds. A runtime tag and a task key are labels rather than
    // controls, `docs/INDICATION.md` records that a tooltip may never open in the shipped
    // webview, and a `title` on a `<span>` nobody can reach is a sentence with no reader at
    // all. Both halves are asserted, because the absence is the decision.
    const filter = render(
      <Chip
        kind="filter"
        label="Uncommitted"
        title="Uncommitted changes in your project directory"
        onPress={() => {}}
      />,
    );
    expect(filter.container.querySelector("button")!.getAttribute("title")).toBe(
      "Uncommitted changes in your project directory",
    );
    cleanup();

    const tag = render(<Chip kind="runtime" label="claude-code" title="Claude Code" />);
    expect(tag.container.querySelector("button")).toBeNull();
    expect(tag.container.querySelector("span")!.getAttribute("title")).toBeNull();
  });
});
