/**
 * @vitest-environment jsdom
 *
 * The Select, in the three states `Components.dc.html` draws it in plus the two the design
 * only implies.
 *
 * The sheet's own row is *Closed, empty*, *Closed, chosen* and *Open, grouped, one greyed
 * with its reason*. The third is the one this component exists for and it carries two
 * separate claims that are easy to get half right: the row is still **drawn**, and it is
 * still **refused**. A list that hid what it could not offer would pass every assertion
 * about the rows it kept.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Select, type SelectGroup } from "./Select";

afterEach(cleanup);

/**
 * The Glow stylesheet, as text.
 *
 * The same two candidate roots `design/chrome.test.ts` tries, and for the same reason:
 * jsdom rewrites `import.meta.url`, and vitest's root is `ui/` while the command is
 * normally run from the repository root. Written out here rather than imported from a
 * design test, because importing a vitest file registers its suites inside this one.
 */
function glowCss(): string {
  for (const candidate of ["ui/src/design/glow/glow.css", "src/design/glow/glow.css"]) {
    const path = resolve(process.cwd(), candidate);
    if (existsSync(path)) return readFileSync(path, "utf8");
  }
  throw new Error(`glow.css was not found from ${process.cwd()}`);
}

/** One rule's declarations, by exact selector. */
function rule(selector: string): string {
  const found = new RegExp(
    `(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`,
  ).exec(glowCss());
  if (!found) throw new Error(`glow.css has no rule for \`${selector}\``);
  return found[1]!.replace(/\s+/g, " ").trim();
}

/** The design file's own `MODELS`, cut down to the three groups it draws. */
const GROUPS: SelectGroup[] = [
  {
    label: "Anthropic",
    rows: [
      { id: "opus", label: "Claude Opus 4.5", initial: "A", colour: "#D97757", note: "Claude Code 2.1" },
      { id: "sonnet", label: "Claude Sonnet 4.6", initial: "A", colour: "#D97757", note: "Claude Code 2.1" },
    ],
  },
  {
    label: "OpenAI",
    rows: [
      {
        id: "gpt",
        label: "GPT-5.2",
        initial: "O",
        colour: "#6EE7B7",
        unavailable: "codex not found on PATH",
      },
    ],
  },
  {
    label: "Local",
    rows: [
      { id: "qwen", label: "qwen3-coder 30b", initial: "L", colour: "#B8BAC6", note: "LM Studio" },
    ],
  },
];

function open(container: HTMLElement) {
  fireEvent.click(container.querySelector<HTMLButtonElement>(".glow-select-field")!);
}

describe("the Glow select", () => {
  it("says_what_it_is_for_when_nothing_has_been_chosen_yet", () => {
    const { container } = render(
      <Select groups={GROUPS} value={null} onChange={() => {}} placeholder="Select a model" />,
    );
    const field = container.querySelector(".glow-select-field")!;
    expect(field.textContent).toContain("Select a model");
    expect(field.className).toContain("is-placeholder");
    expect(field.getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelector(".glow-select-list")).toBeNull();
  });

  it("shows_the_chosen_models_name_and_its_provider_tile_when_closed", () => {
    const { container } = render(
      <Select groups={GROUPS} value="opus" onChange={() => {}} placeholder="Select a model" />,
    );
    const field = container.querySelector(".glow-select-field")!;
    expect(field.textContent).toContain("Claude Opus 4.5");
    expect(field.className).not.toContain("is-placeholder");
    const tile = field.querySelector<HTMLElement>(".glow-select-tile")!;
    expect(tile.textContent).toBe("A");
    // The one colour in this library that arrives as a value rather than as a token: a
    // provider's brand hue is not Tervin's to restyle and must not change with the chrome.
    expect(tile.style.background).toBe("rgb(217, 119, 87)");
  });

  it("groups_the_open_list_by_provider_in_the_order_it_was_given", () => {
    const { container } = render(
      <Select groups={GROUPS} value="opus" onChange={() => {}} placeholder="Select a model" />,
    );
    open(container);
    expect(
      [...container.querySelectorAll(".glow-select-group")].map((el) => el.textContent),
    ).toEqual(["Anthropic", "OpenAI", "Local"]);
    expect(container.querySelectorAll(".glow-select-row")).toHaveLength(4);
    expect(container.querySelector(".glow-select-field")!.getAttribute("aria-expanded")).toBe(
      "true",
    );
  });

  it("draws_the_row_it_cannot_offer_and_says_why_rather_than_leaving_it_out", () => {
    // Two claims, and the first is the one a "hide what is unavailable" implementation
    // would pass every other assertion without. A list that silently disagrees with what
    // the reader knows they installed is worse than one that explains itself: "GPT-5.2 is
    // not here" sends somebody to reinstall a runtime that is already there.
    const { container } = render(
      <Select groups={GROUPS} value={null} onChange={() => {}} placeholder="Select a model" />,
    );
    open(container);
    const row = [...container.querySelectorAll<HTMLButtonElement>(".glow-select-row")].find(
      (el) => el.textContent?.includes("GPT-5.2"),
    )!;
    expect(row).toBeTruthy();
    expect(row.disabled).toBe(true);
    expect(row.querySelector(".glow-select-note.is-unavailable")!.textContent).toBe(
      "codex not found on PATH",
    );
    // The reason takes the runtime's slot rather than sitting beside it, so the two never
    // compete for the space and the reader's eye lands in one place.
    expect(row.querySelectorAll(".glow-select-note")).toHaveLength(1);
  });

  it("does_not_choose_a_row_that_cannot_be_chosen", () => {
    const onChange = vi.fn();
    const { container } = render(
      <Select groups={GROUPS} value={null} onChange={onChange} placeholder="Select a model" />,
    );
    open(container);
    const row = [...container.querySelectorAll<HTMLButtonElement>(".glow-select-row")].find(
      (el) => el.textContent?.includes("GPT-5.2"),
    )!;
    fireEvent.click(row);
    expect(onChange).not.toHaveBeenCalled();
    // And the list is still open, because nothing happened.
    expect(container.querySelector(".glow-select-list")).toBeTruthy();
  });

  it("reports_the_row_that_was_chosen_and_closes", () => {
    const onChange = vi.fn();
    const { container } = render(
      <Select groups={GROUPS} value={null} onChange={onChange} placeholder="Select a model" />,
    );
    open(container);
    const row = [...container.querySelectorAll<HTMLButtonElement>(".glow-select-row")].find(
      (el) => el.textContent?.includes("qwen3-coder"),
    )!;
    fireEvent.click(row);
    expect(onChange).toHaveBeenCalledWith("qwen");
    expect(container.querySelector(".glow-select-list")).toBeNull();
  });

  it("marks_the_chosen_row_to_a_screen_reader_as_well_as_to_the_eye", () => {
    // `aria-selected` and the class the tint is keyed on are the same fact, and the tint is
    // only allowed to read the accent because `[aria-selected="true"]` is one of
    // `design/live.ts`'s eight. A row selected by class alone would be a selection only
    // sighted readers have *and* a fill the chrome scan would refuse.
    const { container } = render(
      <Select groups={GROUPS} value="sonnet" onChange={() => {}} placeholder="Select a model" />,
    );
    open(container);
    const chosen = [...container.querySelectorAll(".glow-select-row")].filter(
      (el) => el.getAttribute("aria-selected") === "true",
    );
    expect(chosen).toHaveLength(1);
    expect(chosen[0]!.textContent).toContain("Claude Sonnet 4.6");
    expect(rule('.glow-select-row[aria-selected="true"]')).toContain("var(--tervin-accent)");
  });

  it("filters_on_the_models_own_name_and_not_on_the_runtime_beside_it", () => {
    // "claude code" is the runtime of two rows and the name of none. Matching it would
    // make the filter answer a question the reader did not ask, and would make the list
    // look like it had a model called Claude Code in it.
    const { container } = render(
      <Select
        groups={GROUPS}
        value={null}
        onChange={() => {}}
        placeholder="Select a model"
        searchable
      />,
    );
    open(container);
    const box = container.querySelector<HTMLInputElement>('input[aria-label="Filter models"]')!;
    fireEvent.change(box, { target: { value: "claude code" } });
    expect(container.querySelectorAll(".glow-select-row")).toHaveLength(0);

    fireEvent.change(box, { target: { value: "opus" } });
    const rows = [...container.querySelectorAll(".glow-select-row")];
    expect(rows).toHaveLength(1);
    expect(rows[0]!.textContent).toContain("Claude Opus 4.5");
    // And the group headings collapse with their rows rather than being left over an
    // empty stretch of list.
    expect([...container.querySelectorAll(".glow-select-group")].map((el) => el.textContent)).toEqual(
      ["Anthropic"],
    );
  });

  it("offers_no_filter_box_at_all_unless_the_caller_asked_for_one", () => {
    const { container } = render(
      <Select groups={GROUPS} value={null} onChange={() => {}} placeholder="Select a model" />,
    );
    open(container);
    expect(container.querySelector('input[aria-label="Filter models"]')).toBeNull();
  });

  it("draws_the_field_at_the_dialog_rung_and_the_list_at_the_modal_elevation", () => {
    // jsdom resolves no `var()`, so the geometry is read off the stylesheet as text. 44 is
    // the rung the design gives the control a person is meant to aim at, and elevation 3 is
    // what says the list floats over the dialog it is inside rather than sitting in it.
    expect(rule(".glow-select-field")).toContain("height: var(--h-44)");
    expect(rule(".glow-select-list")).toContain("box-shadow: var(--tervin-elevation-3)");
    expect(rule(".glow-select-row")).toContain("min-height: var(--glow-list-row-h)");
    // The design's own 0.45 on a row that cannot be chosen, which is what a glance sees
    // before the sentence at the right is read.
    expect(rule(".glow-select-row:disabled")).toContain("opacity: 0.45");
  });
});
