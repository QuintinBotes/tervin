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
    // `aria-disabled` and not `disabled`, so the row stays where a keyboard can reach it and
    // its reason is announced. A `disabled` button is out of the tab order, so in a screen
    // reader's focus mode the one reader who most needs the sentence never lands on it.
    expect(row.disabled).toBe(false);
    expect(row.getAttribute("aria-disabled")).toBe("true");
    const note = row.querySelector(".glow-select-note.is-unavailable")!;
    expect(note.textContent).toBe("codex not found on PATH");
    // The name is the model and the reason is a description, which is the split every other
    // reason in this library makes. A row named "GPT-5.2 codex not found on PATH" reads as a
    // model with a strange title.
    expect(row.getAttribute("aria-label")).toBe("GPT-5.2");
    expect(row.getAttribute("aria-describedby")).toBe(note.id);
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

  it("puts_the_keyboard_on_the_chosen_row_when_the_list_opens", () => {
    const { container } = render(
      <Select groups={GROUPS} value="sonnet" onChange={() => {}} placeholder="Select a model" />,
    );
    open(container);
    expect(document.activeElement!.getAttribute("aria-label")).toBe("Claude Sonnet 4.6");
  });

  it("opens_on_the_first_row_where_nothing_has_been_chosen_yet", () => {
    const { container } = render(
      <Select groups={GROUPS} value={null} onChange={() => {}} placeholder="Select a model" />,
    );
    open(container);
    expect(document.activeElement!.getAttribute("aria-label")).toBe("Claude Opus 4.5");
  });

  it("moves_the_keyboard_over_every_row_with_the_arrows_and_the_ends", () => {
    // Every row, not only the selectable ones, and that is the whole point of
    // `aria-disabled`: a row the arrows skip is a row whose reason is unannounced, which is
    // the defect the attribute was chosen to fix.
    const { container } = render(
      <Select groups={GROUPS} value={null} onChange={() => {}} placeholder="Select a model" />,
    );
    open(container);
    const root = container.querySelector(".glow-select")!;
    const named = () => document.activeElement!.getAttribute("aria-label");

    fireEvent.keyDown(root, { key: "ArrowDown" });
    expect(named()).toBe("Claude Sonnet 4.6");
    fireEvent.keyDown(root, { key: "ArrowDown" });
    expect(named()).toBe("GPT-5.2");
    fireEvent.keyDown(root, { key: "ArrowUp" });
    expect(named()).toBe("Claude Sonnet 4.6");

    fireEvent.keyDown(root, { key: "End" });
    expect(named()).toBe("qwen3-coder 30b");
    fireEvent.keyDown(root, { key: "Home" });
    expect(named()).toBe("Claude Opus 4.5");

    // Clamped rather than wrapped: a list that jumped from the last row to the first would
    // take a reader past the end of what is on offer without saying so.
    fireEvent.keyDown(root, { key: "ArrowUp" });
    expect(named()).toBe("Claude Opus 4.5");
  });

  it("leaves_home_and_end_to_the_caret_while_the_filter_box_has_the_keyboard", () => {
    // Both keys natively move the insertion point to the ends of the text. A list that took
    // them would leave somebody who mistyped a model's name unable to get back to the start
    // of what they typed without the mouse, and would pull focus out of the box they are
    // still typing in.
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
    box.focus();
    expect(document.activeElement).toBe(box);

    fireEvent.keyDown(box, { key: "End" });
    expect(document.activeElement).toBe(box);
    fireEvent.keyDown(box, { key: "Home" });
    expect(document.activeElement).toBe(box);

    // The arrows are the other way round and deliberately so: entering the list from the
    // search box is what a reader expects of every combobox, and neither arrow does
    // anything useful in a single-line input.
    fireEvent.keyDown(box, { key: "ArrowDown" });
    expect(document.activeElement!.getAttribute("aria-label")).toBe("Claude Opus 4.5");

    // And once the keyboard is on a row, End is the list's again.
    fireEvent.keyDown(document.activeElement!, { key: "End" });
    expect(document.activeElement!.getAttribute("aria-label")).toBe("qwen3-coder 30b");
  });

  it("chooses_the_row_under_the_keyboard_on_return_and_on_space", () => {
    for (const key of ["Enter", " "]) {
      const onChange = vi.fn();
      const { container } = render(
        <Select groups={GROUPS} value={null} onChange={onChange} placeholder="Select a model" />,
      );
      open(container);
      fireEvent.keyDown(container.querySelector(".glow-select")!, { key: "End" });
      fireEvent.keyDown(document.activeElement!, { key });
      expect(onChange, key).toHaveBeenCalledWith("qwen");
      expect(container.querySelector(".glow-select-list"), key).toBeNull();
      cleanup();
    }
  });

  it("refuses_return_on_a_row_it_cannot_offer_and_leaves_the_list_open", () => {
    // Reachable and not selectable are two different things, which is what
    // `aria-disabled` buys and what the browser used to do by refusing focus outright.
    const onChange = vi.fn();
    const { container } = render(
      <Select groups={GROUPS} value={null} onChange={onChange} placeholder="Select a model" />,
    );
    open(container);
    const root = container.querySelector(".glow-select")!;
    fireEvent.keyDown(root, { key: "ArrowDown" });
    fireEvent.keyDown(root, { key: "ArrowDown" });
    expect(document.activeElement!.getAttribute("aria-label")).toBe("GPT-5.2");

    fireEvent.keyDown(document.activeElement!, { key: "Enter" });
    expect(onChange).not.toHaveBeenCalled();
    expect(container.querySelector(".glow-select-list")).toBeTruthy();
  });

  it("closes_on_escape_and_puts_the_keyboard_back_on_the_field", () => {
    // Without the second half the keyboard is on an element that has just left the
    // document, and the browser drops it on `<body>`, which is the far end of the tab order
    // from where the reader was.
    const { container } = render(
      <Select groups={GROUPS} value={null} onChange={() => {}} placeholder="Select a model" />,
    );
    open(container);
    fireEvent.keyDown(container.querySelector(".glow-select")!, { key: "Escape" });
    expect(container.querySelector(".glow-select-list")).toBeNull();
    expect(document.activeElement).toBe(container.querySelector(".glow-select-field"));
  });

  it("closes_when_something_outside_it_is_pressed", () => {
    const { container } = render(
      <Select groups={GROUPS} value={null} onChange={() => {}} placeholder="Select a model" />,
    );
    open(container);
    expect(container.querySelector(".glow-select-list")).toBeTruthy();

    fireEvent.pointerDown(document.body);
    expect(container.querySelector(".glow-select-list")).toBeNull();
  });

  it("stays_open_when_the_press_landed_inside_it", () => {
    // The field is inside the root, so pressing it must not close and reopen the list under
    // its own click handler, which reads as the control refusing to open at all.
    const { container } = render(
      <Select groups={GROUPS} value={null} onChange={() => {}} placeholder="Select a model" />,
    );
    open(container);
    fireEvent.pointerDown(container.querySelector(".glow-select-group")!);
    expect(container.querySelector(".glow-select-list")).toBeTruthy();
  });

  it("draws_the_field_at_the_dialog_rung_and_the_list_at_the_modal_elevation", () => {
    // jsdom resolves no `var()`, so the geometry is read off the stylesheet as text. 44 is
    // the rung the design gives the control a person is meant to aim at, and elevation 3 is
    // what says the list floats over the dialog it is inside rather than sitting in it.
    //
    // The rung moved off `.glow-select-field` and onto `.is-field` when the band rung
    // arrived, and the claim is unchanged: this is still the default and still 44. What is
    // asserted beside it is that the default is the one a caller gets — `renders_at_the_form_rung_unless_a_caller_asks_for_the_band`
    // below is where that half lives, because a rung nothing defaults to is a rung the
    // product never draws.
    expect(rule(".glow-select-field.is-field")).toContain("height: var(--h-44)");
    expect(rule(".glow-select-list")).toContain("box-shadow: var(--tervin-elevation-3)");
    expect(rule(".glow-select-row")).toContain("min-height: var(--glow-list-row-h)");
    // The design's own 0.45 on a row that cannot be chosen, which is what a glance sees
    // before the sentence at the right is read. Keyed on the ARIA attribute rather than on
    // `:disabled`, because that is where the fact lives now.
    expect(rule(".glow-select-row[aria-disabled]")).toContain("opacity: 0.45");
  });

  it("renders_at_the_form_rung_unless_a_caller_asks_for_the_band", () => {
    // The second rung, `Tervin.dc.html:259`: a picker that sits inside a control row rather
    // than in a form, at 28 with the chip corner and the metadata type rung. The default is
    // and stays the form's 44 — every call site this component was built for is a settings
    // row or a modal, and a rung nothing defaults to is a rung the product never draws.
    const field = render(
      <Select groups={GROUPS} value={null} onChange={() => {}} placeholder="Select a model" />,
    );
    expect(field.container.querySelector(".glow-select-field.is-field")).toBeTruthy();
    cleanup();

    const chip = render(
      <Select
        groups={GROUPS}
        value={null}
        onChange={() => {}}
        placeholder="Select a model"
        size="chip"
      />,
    );
    expect(chip.container.querySelector(".glow-select-field.is-chip")).toBeTruthy();

    const rung = rule(".glow-select-field.is-chip");
    expect(rung).toContain("height: var(--h-28)");
    expect(rung).toContain("border-radius: var(--radius-chip)");
    expect(rung).toContain("font-size: var(--text-meta)");
    // The fourth value that moves with the rung, and the design's own: `:259` is
    // `gap:6px` beside the 8 of padding this rule already takes.
    expect(rung).toContain("gap: var(--sp-2)");
  });

  it("draws_no_tile_on_the_band_rungs_closed_field_and_still_draws_one_on_every_row", () => {
    // `Tervin.dc.html:259` is the whole of the design's inline control: 28 tall, a 6px dot
    // and a word. A 22px square carrying the first capital of the word beside it is 32px
    // of a band measured at 696 on the surface this rung exists for, and both call sites
    // at this rung pass `var(--tervin-line)` for `colour` because neither a profile nor a
    // model reports a provider — so the square is a mark with nothing to mark, which is
    // the decoration CLAUDE.md rejects by name. The design's dot is not drawn in its place
    // for the same reason: a grey dot is the same absence one sixteenth the size.
    const chip = render(
      <Select
        groups={GROUPS}
        value="opus"
        onChange={() => {}}
        placeholder="Select a model"
        size="chip"
      />,
    );
    const closed = chip.container.querySelector(".glow-select-field")!;
    expect(closed.querySelector(".glow-select-tile")).toBeNull();
    // The name is still on the face. A chip that lost its word along with its square would
    // be the silent control this was avoiding.
    expect(closed.textContent).toContain("Claude Opus 4.5");

    // And the list is untouched, which is the same clause the rung's other test makes:
    // eleven models scanned in one pass is the one place a provider's hue separates them.
    open(chip.container);
    expect(chip.container.querySelectorAll(".glow-select-row .glow-select-tile").length).toBe(
      chip.container.querySelectorAll(".glow-select-row").length,
    );
    cleanup();

    // The form rung keeps its tile: a settings row is not short of 32px and the tile is
    // what makes a provider findable in a list of accounts.
    const form = render(
      <Select groups={GROUPS} value="opus" onChange={() => {}} placeholder="Select a model" />,
    );
    expect(form.container.querySelector(".glow-select-field .glow-select-tile")).toBeTruthy();
  });

  it("leaves_the_open_list_at_one_size_whichever_rung_opened_it", () => {
    // What the rung changes is the *closed field*. A list somebody is choosing from is
    // scanned in one pass at one size wherever it was opened from, and a 28px trigger
    // dragging its rows down with it would make the same eleven models harder to read in a
    // composer than in Settings.
    const { container } = render(
      <Select
        groups={GROUPS}
        value={null}
        onChange={() => {}}
        placeholder="Select a model"
        size="chip"
      />,
    );
    open(container);
    expect(container.querySelector(".glow-select-list")).toBeTruthy();
    expect(rule(".glow-select-row")).toContain("min-height: var(--glow-list-row-h)");
  });

  it("keeps_the_whole_of_a_scope_the_closed_field_had_to_abbreviate", () => {
    // The closed field is one line and a scope's full meaning is often two: "This project"
    // against "The project directory this window was opened on, not a worktree an agent is
    // editing". The tooltip is the second copy of the sentence and never the only one,
    // which is `docs/INDICATION.md` §5's rule about a `title`; what makes it worth having
    // here is that the field is enabled, so the pointer does reach it.
    //
    // `label` is the other half and is a different string on purpose: it names the question
    // the picker answers, so a screen reader hears "Scope" rather than the row that happens
    // to be chosen. The two are asserted together because the failure is writing one into
    // the other, which announces the control as its own current value.
    const { container } = render(
      <Select
        label="Scope"
        title="The project directory this window was opened on"
        groups={[
          {
            label: "Scopes",
            rows: [{ id: "project", label: "This project", initial: "P", colour: "#4dd4c4" }],
          },
        ]}
        value="project"
        onChange={() => {}}
        placeholder="Select a scope"
      />,
    );
    const field = container.querySelector(".glow-select-field")!;
    expect(field.getAttribute("title")).toBe(
      "The project directory this window was opened on",
    );
    expect(field.getAttribute("aria-label")).toBe("Scope");
    expect(field.textContent).toContain("This project");
  });
});
